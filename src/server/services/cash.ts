import "server-only";
import { z } from "zod";
import { and, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { bankLines, clients, companies, expenses, invoiceDue, invoiceOpen, invoices, memberships, payments, purchaseOrderLines, purchaseOrders, quotes, sites, suppliers, timeEntries, workers, type CashSettings } from "../db/schema";
import { grantOf, requirePerm, type Ctx } from "../permissions";
import { record } from "../events/record";
import { AppError, forbidden } from "../lib/errors";
import type { Tx } from "../db";
import { cashScenarios, cashWeeks, median, type CashFlow, type CashPlanInput } from "@/lib/cash";
import { guessCash } from "@/lib/cash-guess";
import { dueNow } from "@/lib/progress-billing";
import { addDays, nextWorkday } from "@/lib/workdays";
import { mutate, parse, read, today, zDate, zText } from "./_base";

const DAYS = 91; // 13 semaines
const lastDay = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0, 12)).toISOString().slice(0, 10);
/** Jour du mois demandé, ramené au dernier jour des mois courts. */
const monthDay = (m: string, day: number) => { const end = lastDay(m); const d = `${m}-${String(day).padStart(2, "0")}`; return d > end ? end : d; };
const laborCost = sql<number>`coalesce(sum(greatest(extract(epoch from (${timeEntries.endedAt} - ${timeEntries.startedAt})) / 3600 - ${timeEntries.breakMinutes} / 60.0, 0) * coalesce(${timeEntries.hourlyCostCents}, 0)), 0)::float`;

type PayrollFrom = "you" | "team" | "clock" | "none";

/** Un mois de salaires d'après les fiches de l'équipe. Les intérimaires sont facturés par leur agence, et un stagiaire sans coût n'est pas compté. */
async function teamPayroll(tx: Tx, settings: Ctx["settings"], companyId: string) {
  const list = await tx.select({ cost: workers.hourlyCostCents, contract: workers.contract, membershipId: workers.membershipId, role: memberships.role }).from(workers).leftJoin(memberships, and(eq(memberships.id, workers.membershipId), eq(memberships.companyId, companyId)))
    .where(and(eq(workers.companyId, companyId), eq(workers.kind, "employee"), eq(workers.active, true), isNull(workers.deletedAt), sql`${workers.contract} is distinct from 'temp'`));
  const known = list.map((w) => ({ own: !!w.cost, cents: w.cost || (w.contract === "intern" || w.role === "owner" ? 0 : settings.laborHourlyCostCents ?? 0) })).filter((w) => w.cents > 0);
  return { cents: Math.round(known.reduce((s, w) => s + w.cents, 0) * 151.67), people: known.length, guessed: known.some((w) => !w.own) };
}

/** Toute l'entreprise est concernée (solde bancaire, salaires) : réservé à ceux qui voient toutes les finances. */
export const canSeeCash = (ctx: Ctx) => grantOf(ctx, "finance.read")?.scope === "all";

/** Solde estimé aujourd'hui : solde saisi, puis relevés importés, puis paiements et dépenses enregistrés après le dernier relevé. */
async function currentBalance(tx: Tx, cash: CashSettings) {
  const [bank] = await tx.select({ sum: sql<number>`coalesce(sum(${bankLines.amountCents}), 0)::float`, last: sql<string | null>`max(${bankLines.bookedOn})::text` }).from(bankLines).where(gt(bankLines.bookedOn, cash.balanceOn));
  const from = bank.last ?? cash.balanceOn;
  const [[p], [e]] = await Promise.all([
    tx.select({ v: sql<number>`coalesce(sum(${payments.amountCents}), 0)::float` }).from(payments).where(and(gt(payments.paidOn, from), sql`${payments.paidOn} <= ${today()}`)),
    // Une sortie de stock est un coût de chantier, pas un paiement.
    tx.select({ v: sql<number>`coalesce(sum(${expenses.amountHtCents} + ${expenses.vatCents}), 0)::float` }).from(expenses).where(and(gt(expenses.spentOn, from), sql`${expenses.spentOn} <= ${today()} and ${expenses.notes} is distinct from 'Sortie de stock'`)),
  ]);
  return { cents: Math.round(cash.balanceCents + bank.sum + p.v - e.v), bankUntil: bank.last };
}

