import "server-only";
import { z } from "zod";
import { and, eq, isNull, sql } from "drizzle-orm";
import { clients, invoiceDue, invoiceOpen, invoices, payments, quotes, simulations } from "../db/schema";
import { requirePerm, type Ctx } from "../permissions";
import { record } from "../events/record";
import { forbidden } from "../lib/errors";
import { median } from "@/lib/cash";
import { dateFr } from "@/lib/format";
import { simulateFinance, type FinanceBase } from "@/lib/finance-sim";
import { mutate, parse, read, today, zDate, zId, zText } from "./_base";
import { canSeeCash, cashPlanTx } from "./cash";
import type { SimResult } from "./simulations";

const HORIZON = 366 + 31;
function guard(ctx: Ctx) {
  requirePerm(ctx, "finance.read");
  if (!canSeeCash(ctx)) throw forbidden("Le simulateur financier est réservé aux personnes qui voient toutes les finances");
}

/** Point de départ : la trésorerie réelle, la facturation habituelle et le risque d'impayé de chaque client. */
export async function financeBase(ctx: Ctx) {
  guard(ctx);
  return read(ctx, async (tx) => {
    const plan = await cashPlanTx(tx, ctx.settings, ctx.companyId, HORIZON);
    const [avg] = await tx.select({ ttc: sql<number>`coalesce(sum(${invoices.totalTtcCents}), 0)::float`, vat: sql<number>`coalesce(sum(${invoices.totalVatCents}), 0)::float`, first: sql<string | null>`min(${invoices.issueDate})::text` }).from(invoices).where(sql`${invoices.status} not in ('draft','cancelled') and ${invoices.issueDate} > current_date - 365 and ${invoices.issueDate} <= current_date`);
    const span = avg.first ? Math.min(Math.max((Date.parse(today()) - Date.parse(avg.first)) / 86_400_000 / 30.4, 1), 12) : 0;
    const inv = await tx.select({ id: invoices.id, clientId: invoices.clientId, name: clients.name }).from(invoices).innerJoin(clients, eq(clients.id, invoices.clientId)).where(invoiceOpen);
    const qs = await tx.select({ id: quotes.id, clientId: quotes.clientId, name: clients.name }).from(quotes).innerJoin(clients, eq(clients.id, quotes.clientId)).where(and(isNull(quotes.deletedAt), sql`${quotes.status} in ('sent','accepted')`));
    const clientOf = Object.fromEntries([...inv.map((r) => [`/invoices/${r.id}`, { id: r.clientId, name: r.name }] as const), ...qs.map((r) => [`/quotes/${r.id}`, { id: r.clientId, name: r.name }] as const)]);
    const used = new Set(plan.input.flows.concat(plan.input.quotes).map((f) => f.href));

    // ----- Risque d'impayé : faits constatés, pas une note de solvabilité -----
    const open = await tx.select({ clientId: invoices.clientId, name: clients.name, due: sql<number>`sum(${invoiceDue})::float`, overdue: sql<number>`coalesce(sum(${invoiceDue}) filter (where ${invoices.dueDate} < current_date), 0)::float`, days: sql<number>`coalesce(max(current_date - ${invoices.dueDate}) filter (where ${invoices.dueDate} < current_date), 0)::int` }).from(invoices).innerJoin(clients, eq(clients.id, invoices.clientId)).where(invoiceOpen).groupBy(invoices.clientId, clients.name);
    const paid = await tx.select({ clientId: invoices.clientId, delay: sql<number>`(max(${payments.paidOn}) - ${invoices.dueDate})::int` }).from(invoices).innerJoin(payments, eq(payments.invoiceId, invoices.id)).where(sql`${invoices.status} = 'paid' and ${invoices.dueDate} is not null and ${invoices.dueDate} > current_date - 730`).groupBy(invoices.id);
    const total = open.reduce((s, o) => s + Math.max(o.due, 0), 0);
    const risks = open.filter((o) => o.due > 0).map((o) => {
      const habits = paid.filter((p) => p.clientId === o.clientId).map((p) => p.delay);
      const usual = habits.length ? median(habits) : null;
      const why = [o.days > 0 && `${o.days} jours de retard`, usual != null && usual > 5 && `paie d'habitude ${usual} jours après l'échéance`, total && o.due > total * 0.4 && `${Math.round((o.due / total) * 100)} % de ce qu'on vous doit`].filter((x): x is string => !!x);
      return { clientId: o.clientId, name: o.name, dueCents: Math.round(o.due), overdueCents: Math.round(o.overdue), level: o.days > 45 || (o.days > 15 && (usual ?? 0) > 20) ? ("high" as const) : o.days > 0 || (usual ?? 0) > 15 ? ("medium" as const) : ("low" as const), why };
    }).sort((a, b) => ({ high: 0, medium: 1, low: 2 })[a.level] - { high: 0, medium: 1, low: 2 }[b.level] || b.dueCents - a.dueCents);

    const fixed = (plan.settings?.fixed ?? []).reduce((s, f) => s + f.cents, 0);
    const base: FinanceBase = {
      plan: plan.input,
      clientOf: Object.fromEntries(Object.entries(clientOf).filter(([k]) => used.has(k))),
      monthlyBillingCents: span ? Math.round(avg.ttc / span) : 0, monthlyVatCents: span ? Math.round(avg.vat / span) : 0, basisMonths: Math.round(span),
      termsDays: ctx.settings.paymentTermsDays ?? 30, monthlyChargesCents: (plan.payrollCents ?? 0) + fixed,
    };
    const employees = ctx.settings.laborHourlyCostCents;
    return { base, configured: plan.configured, risks, hireMonthlyCents: Math.round((employees ?? 3200) * 151.67), assumptions: [...plan.assumptions, span ? `Chantiers à venir : ${Math.round(avg.ttc / span / 100).toLocaleString("fr-FR")} € TTC facturés par mois en moyenne sur ${Math.max(Math.round(span), 1)} mois, moins ce qui est déjà signé` : "Aucune facture sur un an : les chantiers à venir ne sont pas comptés"] };
  });
}

