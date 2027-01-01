import "server-only";
import { z } from "zod";
import { and, desc, eq, gte, inArray, isNull, lte, ne, sql } from "drizzle-orm";
import type { Tx } from "../db";
import { documents, expenses, invoiceDue, invoiceOpen, invoices, payments, purchaseOrders, quotes, sites, suppliers, timeEntries } from "../db/schema";
import { accessibleSiteIds, assertSiteAccess, requirePerm, siteFilter, type Ctx } from "../permissions";
import { record } from "../events/record";
import { forbidden, notFound } from "../lib/errors";
import { assertRefs, mutate, parse, read, today, zDate, zId, zOptText, zText } from "./_base";

export const expenseInput = z.object({
  siteId: zId.nullish(),
  supplierId: zId.nullish(),
  purchaseOrderId: zId.nullish(),
  category: z.enum(["material", "subcontracting", "equipment", "fuel", "labor", "other"]).default("material"),
  label: zText(300),
  amountHtCents: z.number().int().min(-100_000_000).max(100_000_000),
  vatCents: z.number().int().min(0).max(100_000_000).default(0),
  spentOn: zDate.optional(),
  documentId: zId.nullish(),
  notes: zOptText(2000),
});

export async function createExpense(ctx: Ctx, input: z.input<typeof expenseInput>) {
  requirePerm(ctx, "expenses.write");
  const data = parse(expenseInput, input);
  return mutate(ctx, async (tx) => {
    if (data.siteId) await assertSiteAccess(tx, ctx, "expenses.write", data.siteId);
    await assertRefs(tx, suppliers, [data.supplierId], "Fournisseur");
    await assertRefs(tx, purchaseOrders, [data.purchaseOrderId], "Commande");
    await assertRefs(tx, documents, [data.documentId], "Document");
    const [e] = await tx.insert(expenses).values({ ...data, spentOn: data.spentOn ?? today(), companyId: ctx.companyId, createdBy: ctx.userId }).returning();
    await record(tx, ctx, { type: "expense.created", entityType: "expense", entityId: e.id, payload: { siteId: e.siteId, amountHtCents: e.amountHtCents, label: e.label } });
    return e;
  });
}

export async function listExpenses(ctx: Ctx, opts: { siteId?: string; from?: string; to?: string } = {}) {
  requirePerm(ctx, "expenses.read");
  return read(ctx, async (tx) => {
    const ids = await accessibleSiteIds(tx, ctx, "expenses.read");
    return tx
      .select({ e: expenses, siteName: sites.name })
      .from(expenses)
      .leftJoin(sites, eq(sites.id, expenses.siteId))
      .where(and(siteFilter(expenses.siteId, ids), opts.siteId ? eq(expenses.siteId, opts.siteId) : undefined, opts.from ? gte(expenses.spentOn, opts.from) : undefined, opts.to ? lte(expenses.spentOn, opts.to) : undefined))
      .orderBy(desc(expenses.spentOn))
      .limit(1000);
  });
}

export async function deleteExpense(ctx: Ctx, id: string) {
  const g = requirePerm(ctx, "expenses.write");
  return mutate(ctx, async (tx) => {
    const [e] = await tx.select().from(expenses).where(eq(expenses.id, id)).for("update");
    if (!e) throw notFound("Dépense");
    if (e.siteId) await assertSiteAccess(tx, ctx, "expenses.write", e.siteId);
    else if (g.scope !== "all") throw forbidden("Une dépense hors chantier nécessite un accès global");
    await tx.delete(expenses).where(eq(expenses.id, id));
    await record(tx, ctx, { type: "expense.deleted", entityType: "expense", entityId: id, payload: { siteId: e.siteId, amountHtCents: e.amountHtCents } });
    return e;
  });
}

const laborSql = sql<number>`coalesce(sum(greatest(extract(epoch from (${timeEntries.endedAt} - ${timeEntries.startedAt})) / 3600 - ${timeEntries.breakMinutes} / 60.0, 0) * coalesce(${timeEntries.hourlyCostCents}, 0)), 0)::float`;

/**
 * Rentabilité d'un chantier : prévisionnel (devis acceptés) vs réel (dépenses + main-d'œuvre pointée).
 * Les données manquantes sont listées au lieu d'être inventées.
 */
export async function siteProfitability(ctx: Ctx, siteId: string) {
  requirePerm(ctx, "finance.read");
  return read(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "finance.read", siteId);
    const [p] = await profitabilities(tx, [siteId]);
    if (!p) throw notFound("Chantier");
    return p;
  });
}

/** Rentabilité de plusieurs chantiers, dans l'ordre demandé : cinq lectures en tout, quel que soit leur nombre. Un chantier hors des droits est omis. */
export async function siteProfitabilities(ctx: Ctx, siteIds: string[]) {
  requirePerm(ctx, "finance.read");
  if (!siteIds.length) return [];
  return read(ctx, async (tx) => {
    const allowed = await accessibleSiteIds(tx, ctx, "finance.read");
    return profitabilities(tx, allowed ? siteIds.filter((id) => allowed.includes(id)) : siteIds);
  });
}