export async function cashPlanTx(tx: Tx, settings: Ctx["settings"], companyId: string, horizon = DAYS) {
  const now = today();
  const end = addDays(now, horizon);
  const cash = settings.cash ?? null;
  const vatExempt = !!settings.legal?.vatExempt;
  const vatMode = vatExempt ? "none" : (cash?.vat ?? "monthly");
  const terms = settings.paymentTermsDays ?? 30;
  const mine = (col: { companyId: unknown }) => eq(col.companyId as never, companyId);
  const assumptions: string[] = [];

  // ----- Délai de paiement réel de chaque client (médiane, factures soldées) -----
  const paid = await tx
    .select({ clientId: invoices.clientId, delay: sql<number>`(max(${payments.paidOn}) - ${invoices.dueDate})::int` })
    .from(invoices).innerJoin(payments, eq(payments.invoiceId, invoices.id))
    .where(and(mine(invoices), eq(invoices.status, "paid"), sql`${invoices.kind} <> 'credit_note' and ${invoices.dueDate} is not null and ${invoices.dueDate} > current_date - 730`))
    .groupBy(invoices.id);
  const clamp = (n: number) => Math.min(Math.max(n, -15), 90);
  const general = clamp(median(paid.map((p) => p.delay)));
  const habit = (clientId: string) => {
    const l = paid.filter((p) => p.clientId === clientId).map((p) => p.delay);
    return l.length >= 2 ? { days: clamp(median(l)), known: true } : { days: general, known: false };
  };
  assumptions.push(paid.length ? `Paiement des clients : leur retard habituel (${general > 0 ? `${general} jours en général` : "à l'échéance en général"}), client par client dès deux factures réglées` : "Paiement des clients à l'échéance (pas encore assez de factures réglées pour connaître leurs habitudes)");

  const flows: CashFlow[] = [];
  const chase: { id: string; number: string | null; client: string; cents: number; days: number }[] = [];

  // ----- Factures émises -----
  const open = await tx.select({ i: invoices, due: invoiceDue, client: clients.name }).from(invoices).innerJoin(clients, eq(clients.id, invoices.clientId)).where(and(mine(invoices), invoiceOpen));
  for (const { i, due, client } of open) {
    if (due <= 0) continue;
    const share = i.totalTtcCents ? i.totalVatCents / i.totalTtcCents : 0;
    const n = dueNow(i, now);
    if (n.cents > 0) {
      const late = n.since ? daysLate(n.since, now) : 0;
      const usual = addDays(n.since ?? now, habit(i.clientId).days);
      // Déjà plus tard que d'habitude : on ne compte pas dessus demain.
      const date = usual > now ? usual : addDays(now, late > 60 ? 30 : late > 30 ? 14 : 7);
      flows.push({ date, cents: n.cents, vatCents: Math.round(n.cents * share), kind: "invoice", label: `Facture ${i.number} · ${client}`, href: `/invoices/${i.id}`, slip: late > 60 ? null : 21 });
      if (late > 0) chase.push({ id: i.id, number: i.number, client, cents: n.cents, days: late });
    }
    if (n.held > 0 && i.retentionDueDate) flows.push({ date: i.retentionDueDate, cents: n.held, vatCents: Math.round(n.held * share), kind: "retention", label: `Retenue de garantie ${i.number} · ${client}`, href: `/invoices/${i.id}`, slip: 30 });
  }

  // ----- Devis acceptés : ce qui reste à facturer -----
  const accepted = await tx
    .select({
      q: quotes, client: clients.name, siteStart: sites.startDate, siteEnd: sites.endDate, siteStatus: sites.status, progress: sites.progress,
      billed: sql<number>`(select coalesce(sum(i.total_ttc_cents), 0) from invoices i where i.quote_id = quotes.id and i.status <> 'draft')::float`,
      situations: sql<number>`(select count(*) from invoices i where i.quote_id = quotes.id and i.kind = 'progress')::int`,
    })
    .from(quotes).innerJoin(clients, eq(clients.id, quotes.clientId)).leftJoin(sites, eq(sites.id, quotes.siteId))
    .where(and(mine(quotes), eq(quotes.status, "accepted"), isNull(quotes.deletedAt)));
  const toBill: { quoteId: string; number: string; client: string; cents: number; progress: number }[] = [];
  let unknownDates = 0;
  for (const a of accepted) {
    const left = Math.round(a.q.totalTtcCents - a.billed);
    if (left < 100 || a.siteStatus === "paused" || a.siteStatus === "archived") continue;
    const share = a.q.totalTtcCents ? a.q.totalVatCents / a.q.totalTtcCents : 0;
    const base = { kind: "tobill" as const, href: `/quotes/${a.q.id}`, slip: 30 };
    if (!a.siteEnd) unknownDates++;
    const finish = a.siteEnd && a.siteEnd > now ? a.siteEnd : addDays(now, a.siteEnd ? 14 : 45);
    const wait = Math.max(terms + habit(a.q.clientId).days, 0);
    // Facturé par situations : une part à chaque fin de mois jusqu'à la fin du chantier. Sinon, tout à la fin.
    const dates: string[] = [];
    if (a.situations) for (let m = now.slice(0, 7); lastDay(m) < finish; m = addDays(lastDay(m), 1).slice(0, 7)) dates.push(lastDay(m));
    dates.push(finish);
    dates.forEach((d, k) => {
      const cents = Math.floor(left / dates.length) + (k === dates.length - 1 ? left % dates.length : 0);
      flows.push({ ...base, date: addDays(d, wait), cents, vatCents: Math.round(cents * share), label: `${a.situations ? "Situation à venir" : "Reste à facturer"}, devis ${a.q.number} · ${a.client}` });
    });
    // Travaux faits mais pas facturés : l'argent le plus facile à aller chercher.
    const ready = Math.round((a.q.totalTtcCents * (a.progress ?? 0)) / 100 - a.billed);
    if (ready > 50_000) toBill.push({ quoteId: a.q.id, number: a.q.number, client: a.client, cents: ready, progress: a.progress ?? 0 });
  }
  if (accepted.length) assumptions.push(`Travaux signés pas encore facturés : facturés à la fin du chantier (ou chaque fin de mois s'il est suivi par situations), puis payés à ${terms} jours et selon les habitudes du client${unknownDates ? ` ; ${unknownDates} devis sans date de fin, comptés dans 45 jours` : ""}`);

  // ----- Dépenses habituelles et commandes -----
  const [avg] = await tx
    .select({
      ttc: sql<number>`coalesce(sum(${expenses.amountHtCents} + ${expenses.vatCents}), 0)::float`,
      vat: sql<number>`coalesce(sum(${expenses.vatCents}), 0)::float`,
      first: sql<string | null>`min(${expenses.spentOn})::text`,
    })
    .from(expenses)
    .where(and(mine(expenses), sql`${expenses.spentOn} > current_date - 91 and ${expenses.spentOn} <= current_date and ${expenses.category} <> 'labor' and ${expenses.notes} is distinct from 'Sortie de stock'`, cash?.fixed.length ? sql`${expenses.siteId} is not null` : undefined));
  const spanDays = avg.first ? Math.min(Math.max((Date.parse(now) - Date.parse(avg.first)) / 86_400_000, 30), 91) : 91;
  const orders = await tx
    .select({ id: purchaseOrders.id, number: purchaseOrders.number, supplier: suppliers.name, expected: purchaseOrders.expectedDate, left: sql<number>`coalesce(sum(greatest(${purchaseOrderLines.quantity} - ${purchaseOrderLines.receivedQuantity}, 0) * ${purchaseOrderLines.unitPriceCents}), 0)::float` })
    .from(purchaseOrders).innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId)).innerJoin(purchaseOrderLines, eq(purchaseOrderLines.purchaseOrderId, purchaseOrders.id))
    .where(and(mine(purchaseOrders), inArray(purchaseOrders.status, ["approved", "ordered", "partially_delivered"])))
    .groupBy(purchaseOrders.id, suppliers.name);
  const orderFlows: CashFlow[] = orders.filter((o) => o.left > 0).map((o) => {
    const ht = Math.round(o.left);
    const vat = vatExempt ? 0 : Math.round(ht * 0.2);
    return { date: addDays(o.expected && o.expected > now ? o.expected : now, 30), cents: -(ht + vatOnPurchase(ht)), vatCents: vat, kind: "order", label: `Commande ${o.number} · ${o.supplier}`, href: `/purchases/${o.id}` };
  });
  flows.push(...orderFlows);
  const weekly = (avg.ttc / spanDays) * 7;
  if (weekly > 0) {
    for (let k = 0; k * 7 < horizon; k++) {
      const from = addDays(now, k * 7), to = addDays(from, 6);
      // Les commandes connues de la semaine font partie des dépenses habituelles : seul le complément est ajouté.
      const known = -orderFlows.filter((f) => f.date >= from && f.date <= to).reduce((s, f) => s + f.cents, 0);
      const cents = Math.round(Math.max(weekly - known, 0));
      if (cents) flows.push({ date: nextWorkday(addDays(from, 3)), cents: -cents, vatCents: Math.round(cents * (avg.ttc ? avg.vat / avg.ttc : 0)), kind: "regular", label: "Dépenses habituelles (matériaux, carburant, sous-traitance…)" });
    }
    assumptions.push(`Dépenses habituelles : ${Math.round(weekly / 100).toLocaleString("fr-FR")} € TTC par semaine, d'après les ${Math.round(spanDays)} derniers jours, commandes en cours comprises`);
  }

  // ----- Salaires -----
  let payroll = cash?.payrollCents ?? null;
  let payrollFrom: PayrollFrom = "you";
  if (payroll == null) {
    const team = await teamPayroll(tx, settings, companyId);
    if (team.cents) {
      payroll = team.cents;
      payrollFrom = "team";
      assumptions.push(`Salaires : ${team.people} ${team.people > 1 ? "personnes" : "personne"} à 35 h par semaine, au coût horaire de chaque fiche${team.guessed ? " (ou celui de l'entreprise quand il manque)" : ""}`);
    } else {
      const [l] = await tx.select({ cost: laborCost, first: sql<string | null>`min(${timeEntries.startedAt})::date::text` }).from(timeEntries).innerJoin(workers, eq(workers.id, timeEntries.workerId)).where(and(mine(timeEntries), eq(workers.kind, "employee"), sql`${timeEntries.status} <> 'rejected' and ${timeEntries.startedAt} > now() - interval '91 days'`));
      const span = l.first ? Math.min(Math.max((Date.parse(now) - Date.parse(l.first)) / 86_400_000, 30), 91) : 91;
      payroll = Math.round((l.cost / span) * 30.4);
      payrollFrom = payroll ? "clock" : "none";
      assumptions.push(payroll ? "Salaires estimés d'après les pointages : indiquez le vrai montant dans les réglages" : "Aucun salaire compté : indiquez-les dans les réglages");
    }
  }
  for (let m = now.slice(0, 7); `${m}-01` <= end; m = addDays(lastDay(m), 1).slice(0, 7)) {
    if (payroll && lastDay(m) >= now) flows.push({ date: lastDay(m), cents: -payroll, kind: "payroll", label: "Salaires et cotisations" });
    for (const f of cash?.fixed ?? []) if (monthDay(m, f.day) > now) flows.push({ date: monthDay(m, f.day), cents: -f.cents, kind: "fixed", label: f.label });
  }

  // ----- TVA déjà encaissée ou payée, pas encore reversée -----
  const vatKnown: Record<string, number> = {};
  if (vatMode !== "none") {
    const y = Number(now.slice(0, 4)), mo = Number(now.slice(5, 7));
    const back = vatMode === "monthly" ? 1 : ((mo - 1) % 3) + 3;
    const from = new Date(Date.UTC(y, mo - 1 - back, 1, 12)).toISOString().slice(0, 10);
    const got = await tx.select({ m: sql<string>`to_char(${payments.paidOn}, 'YYYY-MM')`, v: sql<number>`coalesce(sum(${payments.amountCents}::float * ${invoices.totalVatCents} / nullif(${invoices.totalTtcCents}, 0)), 0)::float` }).from(payments).innerJoin(invoices, eq(invoices.id, payments.invoiceId)).where(and(mine(payments), sql`${payments.paidOn} >= ${from}::date and ${payments.paidOn} <= current_date`)).groupBy(sql`1`);
    const spent = await tx.select({ m: sql<string>`to_char(${expenses.spentOn}, 'YYYY-MM')`, v: sql<number>`coalesce(sum(${expenses.vatCents}), 0)::float` }).from(expenses).where(and(mine(expenses), sql`${expenses.spentOn} >= ${from}::date and ${expenses.spentOn} <= current_date`)).groupBy(sql`1`);
    for (const r of got) vatKnown[r.m] = (vatKnown[r.m] ?? 0) + r.v;
    for (const r of spent) vatKnown[r.m] = (vatKnown[r.m] ?? 0) - r.v;
    assumptions.push(`TVA reversée le 20 du mois suivant ${vatMode === "monthly" ? "chaque mois" : "chaque trimestre"}, calculée sur les encaissements`);
  }

  // ----- Devis en attente, pondérés par le taux de signature réel -----
  const sent = await tx.select({ q: quotes, client: clients.name }).from(quotes).innerJoin(clients, eq(clients.id, quotes.clientId)).where(and(mine(quotes), eq(quotes.status, "sent"), isNull(quotes.deletedAt), sql`(${quotes.validUntil} is null or ${quotes.validUntil} >= current_date)`));
  const [rate] = await tx.select({ yes: sql<number>`count(*) filter (where ${quotes.status} = 'accepted')::int`, all: sql<number>`count(*) filter (where ${quotes.status} in ('accepted','refused','expired'))::int` }).from(quotes).where(and(mine(quotes), isNull(quotes.deletedAt), sql`${quotes.createdAt} > now() - interval '365 days' and (${quotes.refusalReason} is null or ${quotes.refusalReason} not like 'Variante %')`));
  const winRate = rate.all >= 5 ? rate.yes / rate.all : 0.4;
  const deposit = Math.min(Math.max(settings.depositPercent ?? 30, 0), 100) / 100;
  const seen = new Set<string>();
  const pending: CashFlow[] = sent.flatMap(({ q, client }) => {
    // Plusieurs variantes d'une même demande : une seule sera signée.
    if (q.variantGroupId && seen.has(q.variantGroupId)) return [];
    if (q.variantGroupId) seen.add(q.variantGroupId);
    const ttc = q.totalTtcCents * winRate, vat = q.totalVatCents * winRate;
    const label = `Devis ${q.number} · ${client} (${Math.round(winRate * 100)} % de chances)`;
    const href = `/quotes/${q.id}`;
    const cost = Math.round(q.estimatedCostCents * winRate);
    return [
      ...(deposit ? [{ date: addDays(now, 21), cents: Math.round(ttc * deposit), vatCents: Math.round(vat * deposit), kind: "quote" as const, label: `Acompte, ${label}`, href }] : []),
      { date: addDays(now, 60 + terms), cents: Math.round(ttc * (1 - deposit)), vatCents: Math.round(vat * (1 - deposit)), kind: "quote" as const, label: `Solde, ${label}`, href },
      ...(cost ? [{ date: addDays(now, 45), cents: -cost, kind: "works" as const, label: `Coût des travaux, ${label}`, href }] : []),
    ];
  });

  const balance = cash ? await currentBalance(tx, cash) : { cents: 0, bankUntil: null };
  const input: CashPlanInput = { start: now, balanceCents: balance.cents, days: horizon, flows, quotes: pending, vat: vatMode, vatKnown };
  const s = cashScenarios(input);
  return {
    input,
    configured: !!cash,
    settings: cash,
    today: now,
    balanceCents: balance.cents,
    bankUntil: balance.bankUntil,
    payrollCents: payroll,
    payrollEstimated: cash?.payrollCents == null,
    payrollFrom,
    likely: s.likely,
    careful: s.careful,
    signed: s.signed,
    weeks: cashWeeks(s.likely),
    chase: chase.sort((a, b) => b.cents - a.cents).slice(0, 5),
    toBill: toBill.sort((a, b) => b.cents - a.cents).slice(0, 5),
    pendingQuotes: { count: sent.length, winRate, estimated: rate.all < 5 },
    assumptions,
  };

  function vatOnPurchase(ht: number) {
    return Math.round(ht * 0.2); // une entreprise en franchise paie la TVA sans la récupérer
  }
}
const daysLate = (since: string, now: string) => (since >= now ? 0 : Math.max(1, Math.round((Date.parse(now) - Date.parse(since)) / 86_400_000)));