const cents = z.number().int().min(0).max(1_000_000_000);
export const financeInput = z.object({
  months: z.union([z.literal(6), z.literal(9), z.literal(12)]), activityPercent: z.number().min(0).max(300), expensesPercent: z.number().min(0).max(300), lateDays: z.number().int().min(0).max(180), unpaidClients: z.array(zId).max(50), withQuotes: z.boolean(),
  hires: z.number().int().min(0).max(50), hireMonthlyCents: cents, hireFrom: zDate, hireRevenueCents: cents,
  siteSaleCents: cents, siteCostCents: cents, siteStart: zDate, siteDays: z.number().int().min(1).max(730), siteDepositPercent: z.number().min(0).max(100),
  loanCents: cents, loanOn: zDate, loanMonths: z.number().int().min(1).max(240), loanRatePercent: z.number().min(0).max(30), purchaseCents: cents, purchaseOn: zDate,
});

export async function saveFinance(ctx: Ctx, name: string, input: unknown) {
  guard(ctx);
  const label = parse(zText(120), name);
  const i = parse(financeInput, input);
  const { base } = await financeBase(ctx);
  const r = simulateFinance(base, i);
  const result: SimResult = {
    simulation: true, kind: "finance", title: label,
    verdict: r.negative.length ? { tone: "bad", text: `Trésorerie négative dès le ${dateFr(r.negative[0].from)}.` } : r.cushionCents ? { tone: "warn", text: "La trésorerie reste positive, mais avec moins d'un mois de charges d'avance." } : { tone: "ok", text: "La trésorerie tient sur toute la période." },
    metrics: [
      { key: "low", label: "Point le plus bas", value: r.low.balance, unit: "cents" },
      { key: "end", label: `Solde dans ${i.months} mois`, value: r.end, unit: "cents" },
      { key: "need", label: "Financement à trouver", value: r.needCents, unit: "cents" },
      { key: "result", label: "Résultat HT de la période", value: r.resultCents, unit: "cents" },
    ],
    assumptions: [`Activité ${i.activityPercent} %, dépenses ${i.expensesPercent} %, retard de paiement ${i.lateDays} jours`], warnings: [],
  };
  return mutate(ctx, async (tx) => {
    const [s] = await tx.insert(simulations).values({ companyId: ctx.companyId, userId: ctx.userId, name: label, kind: "finance", inputs: i as unknown as Record<string, unknown>, result: result as unknown as Record<string, unknown> }).returning();
    await record(tx, ctx, { type: "simulation.saved", entityType: "simulation", entityId: s.id, payload: { kind: "finance" } });
    return s;
  });
}
