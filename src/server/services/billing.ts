import "server-only";
import { z } from "zod";
import { and, asc, desc, eq, ilike, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { clients, invoiceLines, invoices, payments, priceHistory, priceItems, quoteLines, quotes, sites, type QuoteLineInput } from "../db/schema";
import { accessibleSiteIds, assertSiteAccess, can, requirePerm, type Ctx } from "../permissions";
import { record } from "../events/record";
import { AppError, notFound } from "../lib/errors";
import { mutate, nextNumber, parse, read, today, zDate, zId, zOptText, zText, parsePartial } from "./_base";
import type { Tx } from "../db";

// ---------- Calculs ----------

export const lineInput = z.object({
  label: zText(500),
  unit: z.string().trim().max(20).default("u"),
  quantity: z.number().min(-100000).max(1_000_000),
  unitPriceCents: z.number().int().min(-100_000_000).max(100_000_000),
  unitCostCents: z.number().int().min(0).max(100_000_000).nullish(),
  vatRate: z.number().min(0).max(100).default(20),
  section: zOptText(200),
  priceItemId: zId.nullish(),
  priceStatus: z.enum(["confirmed", "estimate", "missing"]).default("confirmed"),
});

/** Totaux arrondis ligne à ligne (HT), TVA par taux, comme sur un document comptable. */
export function computeTotals(lines: { quantity: number; unitPriceCents: number; vatRate: number; unitCostCents?: number | null }[]) {
  let ht = 0;
  let cost = 0;
  const vatByRate = new Map<number, number>();
  for (const l of lines) {
    const lineHt = Math.round(l.quantity * l.unitPriceCents);
    ht += lineHt;
    cost += Math.round(l.quantity * (l.unitCostCents ?? 0));
    vatByRate.set(l.vatRate, (vatByRate.get(l.vatRate) ?? 0) + lineHt);
  }
  let vat = 0;
  for (const [rate, base] of vatByRate) vat += Math.round((base * rate) / 100);
  return { totalHtCents: ht, totalVatCents: vat, totalTtcCents: ht + vat, estimatedCostCents: cost, vatBreakdown: [...vatByRate].map(([rate, base]) => ({ rate, baseCents: base })) };
}

// ---------- Base de prix ----------

export const priceItemInput = z.object({
  kind: z.enum(["service", "work", "material", "labor"]).default("service"),
  code: zOptText(50),
  label: zText(300),
  description: zOptText(2000),
  unit: z.string().trim().max(20).default("u"),
  purchasePriceCents: z.number().int().min(0).nullish(),
  salePriceCents: z.number().int().min(0),
  vatRate: z.number().min(0).max(100).default(20),
  estimatedMinutes: z.number().int().min(0).nullish(),
  supplierId: zId.nullish(),
  category: zOptText(120),
  priceStatus: z.enum(["confirmed", "estimate"]).default("confirmed"),
});

export async function searchPrices(ctx: Ctx, q?: string, limit = 50) {
  requirePerm(ctx, "quotes.read");
  return read(ctx, async (tx) => {
    const words = (q ?? "").trim().split(/\s+/).filter((w) => w.length > 2);
    const rows = await tx
      .select()
      .from(priceItems)
      .where(and(eq(priceItems.active, 1), words.length ? or(...words.map((w) => or(ilike(priceItems.label, `%${w}%`), ilike(priceItems.category, `%${w}%`), ilike(priceItems.code, `%${w}%`)))) : undefined))
      .orderBy(asc(priceItems.category), asc(priceItems.label))
      .limit(Math.min(limit, 500));
    return can(ctx, "field.site.budget") ? rows : rows.map((r) => ({ ...r, purchasePriceCents: null }));
  });
}

export async function upsertPriceItem(ctx: Ctx, input: z.input<typeof priceItemInput>, id?: string) {
  requirePerm(ctx, "prices.write");
  const data = parse(priceItemInput, input);
  return mutate(ctx, async (tx) => {
    let item;
    if (id) {
      const [before] = await tx.select().from(priceItems).where(eq(priceItems.id, id));
      if (!before) throw notFound("Prix");
      [item] = await tx.update(priceItems).set(data).where(eq(priceItems.id, id)).returning();
      if (before.salePriceCents !== item.salePriceCents || before.purchasePriceCents !== item.purchasePriceCents) {
        await tx.insert(priceHistory).values({ companyId: ctx.companyId, priceItemId: id, purchasePriceCents: before.purchasePriceCents, salePriceCents: before.salePriceCents, changedBy: ctx.userId });
      }
    } else {
      [item] = await tx.insert(priceItems).values({ ...data, companyId: ctx.companyId }).returning();
    }
    await record(tx, ctx, { type: id ? "price.updated" : "price.created", entityType: "price_item", entityId: item.id, payload: { label: item.label } });
    return item;
  });
}

// ---------- Devis ----------

export const quoteInput = z.object({
  clientId: zId,
  siteId: zId.nullish(),
  parentQuoteId: zId.nullish(),
  title: zText(300),
  issueDate: zDate.nullish(),
  validUntil: zDate.nullish(),
  notes: zOptText(10000),
  lines: z.array(lineInput).max(1000).default([]),
});

async function quoteScope(tx: Tx, ctx: Ctx) {
  const ids = await accessibleSiteIds(tx, ctx, "quotes.read");
  if (ids === null) return undefined;
  const clientCond = ctx.role === "client" ? sql`${quotes.clientId} in (select id from clients where portal_membership_id = ${ctx.membershipId})` : sql`false`;
  return or(ids.length ? inArray(quotes.siteId, ids) : sql`false`, clientCond);
}

export async function listQuotes(ctx: Ctx, opts: { status?: string; clientId?: string; siteId?: string; q?: string } = {}) {
  requirePerm(ctx, "quotes.read");
  return read(ctx, async (tx) => {
    const scope = await quoteScope(tx, ctx);
    return tx
      .select({ quote: quotes, clientName: clients.name, siteName: sites.name })
      .from(quotes)
      .innerJoin(clients, eq(clients.id, quotes.clientId))
      .leftJoin(sites, eq(sites.id, quotes.siteId))
      .where(
        and(
          isNull(quotes.deletedAt),
          scope,
          ctx.role === "client" ? sql`${quotes.status} <> 'draft'` : undefined,
          opts.status ? eq(quotes.status, opts.status) : undefined,
          opts.clientId ? eq(quotes.clientId, opts.clientId) : undefined,
          opts.siteId ? eq(quotes.siteId, opts.siteId) : undefined,
          opts.q ? or(ilike(quotes.title, `%${opts.q}%`), ilike(quotes.number, `%${opts.q}%`), ilike(clients.name, `%${opts.q}%`)) : undefined,
        ),
      )
      .orderBy(desc(quotes.createdAt))
      .limit(500);
  });
}

export async function getQuote(ctx: Ctx, id: string) {
  requirePerm(ctx, "quotes.read");
  return read(ctx, async (tx) => {
    const scope = await quoteScope(tx, ctx);
    const [row] = await tx
      .select({ quote: quotes, client: clients, siteName: sites.name })
      .from(quotes)
      .innerJoin(clients, eq(clients.id, quotes.clientId))
      .leftJoin(sites, eq(sites.id, quotes.siteId))
      .where(and(eq(quotes.id, id), isNull(quotes.deletedAt), scope));
    if (!row) throw notFound("Devis");
    const lines = await tx.select().from(quoteLines).where(eq(quoteLines.quoteId, id)).orderBy(asc(quoteLines.position));
    const showCost = can(ctx, "field.site.budget");
    const linked = await tx.select({ id: invoices.id, number: invoices.number, kind: invoices.kind, status: invoices.status, totalTtcCents: invoices.totalTtcCents }).from(invoices).where(eq(invoices.quoteId, id));
    return {
      ...row,
      quote: showCost ? row.quote : { ...row.quote, estimatedCostCents: 0 },
      lines: showCost ? lines : lines.map((l) => ({ ...l, unitCostCents: null })),
      invoices: linked,
      totals: computeTotals(lines),
    };
  });
}

async function writeQuoteLines(tx: Tx, ctx: Ctx, quoteId: string, lines: QuoteLineInput[]) {
  await tx.delete(quoteLines).where(eq(quoteLines.quoteId, quoteId));
  if (lines.length) {
    await tx.insert(quoteLines).values(
      lines.map((l, i) => ({
        companyId: ctx.companyId,
        quoteId,
        position: i,
        label: l.label,
        unit: l.unit ?? "u",
        quantity: l.quantity,
        unitPriceCents: l.unitPriceCents,
        unitCostCents: l.unitCostCents ?? null,
        vatRate: l.vatRate ?? ctx.settings.defaultVatRate ?? 20,
        section: l.section ?? null,
        priceItemId: l.priceItemId ?? null,
        priceStatus: l.priceStatus ?? "confirmed",
      })),
    );
  }
  const t = computeTotals(lines.map((l) => ({ ...l, vatRate: l.vatRate ?? 20 })));
  await tx.update(quotes).set({ totalHtCents: t.totalHtCents, totalVatCents: t.totalVatCents, totalTtcCents: t.totalTtcCents, estimatedCostCents: t.estimatedCostCents }).where(eq(quotes.id, quoteId));
  return t;
}

export async function createQuote(ctx: Ctx, input: z.input<typeof quoteInput>) {
  requirePerm(ctx, "quotes.write");
  const { lines, ...data } = parse(quoteInput, input);
  return mutate(ctx, async (tx) => {
    const [c] = await tx.select({ id: clients.id }).from(clients).where(eq(clients.id, data.clientId));
    if (!c) throw notFound("Client");
    if (data.siteId) await assertSiteAccess(tx, ctx, "quotes.write", data.siteId);
    const number = await nextNumber(tx, ctx.companyId, "quote", ctx.settings.quotePrefix ?? "DEV");
    const issueDate = data.issueDate ?? today();
    const validUntil = data.validUntil ?? new Date(Date.parse(issueDate) + 30 * 86400000).toISOString().slice(0, 10);
    const [q] = await tx.insert(quotes).values({ ...data, issueDate, validUntil, number, companyId: ctx.companyId, createdBy: ctx.userId }).returning();
    const totals = await writeQuoteLines(tx, ctx, q.id, lines);
    await record(tx, ctx, { type: "quote.created", entityType: "quote", entityId: q.id, payload: { number, clientId: q.clientId, siteId: q.siteId, totalHtCents: totals.totalHtCents } });
    const flagged = lines.filter((l) => l.priceStatus !== "confirmed").length;
    return { ...q, ...totals, linesNeedingReview: flagged };
  });
}

export async function updateQuote(ctx: Ctx, id: string, input: Partial<z.input<typeof quoteInput>>) {
  requirePerm(ctx, "quotes.write");
  const { lines, ...data } = parsePartial(quoteInput, input);
  return mutate(ctx, async (tx) => {
    const [before] = await tx.select().from(quotes).where(eq(quotes.id, id)).for("update");
    if (!before) throw notFound("Devis");
    if (before.status === "accepted") throw new AppError("Un devis accepté n'est plus modifiable : créez un avenant", "conflict");
    const [q] = await tx.update(quotes).set({ ...data, version: before.version + 1 }).where(eq(quotes.id, id)).returning();
    const totals = lines ? await writeQuoteLines(tx, ctx, id, lines) : null;
    await record(tx, ctx, { type: "quote.updated", entityType: "quote", entityId: id, payload: { changes: Object.keys(data), linesChanged: !!lines } });
    return { ...q, ...(totals ?? {}) };
  });
}

/** Une variante est retenue : les autres sont classées, sans déclencher les automatisations « devis refusé ». */
async function closeOtherVariants(tx: Tx, ctx: Ctx, kept: typeof quotes.$inferSelect) {
  const others = await tx.select().from(quotes).where(and(eq(quotes.variantGroupId, kept.variantGroupId!), ne(quotes.id, kept.id), isNull(quotes.deletedAt)));
  const taken = others.find((o) => o.status === "accepted");
  if (taken) throw new AppError(`Une autre variante (${taken.number}) est déjà acceptée`, "conflict");
  for (const o of others.filter((x) => x.status === "draft" || x.status === "sent")) {
    await tx.update(quotes).set({ status: "refused", refusedAt: new Date(), refusalReason: `Variante ${kept.number} retenue`, version: o.version + 1 }).where(eq(quotes.id, o.id));
    await record(tx, ctx, { type: "quote.variant_closed", entityType: "quote", entityId: o.id, payload: { number: o.number, keptQuoteId: kept.id } });
  }
}

/** Copie un devis en variante (autre gamme, autre solution) : mêmes lignes à modifier, comparaison côte à côte. */
export async function createQuoteVariant(ctx: Ctx, quoteId: string, label: string) {
  requirePerm(ctx, "quotes.write");
  const variantLabel = parse(zText(60), label);
  return mutate(ctx, async (tx) => {
    const [src] = await tx.select().from(quotes).where(and(eq(quotes.id, quoteId), isNull(quotes.deletedAt), await quoteScope(tx, ctx))).for("update");
    if (!src) throw notFound("Devis");
    const groupId = src.variantGroupId ?? src.id;
    const group = await tx.select({ status: quotes.status }).from(quotes).where(and(eq(quotes.variantGroupId, groupId), isNull(quotes.deletedAt)));
    if (src.status === "accepted" || group.some((q) => q.status === "accepted")) throw new AppError("Un devis est déjà accepté : créez un avenant plutôt qu'une variante", "conflict");
    if (group.length >= 6) throw new AppError("6 variantes maximum pour une même demande", "limit");
    if (!src.variantGroupId) await tx.update(quotes).set({ variantGroupId: groupId, variantLabel: src.variantLabel ?? "Base" }).where(eq(quotes.id, src.id));
    const lines = await tx.select().from(quoteLines).where(eq(quoteLines.quoteId, src.id)).orderBy(asc(quoteLines.position));
    const number = await nextNumber(tx, ctx.companyId, "quote", ctx.settings.quotePrefix ?? "DEV");
    const issueDate = today();
    const [q] = await tx
      .insert(quotes)
      .values({ companyId: ctx.companyId, number, clientId: src.clientId, siteId: src.siteId, parentQuoteId: src.parentQuoteId, title: src.title, notes: src.notes, variantGroupId: groupId, variantLabel, issueDate, validUntil: new Date(Date.parse(issueDate) + 30 * 86400000).toISOString().slice(0, 10), createdBy: ctx.userId })
      .returning();
    const totals = await writeQuoteLines(tx, ctx, q.id, lines as QuoteLineInput[]);
    await record(tx, ctx, { type: "quote.created", entityType: "quote", entityId: q.id, payload: { number, clientId: q.clientId, siteId: q.siteId, totalHtCents: totals.totalHtCents, variantOf: src.id, variantLabel } });
    return { ...q, ...totals };
  });
}

/** Variantes d'une même demande, avec leurs lignes, pour les comparer. */
export async function compareQuoteVariants(ctx: Ctx, quoteId: string) {
  requirePerm(ctx, "quotes.read");
  return read(ctx, async (tx) => {
    const scope = await quoteScope(tx, ctx);
    const [src] = await tx.select().from(quotes).where(and(eq(quotes.id, quoteId), isNull(quotes.deletedAt), scope));
    if (!src) throw notFound("Devis");
    const list = src.variantGroupId
      ? await tx.select().from(quotes).where(and(eq(quotes.variantGroupId, src.variantGroupId), isNull(quotes.deletedAt), scope, ctx.role === "client" ? ne(quotes.status, "draft") : undefined)).orderBy(asc(quotes.createdAt))
      : [src];
    const lines = await tx.select().from(quoteLines).where(inArray(quoteLines.quoteId, list.map((q) => q.id))).orderBy(asc(quoteLines.position));
    const showCost = can(ctx, "field.site.budget");
    const variants = list.map((q) => ({
      id: q.id,
      number: q.number,
      label: q.variantLabel ?? "Base",
      status: q.status,
      totalHtCents: q.totalHtCents,
      totalTtcCents: q.totalTtcCents,
      marginCents: showCost ? q.totalHtCents - q.estimatedCostCents : null,
      toReview: lines.filter((l) => l.quoteId === q.id && l.priceStatus !== "confirmed").length,
    }));
    // Une ligne par désignation : montant HT dans chaque variante (null = absente). Les doublons d'un même devis s'additionnent.
    const rows = new Map<string, { label: string; amounts: (number | null)[] }>();
    for (const l of lines) {
      const row = rows.get(l.label) ?? { label: l.label, amounts: list.map(() => null) };
      const i = list.findIndex((q) => q.id === l.quoteId);
      row.amounts[i] = (row.amounts[i] ?? 0) + Math.round(l.quantity * l.unitPriceCents);
      rows.set(l.label, row);
    }
    return { title: src.title, variants, rows: [...rows.values()].map((r) => ({ ...r, differs: r.amounts.some((a) => a !== r.amounts[0]) })) };
  });
}

export async function setQuoteStatus(
  ctx: Ctx,
  id: string,
  status: "sent" | "accepted" | "refused" | "expired",
  reason?: string,
  signature?: { name: string; ip?: string | null; userAgent?: string | null; pdfSha256?: string },
) {
  requirePerm(ctx, ctx.role === "client" ? "quotes.read" : "quotes.send");
  return mutate(ctx, async (tx) => {
    // Variantes : tout le groupe est verrouillé dans le même ordre, deux acceptations simultanées ne peuvent pas passer.
    const [g] = await tx.select({ v: quotes.variantGroupId }).from(quotes).where(eq(quotes.id, id));
    if (g?.v) await tx.select({ id: quotes.id }).from(quotes).where(eq(quotes.variantGroupId, g.v)).orderBy(asc(quotes.id)).for("update");
    const [before] = await tx.select().from(quotes).where(eq(quotes.id, id)).for("update");
    if (!before) throw notFound("Devis");
    if (ctx.role === "client") {
      const scope = await quoteScope(tx, ctx);
      const ok = await tx.select({ id: quotes.id }).from(quotes).where(and(eq(quotes.id, id), scope));
      if (!ok.length || !["accepted", "refused"].includes(status) || before.status !== "sent") throw new AppError("Action impossible sur ce devis", "forbidden");
      if (status === "accepted" && !signature?.name.trim()) throw new AppError("Indiquez votre nom pour accepter le devis", "invalid");
    }
    const allowed: Record<string, string[]> = { draft: ["sent", "accepted"], sent: ["accepted", "refused", "expired"], refused: ["sent"], expired: ["sent"], accepted: [] };
    if (!allowed[before.status]?.includes(status)) throw new AppError(`Passage de « ${before.status} » à « ${status} » impossible`, "conflict");
    if (status === "accepted" && before.variantGroupId) await closeOtherVariants(tx, ctx, before);
    const now = new Date();
    const [q] = await tx
      .update(quotes)
      .set({
        status,
        sentAt: status === "sent" ? now : before.sentAt,
        acceptedAt: status === "accepted" ? now : null,
        refusedAt: status === "refused" ? now : null,
        refusalReason: status === "refused" ? (reason ?? null) : null,
        signedByName: status === "accepted" && signature ? signature.name.trim().slice(0, 200) : null,
        signatureMeta: status === "accepted" && signature ? { ip: signature.ip ?? null, userAgent: signature.userAgent?.slice(0, 300) ?? null, membershipId: ctx.membershipId, pdfSha256: signature.pdfSha256 } : null,
        version: before.version + 1,
      })
      .where(eq(quotes.id, id))
      .returning();
    await record(tx, ctx, { type: `quote.${status}`, entityType: "quote", entityId: id, payload: { number: q.number, clientId: q.clientId, siteId: q.siteId, totalHtCents: q.totalHtCents, reason, signedByName: q.signedByName, byClient: ctx.role === "client", pdfSha256: signature?.pdfSha256 } });
    return q;
  });
}

// ---------- Factures ----------

export const invoiceInput = z.object({
  kind: z.enum(["invoice", "deposit", "final"]).default("invoice"),
  clientId: zId,
  siteId: zId.nullish(),
  quoteId: zId.nullish(),
  title: zText(300),
  dueDate: zDate.nullish(),
  notes: zOptText(10000),
  lines: z.array(lineInput).min(1).max(1000),
});

async function invoiceScope(tx: Tx, ctx: Ctx) {
  const ids = await accessibleSiteIds(tx, ctx, "invoices.read");
  if (ids === null) return undefined;
  const clientCond = ctx.role === "client" ? sql`${invoices.clientId} in (select id from clients where portal_membership_id = ${ctx.membershipId})` : sql`false`;
  return or(ids.length ? inArray(invoices.siteId, ids) : sql`false`, clientCond);
}

export async function listInvoices(ctx: Ctx, opts: { status?: string; clientId?: string; siteId?: string; overdue?: boolean } = {}) {
  requirePerm(ctx, "invoices.read");
  return read(ctx, async (tx) => {
    const scope = await invoiceScope(tx, ctx);
    return tx
      .select({ invoice: invoices, clientName: clients.name, siteName: sites.name })
      .from(invoices)
      .innerJoin(clients, eq(clients.id, invoices.clientId))
      .leftJoin(sites, eq(sites.id, invoices.siteId))
      .where(
        and(
          scope,
          ctx.role === "client" ? sql`${invoices.status} <> 'draft'` : undefined,
          opts.status ? eq(invoices.status, opts.status) : undefined,
          opts.clientId ? eq(invoices.clientId, opts.clientId) : undefined,
          opts.siteId ? eq(invoices.siteId, opts.siteId) : undefined,
          opts.overdue ? sql`${invoices.status} in ('issued','partially_paid') and ${invoices.dueDate} < current_date` : undefined,
        ),
      )
      .orderBy(desc(invoices.createdAt))
      .limit(500);
  });
}

export async function getInvoice(ctx: Ctx, id: string) {
  requirePerm(ctx, "invoices.read");
  return read(ctx, async (tx) => {
    const scope = await invoiceScope(tx, ctx);
    const [row] = await tx
      .select({ invoice: invoices, client: clients, siteName: sites.name })
      .from(invoices)
      .innerJoin(clients, eq(clients.id, invoices.clientId))
      .leftJoin(sites, eq(sites.id, invoices.siteId))
      .where(and(eq(invoices.id, id), scope));
    if (!row) throw notFound("Facture");
    const [lines, pays] = await Promise.all([
      tx.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, id)).orderBy(asc(invoiceLines.position)),
      tx.select().from(payments).where(eq(payments.invoiceId, id)).orderBy(asc(payments.paidOn)),
    ]);
    const quote = row.invoice.quoteId ? (await tx.select({ id: quotes.id, number: quotes.number, title: quotes.title }).from(quotes).where(eq(quotes.id, row.invoice.quoteId)))[0] : null;
    return { ...row, lines, payments: pays, quote, totals: computeTotals(lines) };
  });
}

