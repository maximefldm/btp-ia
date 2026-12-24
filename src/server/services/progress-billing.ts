import "server-only";
import { z } from "zod";
import { and, asc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { clients, invoiceLines, invoices, quoteLines, quotes, sites } from "../db/schema";
import { accessibleSiteIds, assertSiteAccess, requirePerm, type Ctx } from "../permissions";
import { record } from "../events/record";
import { AppError, notFound } from "../lib/errors";
import type { Tx } from "../db";
import { computeSituation, MAX_RETENTION, type ByRate } from "@/lib/progress-billing";
import { computeTotals } from "./billing";
import { mutate, parse, read, today, zDate, zId } from "./_base";

/** Tout ce qui a déjà été facturé sur un devis : situations en cours de validité et acomptes, avoirs déduits. */
async function billedState(tx: Tx, quoteId: string) {
  const all = await tx.select().from(invoices).where(eq(invoices.quoteId, quoteId)).orderBy(asc(invoices.createdAt));
  const credits = all.filter((i) => i.kind === "credit_note" && i.status !== "draft");
  const creditedHt = (id: string) => -credits.filter((c) => c.creditedInvoiceId === id).reduce((s, c) => s + c.totalHtCents, 0);
  // Une facture entièrement reprise par avoir ne compte plus : ses travaux peuvent être refacturés.
  const live = all.filter((i) => i.kind !== "credit_note" && i.status !== "cancelled" && !(i.totalHtCents > 0 && creditedHt(i.id) >= i.totalHtCents));
  const situations = live.filter((i) => i.kind === "progress" && i.progress);
  const deposits = live.filter((i) => i.kind === "deposit");

  const billed: Record<string, number> = {};
  const depositsUsed: ByRate = {};
  for (const s of situations) {
    for (const l of s.progress!.lines) billed[l.quoteLineId] = (billed[l.quoteLineId] ?? 0) + l.amountCents;
    for (const d of s.progress!.deposits) depositsUsed[d.rate] = (depositsUsed[d.rate] ?? 0) + d.amountCents;
  }
  const depositTotals: ByRate = {};
  const ids = [...deposits.map((d) => d.id), ...credits.filter((c) => deposits.some((d) => d.id === c.creditedInvoiceId)).map((c) => c.id)];
  if (ids.length) for (const l of await tx.select().from(invoiceLines).where(inArray(invoiceLines.invoiceId, ids))) depositTotals[l.vatRate] = (depositTotals[l.vatRate] ?? 0) + Math.round(l.quantity * l.unitPriceCents);
  return { all, live, situations, deposits, billed, depositTotals, depositsUsed };
}

async function loadQuote(tx: Tx, ctx: Ctx, quoteId: string, perm: "invoices.read" | "invoices.write", lock = false) {
  const q0 = tx.select().from(quotes).where(and(eq(quotes.id, quoteId), isNull(quotes.deletedAt)));
  const [q] = lock ? await q0.for("update") : await q0;
  if (!q) throw notFound("Devis");
  const ids = await accessibleSiteIds(tx, ctx, perm);
  if (ids !== null) {
    if (!q.siteId) throw notFound("Devis");
    await assertSiteAccess(tx, ctx, perm, q.siteId);
  }
  return { q, lines: await tx.select().from(quoteLines).where(eq(quoteLines.quoteId, quoteId)).orderBy(asc(quoteLines.position)) };
}

/** Pourquoi ce devis ne peut pas (ou plus) être facturé par situation. null = possible. */
function blockedReason(q: typeof quotes.$inferSelect, st: Awaited<ReturnType<typeof billedState>>) {
  if (q.status !== "accepted") return "Le devis doit d'abord être accepté.";
  const full = st.live.find((i) => i.kind === "invoice" || i.kind === "final");
  if (full) return `Ce devis est déjà facturé en totalité (${full.number ?? "brouillon en cours"}).`;
  const draft = st.live.find((i) => i.status === "draft");
  if (draft) return `${draft.kind === "deposit" ? "Un acompte" : "Une situation"} est encore en brouillon : émettez-la ou supprimez-la d'abord.`;
  if (q.totalHtCents <= 0) return "Ce devis n'a pas de montant à facturer.";
  if (st.situations.length && Object.values(st.billed).reduce((s, v) => s + v, 0) === q.totalHtCents) return "Tous les travaux de ce devis sont facturés.";
  return null;
}

export async function situationBoard(ctx: Ctx, quoteId: string) {
  requirePerm(ctx, "invoices.read");
  return read(ctx, async (tx) => {
    const { q, lines } = await loadQuote(tx, ctx, quoteId, "invoices.read");
    const st = await billedState(tx, quoteId);
    const [client] = await tx.select({ id: clients.id, name: clients.name }).from(clients).where(eq(clients.id, q.clientId));
    const [site] = q.siteId ? await tx.select({ id: sites.id, name: sites.name, progress: sites.progress }).from(sites).where(eq(sites.id, q.siteId)) : [];
    const lastRate = (() => {
      const l = st.situations.at(-1);
      return l && l.totalTtcCents > 0 && l.progress!.lines.length ? retentionRateOf(l) : 0;
    })();
    const retention = st.live.filter((i) => i.retentionCents > 0);
    return {
      quote: { id: q.id, number: q.number, title: q.title, totalHtCents: q.totalHtCents, reverseCharge: q.reverseCharge, siteId: q.siteId },
      client,
      site: site ?? null,
      lines: lines.map((l) => ({ id: l.id, label: l.label, unit: l.unit, quantity: l.quantity, unitPriceCents: l.unitPriceCents, vatRate: l.vatRate, section: l.section })),
      billed: st.billed,
      deposits: st.depositTotals,
      depositsUsed: st.depositsUsed,
      situations: st.situations.map((i) => ({ id: i.id, number: i.number, n: i.progress!.number, status: i.status, kind: i.kind, issueDate: i.issueDate, totalHtCents: i.totalHtCents, totalTtcCents: i.totalTtcCents, retentionCents: i.retentionCents, percent: i.progress!.marketHtCents ? (i.progress!.doneHtCents / i.progress!.marketHtCents) * 100 : 0 })),
      retention: {
        rate: lastRate,
        heldCents: retention.filter((i) => i.status !== "draft").reduce((s, i) => s + Math.min(i.retentionCents, Math.max(i.totalTtcCents - i.paidCents - i.creditedCents, 0)), 0),
        dueDate: retention.map((i) => i.retentionDueDate).filter(Boolean).sort().at(-1) ?? null,
      },
      blocked: blockedReason(q, st),
    };
  });
}

/** Taux appliqué la dernière fois, retrouvé à partir des montants (proposé pour la situation suivante). */
function retentionRateOf(i: typeof invoices.$inferSelect) {
  if (!i.retentionCents) return 0;
  const works = i.progress!.lines.reduce((s, l) => s + l.amountCents, 0);
  const ttc = i.totalHtCents ? works * (i.totalTtcCents / i.totalHtCents) : 0;
  return ttc ? Math.min(Math.round((i.retentionCents / ttc) * 1000) / 10, MAX_RETENTION) : 0;
}

export const situationInput = z.object({
  quoteId: zId,
  /** Avancement cumulé de chaque ligne, en %. Une ligne absente garde son avancement déjà facturé. */
  percents: z.record(zId, z.number().min(0).max(100)).default({}),
  /** Même avancement cumulé pour toutes les lignes (celles déjà plus avancées ne reculent pas). */
  globalPercent: z.number().min(0).max(100).nullish(),
  retentionRate: z.number().min(0).max(MAX_RETENTION).default(0),
});

/** Prépare la situation suivante, en brouillon : travaux faits à ce jour, moins ce qui est déjà facturé, moins la reprise d'acompte. */
export async function createSituation(ctx: Ctx, input: z.input<typeof situationInput>) {
  requirePerm(ctx, "invoices.write");
  const d = parse(situationInput, input);
  return mutate(ctx, async (tx) => {
    // Devis verrouillé : deux situations préparées en même temps ne peuvent pas facturer deux fois les mêmes travaux.
    const { q, lines } = await loadQuote(tx, ctx, d.quoteId, "invoices.write", true);
    const st = await billedState(tx, q.id);
    const blocked = blockedReason(q, st);
    if (blocked) throw new AppError(blocked, "conflict");
    if (Object.keys(d.percents).some((id) => !lines.some((l) => l.id === id))) throw new AppError("Le devis a changé : rechargez la page", "conflict");
    const percents = Object.fromEntries(lines.map((l) => {
      const market = Math.round(l.quantity * l.unitPriceCents);
      const before = market ? ((st.billed[l.id] ?? 0) / market) * 100 : 0;
      return [l.id, d.percents[l.id] ?? (d.globalPercent != null ? Math.max(d.globalPercent, before) : before)];
    }));
    const c = computeSituation({ lines, billed: st.billed, percents, deposits: st.depositTotals, depositsUsed: st.depositsUsed, retentionRate: d.retentionRate });
    const back = c.rows.find((r) => Math.sign(r.amount) * Math.sign(r.market) < 0);
    if (back) throw new AppError(`« ${back.line.label} » : l'avancement ne peut pas être inférieur à ce qui est déjà facturé. Pour corriger, faites un avoir.`, "invalid");
    const used = c.rows.filter((r) => r.amount !== 0);
    if (!used.length) throw new AppError("Rien de nouveau à facturer : augmentez l'avancement d'au moins une ligne", "invalid");
    if (c.ttc < 0) throw new AppError("Le montant de la situation serait négatif", "invalid");

    const n = Math.max(0, ...st.all.map((i) => i.progress?.number ?? 0)) + 1;
    const pct = (v: number) => `${v.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %`;
    const out = [
      ...used.map((r) => ({ label: `${r.line.section ? `${r.line.section} : ` : ""}${r.line.label} (avancement de ${pct(r.already ? (r.already / r.market) * 100 : 0)} à ${pct(r.percent)})`, unit: "forfait", quantity: 1, unitPriceCents: r.amount, vatRate: r.line.vatRate })),
      ...c.deposits.map((x) => ({ label: `Reprise d'acompte${c.deposits.length > 1 ? ` (TVA ${pct(x.rate)})` : ""}`, unit: "forfait", quantity: -1, unitPriceCents: x.amountCents, vatRate: x.rate })),
    ];
    const t = computeTotals(out);
    const [inv] = await tx
      .insert(invoices)
      .values({
        companyId: ctx.companyId, kind: "progress", clientId: q.clientId, siteId: q.siteId, quoteId: q.id, createdBy: ctx.userId,
        title: `Situation n° ${n} – ${q.title}`.slice(0, 300),
        dueDate: new Date(Date.now() + (ctx.settings.paymentTermsDays ?? 30) * 86400000).toISOString().slice(0, 10),
        reverseCharge: q.reverseCharge,
        totalHtCents: t.totalHtCents, totalVatCents: t.totalVatCents, totalTtcCents: t.totalTtcCents,
        retentionCents: c.retention,
        // Travaux déjà réceptionnés : la retenue de cette situation suit la même date.
        retentionDueDate: c.retention ? (st.situations.map((i) => i.retentionDueDate).filter(Boolean).sort().at(-1) ?? null) : null,
        progress: { number: n, lines: used.map((r) => ({ quoteLineId: r.line.id, percent: r.percent, amountCents: r.amount })), deposits: c.deposits, marketHtCents: c.marketHt, doneHtCents: c.doneHt },
      })
      .returning();
    await tx.insert(invoiceLines).values(out.map((l, i) => ({ ...l, companyId: ctx.companyId, invoiceId: inv.id, position: i })));
    await record(tx, ctx, { type: "invoice.created", entityType: "invoice", entityId: inv.id, payload: { quoteId: q.id, kind: "progress", situation: n, percent: Math.round(c.percent), totalTtcCents: inv.totalTtcCents } });
    return { ...inv, situation: n, percent: Math.round(c.percent * 10) / 10, payableCents: c.payable };
  });
}

/**
 * Réception des travaux : la retenue devient exigible un an après (loi du 16 juillet 1971), sauf opposition motivée du client.
 * Libération anticipée possible, par exemple contre une caution bancaire.
 */
export async function setRetentionDate(ctx: Ctx, quoteId: string, input: { receivedOn?: string | null; releasedOn?: string | null }) {
  requirePerm(ctx, "invoices.write");
  const d = parse(z.object({ receivedOn: zDate.nullish(), releasedOn: zDate.nullish() }), input);
  const due = d.releasedOn ?? (d.receivedOn ? new Date(Date.UTC(Number(d.receivedOn.slice(0, 4)) + 1, Number(d.receivedOn.slice(5, 7)) - 1, Number(d.receivedOn.slice(8, 10)), 12)).toISOString().slice(0, 10) : null);
  if (!due) throw new AppError("Indiquez la date de réception des travaux", "invalid");
  if (d.receivedOn && d.receivedOn > today()) throw new AppError("La réception ne peut pas être dans le futur", "invalid");
  return mutate(ctx, async (tx) => {
    const { q } = await loadQuote(tx, ctx, quoteId, "invoices.write", true);
    const rows = await tx.update(invoices).set({ retentionDueDate: due }).where(and(eq(invoices.quoteId, q.id), sql`${invoices.retentionCents} > 0`, ne(invoices.status, "draft"))).returning({ id: invoices.id });
    if (!rows.length) throw new AppError("Aucune retenue de garantie sur les situations émises de ce devis", "invalid");
    await record(tx, ctx, { type: "invoice.retention_dated", entityType: "quote", entityId: q.id, payload: { dueDate: due, receivedOn: d.receivedOn ?? null, invoices: rows.length } });
    return { dueDate: due, invoices: rows.length };
  });
}