async function profitabilities(tx: Tx, ids: string[]) {
  if (!ids.length) return [];
  const list = await tx.select({ id: sites.id, name: sites.name, budgetCents: sites.budgetCents, progress: sites.progress }).from(sites).where(inArray(sites.id, ids));
  const qs = await tx
    .select({ id: quotes.siteId, ht: sql<number>`coalesce(sum(${quotes.totalHtCents}),0)::int`, cost: sql<number>`coalesce(sum(${quotes.estimatedCostCents}),0)::int`, n: sql<number>`count(*)::int` })
    .from(quotes)
    .where(and(inArray(quotes.siteId, ids), eq(quotes.status, "accepted"), isNull(quotes.deletedAt)))
    .groupBy(quotes.siteId);
  const invs = await tx
    .select({ id: invoices.siteId, ht: sql<number>`coalesce(sum(${invoices.totalHtCents}),0)::int`, paid: sql<number>`coalesce(sum(${invoices.paidCents}),0)::int` })
    .from(invoices)
    .where(and(inArray(invoices.siteId, ids), sql`${invoices.status} <> 'draft'`))
    .groupBy(invoices.siteId);
  const exps = await tx.select({ id: expenses.siteId, total: sql<number>`coalesce(sum(${expenses.amountHtCents}),0)::int` }).from(expenses).where(inArray(expenses.siteId, ids)).groupBy(expenses.siteId);
  const labs = await tx
    .select({ id: timeEntries.siteId, cost: laborSql, missingRate: sql<number>`count(*) filter (where ${timeEntries.hourlyCostCents} is null)::int`, open: sql<number>`count(*) filter (where ${timeEntries.endedAt} is null)::int`, estimated: sql<number>`count(*) filter (where ${timeEntries.status} = 'to_confirm')::int` })
    .from(timeEntries)
    .where(and(inArray(timeEntries.siteId, ids), ne(timeEntries.status, "rejected")))
    .groupBy(timeEntries.siteId);
  return ids.flatMap((id) => {
    const site = list.find((s) => s.id === id);
    if (!site) return [];
    const q = qs.find((x) => x.id === id) ?? { ht: 0, cost: 0, n: 0 };
    const inv = invs.find((x) => x.id === id) ?? { ht: 0, paid: 0 };
    const spent = exps.find((x) => x.id === id)?.total ?? 0;
    const lab = labs.find((x) => x.id === id) ?? { cost: 0, missingRate: 0, open: 0, estimated: 0 };
    const labor = Math.round(lab.cost);
    const realCost = spent + labor;
    const missing: string[] = [];
    if (!q.n) missing.push("Aucun devis accepté : marge prévisionnelle non calculable");
    if (lab.missingRate) missing.push(`${lab.missingRate} pointage(s) sans coût horaire`);
    if (lab.estimated) missing.push(`${lab.estimated} pointage(s) à l'heure de fin estimée, à confirmer`);
    if (lab.open) missing.push(`${lab.open} pointage(s) non clôturé(s)`);
    const revenue = q.ht || inv.ht;
    return [{
      site,
      planned: { revenueHtCents: q.ht, costCents: q.cost, marginCents: q.ht - q.cost, marginRate: q.ht ? (q.ht - q.cost) / q.ht : null },
      actual: {
        invoicedHtCents: inv.ht,
        collectedTtcCents: inv.paid,
        expensesCents: spent,
        laborCents: labor,
        totalCostCents: realCost,
        marginCents: revenue - realCost,
        marginRate: revenue ? (revenue - realCost) / revenue : null,
      },
      budgetUsedRate: site.budgetCents ? realCost / site.budgetCents : null,
      missing,
      assumptions: ["Revenu de référence = devis acceptés HT, sinon facturé HT", "Main-d'œuvre = heures pointées clôturées × coût horaire figé au pointage"],
    }];
  });
}

/** Encaissements des seuls chantiers visibles (un paiement suit le chantier de sa facture). */
const paymentScope = (ids: string[] | null) => (ids === null ? undefined : sql`${payments.invoiceId} in (select ${invoices.id} from ${invoices} where ${siteFilter(invoices.siteId, ids)})`);