export async function createInvoice(ctx: Ctx, input: z.input<typeof invoiceInput>) {
  requirePerm(ctx, "invoices.write");
  const { lines, ...data } = parse(invoiceInput, input);
  return mutate(ctx, async (tx) => {
    const [c] = await tx.select({ id: clients.id }).from(clients).where(eq(clients.id, data.clientId));
    if (!c) throw notFound("Client");
    if (data.siteId) await assertSiteAccess(tx, ctx, "invoices.write", data.siteId);
    const t = computeTotals(lines);
    const [inv] = await tx
      .insert(invoices)
      .values({ ...data, companyId: ctx.companyId, createdBy: ctx.userId, totalHtCents: t.totalHtCents, totalVatCents: t.totalVatCents, totalTtcCents: t.totalTtcCents })
      .returning();
    await tx.insert(invoiceLines).values(lines.map((l, i) => ({ companyId: ctx.companyId, invoiceId: inv.id, position: i, label: l.label, unit: l.unit, quantity: l.quantity, unitPriceCents: l.unitPriceCents, vatRate: l.vatRate })));
    await record(tx, ctx, { type: "invoice.created", entityType: "invoice", entityId: inv.id, payload: { clientId: inv.clientId, siteId: inv.siteId, totalTtcCents: inv.totalTtcCents, kind: inv.kind } });
    return inv;
  });
}