export async function cashPlan(ctx: Ctx) {
  requirePerm(ctx, "finance.read");
  if (!canSeeCash(ctx)) throw forbidden("La trésorerie de l'entreprise est réservée aux personnes qui voient toutes les finances");
  return read(ctx, (tx) => cashPlanTx(tx, ctx.settings, ctx.companyId));
}

/**
 * Ce que l'application sait déjà, pour ne demander que le solde : relevés importés d'abord, sinon les dépenses sans chantier.
 * Les salaires viennent de l'équipe (voir teamPayroll) et suivent donc ses changements.
 */
async function guessTx(tx: Tx) {
  const since = addDays(today(), -200);
  const bank = await tx.select({ on: bankLines.bookedOn, label: bankLines.label, cents: sql<number>`-${bankLines.amountCents}`.mapWith(Number) }).from(bankLines).where(and(gt(bankLines.bookedOn, since), sql`${bankLines.amountCents} < 0`)).limit(8000);
  const spent = await tx.select({ on: expenses.spentOn, label: expenses.label, cents: sql<number>`${expenses.amountHtCents} + ${expenses.vatCents}`.mapWith(Number) }).from(expenses).where(and(gt(expenses.spentOn, since), isNull(expenses.siteId), sql`${expenses.notes} is distinct from 'Sortie de stock'`)).limit(4000);
  const b = guessCash(bank), e = guessCash(spent);
  return { ...b, fixed: b.fixed.length ? b.fixed : e.fixed, fixedFrom: b.fixed.length ? ("bank" as const) : e.fixed.length ? ("expenses" as const) : null, vat: b.vat, bank: bank.length > 0 };
}
export type CashKnown = Awaited<ReturnType<typeof guessTx>>;
export async function cashKnown(ctx: Ctx) {
  requirePerm(ctx, "finance.read");
  if (!canSeeCash(ctx)) throw forbidden();
  return read(ctx, guessTx);
}