/** « Combien ai-je réellement gagné cette semaine ? » : distingue facturé, encaissé, dépensé, coûts réels. Limité aux chantiers de la personne si elle ne voit pas tout. */
export async function periodSummary(ctx: Ctx, from: string, to: string) {
  requirePerm(ctx, "finance.read");
  parse(z.object({ from: zDate, to: zDate }), { from, to });
  return read(ctx, async (tx) => {
    const ids = await accessibleSiteIds(tx, ctx, "finance.read");
    const [inv] = await tx
      .select({ ht: sql<number>`coalesce(sum(${invoices.totalHtCents}),0)::int`, ttc: sql<number>`coalesce(sum(${invoices.totalTtcCents}),0)::int`, n: sql<number>`count(*)::int` })
      .from(invoices)
      .where(and(sql`${invoices.status} <> 'draft'`, gte(invoices.issueDate, from), lte(invoices.issueDate, to), siteFilter(invoices.siteId, ids)));
    const [pay] = await tx.select({ total: sql<number>`coalesce(sum(${payments.amountCents}),0)::int`, n: sql<number>`count(*)::int` }).from(payments).where(and(gte(payments.paidOn, from), lte(payments.paidOn, to), paymentScope(ids)));
    const [exp] = await tx.select({ total: sql<number>`coalesce(sum(${expenses.amountHtCents}),0)::int`, n: sql<number>`count(*)::int` }).from(expenses).where(and(gte(expenses.spentOn, from), lte(expenses.spentOn, to), siteFilter(expenses.siteId, ids)));
    const [lab] = await tx
      .select({ cost: laborSql, missingRate: sql<number>`count(*) filter (where ${timeEntries.hourlyCostCents} is null)::int` })
      .from(timeEntries)
      .where(and(ne(timeEntries.status, "rejected"), sql`(${timeEntries.startedAt} at time zone 'Europe/Paris')::date >= ${from}`, sql`(${timeEntries.startedAt} at time zone 'Europe/Paris')::date <= ${to}`, siteFilter(timeEntries.siteId, ids)));
    const [unpaid] = await tx
      .select({ total: sql<number>`coalesce(sum(${invoiceDue}),0)::int`, n: sql<number>`count(*)::int` })
      .from(invoices)
      .where(and(invoiceOpen, siteFilter(invoices.siteId, ids)));
    const laborCents = Math.round(lab.cost);
    const missing: string[] = [];
    if (lab.missingRate) missing.push(`${lab.missingRate} pointage(s) sans coût horaire : main-d'œuvre sous-estimée`);
    if (!exp.n) missing.push("Aucune dépense enregistrée sur la période");
    return {
      period: { from, to },
      invoicedHtCents: inv.ht,
      invoicedTtcCents: inv.ttc,
      invoicesCount: inv.n,
      collectedCents: pay.total,
      expensesHtCents: exp.total,
      laborCostCents: laborCents,
      grossMarginOnInvoicedCents: inv.ht - exp.total - laborCents,
      cashResultCents: pay.total - exp.total - laborCents,
      outstandingReceivablesCents: unpaid.total,
      outstandingInvoices: unpaid.n,
      missing,
      assumptions: [
        "Facturé = factures émises sur la période (date d'émission)",
        "Encaissé = paiements enregistrés sur la période (TTC)",
        "Coûts réels = dépenses HT + heures pointées × coût horaire ; charges fixes non incluses",
      ],
    };
  });
}

/** Prévision de trésorerie simple : encaissements attendus (échéances) moins dépenses récurrentes estimées. */

/**
 * Séries mensuelles (6 derniers mois par défaut, mois en cours inclus) pour les mini-courbes et graphiques :
 * facturé HT, encaissé, dépenses HT. Mêmes règles que periodSummary (factures émises, paiements enregistrés).
 */
export async function monthlySeries(ctx: Ctx, months = 6) {
  requirePerm(ctx, "finance.read");
  const n = Math.min(Math.max(months, 2), 24);
  const now = new Date();
  const keys = Array.from({ length: n }, (_, k) => {
    const d = new Date(Date.UTC(now.getFullYear(), now.getMonth() - (n - 1 - k), 1));
    return d.toISOString().slice(0, 7);
  });
  const from = `${keys[0]}-01`;
  return read(ctx, async (tx) => {
    const ids = await accessibleSiteIds(tx, ctx, "finance.read");
    const inv = await tx
      .select({ m: sql<string>`to_char(${invoices.issueDate}::date, 'YYYY-MM')`, v: sql<number>`coalesce(sum(${invoices.totalHtCents}),0)::int` })
      .from(invoices)
      .where(and(sql`${invoices.status} <> 'draft'`, gte(invoices.issueDate, from), siteFilter(invoices.siteId, ids)))
      .groupBy(sql`1`);
    const pay = await tx
      .select({ m: sql<string>`to_char(${payments.paidOn}::date, 'YYYY-MM')`, v: sql<number>`coalesce(sum(${payments.amountCents}),0)::int` })
      .from(payments)
      .where(and(gte(payments.paidOn, from), paymentScope(ids)))
      .groupBy(sql`1`);
    const exp = await tx
      .select({ m: sql<string>`to_char(${expenses.spentOn}::date, 'YYYY-MM')`, v: sql<number>`coalesce(sum(${expenses.amountHtCents}),0)::int` })
      .from(expenses)
      .where(and(gte(expenses.spentOn, from), siteFilter(expenses.siteId, ids)))
      .groupBy(sql`1`);
    const pick = (rows: { m: string; v: number }[], k: string) => rows.find((r) => r.m === k)?.v ?? 0;
    return keys.map((k) => ({ month: k, invoicedHtCents: pick(inv, k), collectedCents: pick(pay, k), expensesHtCents: pick(exp, k) }));
  });
}