/** Transforme un devis en facture : totale, ou acompte en pourcentage. Déduit les acomptes déjà facturés sur la facture finale. */
export async function invoiceFromQuote(ctx: Ctx, quoteId: string, opts: { kind: "deposit" | "final" | "invoice"; percent?: number }) {
  requirePerm(ctx, "invoices.write");
  return mutate(ctx, async (tx) => {
    const [q] = await tx.select().from(quotes).where(eq(quotes.id, quoteId));
    if (!q) throw notFound("Devis");
    if (q.status !== "accepted") throw new AppError("Seul un devis accepté peut être facturé", "conflict");
    const qLines = await tx.select().from(quoteLines).where(eq(quoteLines.quoteId, quoteId)).orderBy(asc(quoteLines.position));
    let lines: z.infer<typeof lineInput>[];
    let title: string;
    if (opts.kind === "deposit") {
      const pct = opts.percent ?? 30;
      if (!(pct > 0 && pct <= 100)) throw new AppError("Pourcentage d'acompte invalide");
      // Un acompte par taux de TVA pour une ventilation exacte.
      const byRate = new Map<number, number>();
      qLines.forEach((l) => byRate.set(l.vatRate, (byRate.get(l.vatRate) ?? 0) + Math.round(l.quantity * l.unitPriceCents)));
      lines = [...byRate].map(([rate, base]) => ({ label: `Acompte ${pct} % sur devis ${q.number}${byRate.size > 1 ? ` (TVA ${rate} %)` : ""}`, unit: "forfait", quantity: 1, unitPriceCents: Math.round((base * pct) / 100), vatRate: rate, priceStatus: "confirmed" as const, section: null, priceItemId: null, unitCostCents: null }));
      title = `Acompte ${pct} % – ${q.title}`;
    } else {
      lines = qLines.map((l) => ({ label: l.label, unit: l.unit, quantity: l.quantity, unitPriceCents: l.unitPriceCents, vatRate: l.vatRate, priceStatus: "confirmed" as const, section: l.section, priceItemId: l.priceItemId, unitCostCents: null }));
      if (opts.kind === "final") {
        const deposits = await tx.select().from(invoices).where(and(eq(invoices.quoteId, quoteId), eq(invoices.kind, "deposit"), sql`${invoices.status} <> 'cancelled'`, sql`${invoices.status} <> 'draft'`));
        for (const d of deposits) {
          const dLines = await tx.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, d.id));
          dLines.forEach((dl) => lines.push({ label: `Déduction acompte ${d.number}`, unit: "forfait", quantity: -1, unitPriceCents: dl.unitPriceCents, vatRate: dl.vatRate, priceStatus: "confirmed", section: null, priceItemId: null, unitCostCents: null }));
        }
      }
      title = `${opts.kind === "final" ? "Facture finale" : "Facture"} – ${q.title}`;
    }
    const t = computeTotals(lines);
    const due = new Date(Date.now() + (ctx.settings.paymentTermsDays ?? 30) * 86400000).toISOString().slice(0, 10);
    const [inv] = await tx
      .insert(invoices)
      .values({ companyId: ctx.companyId, kind: opts.kind, clientId: q.clientId, siteId: q.siteId, quoteId, title, dueDate: due, createdBy: ctx.userId, totalHtCents: t.totalHtCents, totalVatCents: t.totalVatCents, totalTtcCents: t.totalTtcCents })
      .returning();
    await tx.insert(invoiceLines).values(lines.map((l, i) => ({ companyId: ctx.companyId, invoiceId: inv.id, position: i, label: l.label, unit: l.unit, quantity: l.quantity, unitPriceCents: l.unitPriceCents, vatRate: l.vatRate })));
    await record(tx, ctx, { type: "invoice.created", entityType: "invoice", entityId: inv.id, payload: { quoteId, kind: opts.kind, totalTtcCents: inv.totalTtcCents } });
    return inv;
  });
}