const canSetCash = (ctx: Ctx) => canSeeCash(ctx) && ["owner", "admin"].includes(ctx.role);
const writeCash = async (tx: Tx, ctx: Ctx, cash: CashSettings) => {
  // Une seule clé modifiée en base : un réglage changé ailleurs au même moment n'est pas écrasé.
  await tx.update(companies).set({ settings: sql`${companies.settings} || ${JSON.stringify({ cash })}::jsonb` }).where(eq(companies.id, ctx.companyId));
  await record(tx, ctx, { type: "company.settings_updated", entityType: "company", entityId: ctx.companyId, payload: { keys: ["cash"] } });
};

/** Le relevé importé donne le solde : la prévision se règle seule, puis se cale à chaque nouveau relevé. */
export async function cashFromStatement(ctx: Ctx, balance: { cents: number; on: string }) {
  if (!canSetCash(ctx) || balance.on > today()) return false;
  return mutate(ctx, async (tx) => {
    const [co] = await tx.select({ settings: companies.settings }).from(companies).where(eq(companies.id, ctx.companyId)).for("update");
    const cur = co.settings.cash;
    if (cur && cur.balanceOn > balance.on) return false;
    const at = { balanceCents: balance.cents, balanceOn: balance.on };
    if (cur) await writeCash(tx, ctx, { ...cur, ...at });
    else {
      const g = await guessTx(tx);
      await writeCash(tx, ctx, { ...at, payrollCents: g.payroll?.cents ?? null, fixed: g.fixed, vat: co.settings.legal?.vatExempt ? "none" : (g.vat ?? "monthly"), auto: true });
    }
    return true;
  });
}