/** Émission : numéro séquentiel attribué côté serveur ; la facture devient immuable (trigger SQL). */
export async function issueInvoice(ctx: Ctx, id: string) {
  requirePerm(ctx, "invoices.issue");
  return mutate(ctx, async (tx) => {
    const [before] = await tx.select().from(invoices).where(eq(invoices.id, id)).for("update");
    if (!before) throw notFound("Facture");
    if (before.status !== "draft") throw new AppError("Facture déjà émise", "conflict");
    const prefix = before.kind === "credit_note" ? "AV" : (ctx.settings.invoicePrefix ?? "FA");
    const number = await nextNumber(tx, ctx.companyId, before.kind === "credit_note" ? "credit_note" : "invoice", prefix);
    const issueDate = today();
    const dueDate = before.dueDate ?? new Date(Date.now() + (ctx.settings.paymentTermsDays ?? 30) * 86400000).toISOString().slice(0, 10);
    const [inv] = await tx.update(invoices).set({ number, status: "issued", issueDate, dueDate, issuedAt: new Date() }).where(eq(invoices.id, id)).returning();
    await record(tx, ctx, { type: "invoice.issued", entityType: "invoice", entityId: id, payload: { number, clientId: inv.clientId, siteId: inv.siteId, totalTtcCents: inv.totalTtcCents, dueDate } });
    return inv;
  });
}

export async function deleteDraftInvoice(ctx: Ctx, id: string) {
  requirePerm(ctx, "invoices.write");
  return mutate(ctx, async (tx) => {
    const [inv] = await tx.select().from(invoices).where(eq(invoices.id, id));
    if (!inv) throw notFound("Facture");
    if (inv.status !== "draft") throw new AppError("Une facture émise ne peut pas être supprimée : émettez un avoir", "conflict");
    await tx.delete(invoices).where(eq(invoices.id, id));
    await record(tx, ctx, { type: "invoice.draft_deleted", entityType: "invoice", entityId: id });
    return { ok: true };
  });
}

/** Avoir total ou partiel sur une facture émise. */
export async function createCreditNote(ctx: Ctx, invoiceId: string, opts: { amountHtCents?: number; reason: string }) {
  requirePerm(ctx, "invoices.issue");
  return mutate(ctx, async (tx) => {
    const [orig] = await tx.select().from(invoices).where(eq(invoices.id, invoiceId));
    if (!orig) throw notFound("Facture");
    if (orig.status === "draft") throw new AppError("Supprimez simplement le brouillon au lieu de créer un avoir");
    const origLines = await tx.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, invoiceId));
    const lines =
      opts.amountHtCents == null
        ? origLines.map((l) => ({ label: l.label, unit: l.unit, quantity: -l.quantity, unitPriceCents: l.unitPriceCents, vatRate: l.vatRate }))
        : [{ label: `Avoir sur facture ${orig.number} : ${opts.reason}`, unit: "forfait", quantity: -1, unitPriceCents: Math.abs(opts.amountHtCents), vatRate: origLines[0]?.vatRate ?? 20 }];
    const t = computeTotals(lines);
    if (-t.totalHtCents > orig.totalHtCents) throw new AppError("L'avoir dépasse le montant de la facture");
    const [cn] = await tx
      .insert(invoices)
      .values({ companyId: ctx.companyId, kind: "credit_note", clientId: orig.clientId, siteId: orig.siteId, quoteId: orig.quoteId, creditedInvoiceId: orig.id, title: `Avoir – ${opts.reason}`.slice(0, 300), notes: opts.reason, createdBy: ctx.userId, totalHtCents: t.totalHtCents, totalVatCents: t.totalVatCents, totalTtcCents: t.totalTtcCents })
      .returning();
    await tx.insert(invoiceLines).values(lines.map((l, i) => ({ ...l, companyId: ctx.companyId, invoiceId: cn.id, position: i })));
    await record(tx, ctx, { type: "invoice.credit_note_created", entityType: "invoice", entityId: cn.id, payload: { creditedInvoiceId: orig.id, totalTtcCents: cn.totalTtcCents } });
    return cn;
  });
}