/** « C'est juste » : ce que l'application a compris du relevé est confirmé. */
export async function confirmCash(ctx: Ctx) {
  if (!canSetCash(ctx)) throw forbidden("Réservé au patron et aux administrateurs");
  await mutate(ctx, async (tx) => {
    const [co] = await tx.select({ settings: companies.settings }).from(companies).where(eq(companies.id, ctx.companyId)).for("update");
    if (co.settings.cash?.auto) await writeCash(tx, ctx, { ...co.settings.cash, auto: false });
  });
}

/** Résumé pour l'assistant : semaines, points bas et actions possibles, sans le détail jour par jour. */
export async function cashSummary(ctx: Ctx) {
  const p = await cashPlan(ctx);
  const sc = (s: { low: { date: string; balance: number }; end: number; firstNegative: string | null }) => ({ lowestCents: s.low.balance, lowestOn: s.low.date, endCents: s.end, firstNegativeOn: s.firstNegative });
  return {
    balanceCents: p.configured ? p.balanceCents : null,
    warning: p.configured ? null : "Le solde de départ n'est pas renseigné : seules les variations ont un sens. À régler sur /finance/cash.",
    likely: sc(p.likely), careful: sc(p.careful), ifPendingQuotesSigned: p.signed && sc(p.signed),
    weeks: p.weeks.map((w) => ({ from: w.from, to: w.to, inCents: w.inCents, outCents: w.outCents, endCents: w.endCents, main: [...w.flows].sort((a, b) => Math.abs(b.cents) - Math.abs(a.cents)).slice(0, 4).map((f) => ({ date: f.date, label: f.label, cents: f.cents })) })),
    lateInvoicesToChase: p.chase, workDoneNotBilled: p.toBill, assumptions: p.assumptions, url: "/finance/cash",
  };
}

const cashInput = z.object({
  balanceCents: z.number().int().min(-1_000_000_000).max(1_000_000_000),
  balanceOn: zDate,
  payrollCents: z.number().int().min(0).max(1_000_000_000).nullish(),
  fixed: z.array(z.object({ label: zText(80), cents: z.number().int().min(1).max(100_000_000), day: z.number().int().min(1).max(31) })).max(30),
  vat: z.enum(["monthly", "quarterly", "none"]),
});
export async function saveCashSettings(ctx: Ctx, input: z.input<typeof cashInput>) {
  requirePerm(ctx, "finance.read");
  if (!canSetCash(ctx)) throw forbidden("Réservé au patron et aux administrateurs");
  const d = parse(cashInput, input);
  if (d.balanceOn > today()) throw new AppError("La date du solde ne peut pas être dans le futur", "invalid");
  return mutate(ctx, (tx) => writeCash(tx, ctx, d));
}