export const paymentInput = z.object({
  amountCents: z.number().int().min(1).max(1_000_000_000),
  paidOn: zDate.optional(),
  method: zOptText(40),
  reference: zOptText(120),
});

export async function recordPayment(ctx: Ctx, invoiceId: string, input: z.input<typeof paymentInput>) {
  requirePerm(ctx, "payments.write");
  const data = parse(paymentInput, input);
  return mutate(ctx, (tx) => recordPaymentTx(tx, ctx, invoiceId, data));
}

/** Enregistrement d'un paiement dans une transaction existante (rapprochement bancaire). */
export async function recordPaymentTx(tx: Tx, ctx: Ctx, invoiceId: string, data: z.infer<typeof paymentInput>) {
  const [inv] = await tx.select().from(invoices).where(eq(invoices.id, invoiceId)).for("update");
  if (!inv) throw notFound("Facture");
  if (!["issued", "partially_paid"].includes(inv.status)) throw new AppError("Cette facture n'attend pas de paiement", "conflict");
  const remaining = inv.totalTtcCents - inv.paidCents;
  if (data.amountCents > remaining) throw new AppError(`Le paiement dépasse le reste dû (${(remaining / 100).toFixed(2)} €)`);
  const [p] = await tx.insert(payments).values({ ...data, paidOn: data.paidOn ?? today(), companyId: ctx.companyId, invoiceId, createdBy: ctx.userId }).returning();
  const paid = inv.paidCents + data.amountCents;
  const status = paid >= inv.totalTtcCents ? "paid" : "partially_paid";
  await tx.update(invoices).set({ paidCents: paid, status }).where(eq(invoices.id, invoiceId));
  await record(tx, ctx, { type: status === "paid" ? "invoice.paid" : "payment.received", entityType: "invoice", entityId: invoiceId, payload: { amountCents: data.amountCents, number: inv.number, clientId: inv.clientId, siteId: inv.siteId } });
  return { payment: p, status, remainingCents: inv.totalTtcCents - paid };
}

export async function markReminderSent(ctx: Ctx, invoiceId: string) {
  return mutate(ctx, async (tx) => {
    const [inv] = await tx.update(invoices).set({ remindersSent: sql`${invoices.remindersSent} + 1`, lastReminderAt: new Date() }).where(eq(invoices.id, invoiceId)).returning();
    if (!inv) throw notFound("Facture");
    await record(tx, ctx, { type: "invoice.reminder_sent", entityType: "invoice", entityId: invoiceId, payload: { count: inv.remindersSent } });
    return inv;
  });
}

