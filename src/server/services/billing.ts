import "server-only";
import { dateFr, quoteExpired, roundCents } from "@/lib/format";
import { z } from "zod";
import { and, asc, desc, eq, ilike, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { clients, companies, domainEvents, invoiceDue, invoiceDueNow, invoiceDueSince, invoiceLines, invoiceOpen, invoiceOverdue, invoices, payments, priceHistory, priceItems, quoteLines, quotes, sites, suppliers, type QuoteLineInput } from "../db/schema";
import { accessibleSiteIds, assertSiteAccess, can, requirePerm, type Ctx } from "../permissions";
import type { Permission } from "../permissions/catalog";
import { record } from "../events/record";
import { AppError, forbidden, notFound } from "../lib/errors";
import { LINE_KIND_KEYS } from "@/lib/quote-lines";
import { maxDueDate, missingMentions } from "@/lib/legal-mentions";
import { clientInput, insertClient, type ClientInput } from "./clients";
import { followQuote } from "./crm";
import { assertRefs, mutate, nextNumber, parse, read, today, zDate, zId, zOptText, zText, parsePartial, pageWindow } from "./_base";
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
  kind: z.enum(LINE_KIND_KEYS).nullish(),
  priceItemId: zId.nullish(),
  priceStatus: z.enum(["confirmed", "estimate", "missing"]).default("confirmed"),
});

/** Totaux arrondis ligne à ligne (HT), TVA par taux, comme sur un document comptable. */
export function computeTotals(lines: { quantity: number; unitPriceCents: number; vatRate: number; unitCostCents?: number | null }[]) {
  let ht = 0;
  let cost = 0;
  const vatByRate = new Map<number, number>();
  for (const l of lines) {
    const lineHt = roundCents(l.quantity * l.unitPriceCents);
    ht += lineHt;
    cost += roundCents(l.quantity * (l.unitCostCents ?? 0));
    vatByRate.set(l.vatRate, (vatByRate.get(l.vatRate) ?? 0) + lineHt);
  }
  let vat = 0;
  for (const [rate, base] of vatByRate) vat += roundCents((base * rate) / 100);
  return { totalHtCents: ht, totalVatCents: vat, totalTtcCents: ht + vat, estimatedCostCents: cost, vatBreakdown: [...vatByRate].map(([rate, base]) => ({ rate, baseCents: base })) };
}

/** Franchise en base : aucune TVA, quel que soit le taux saisi. Sinon l'application afficherait un TTC différent du PDF. */
/** Autoliquidation (sous-traitance) : la TVA est due par le donneur d'ordre. */
export const lineVat = (ctx: Ctx, rate: number | null | undefined, reverseCharge = false) => (ctx.settings.legal?.vatExempt || reverseCharge ? 0 : (rate ?? ctx.settings.defaultVatRate ?? 20));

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
    await assertRefs(tx, suppliers, [data.supplierId], "Fournisseur");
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

/** Mentions légales du document. Une clé absente garde sa valeur, une clé vide l'efface. */
export const docLegalInput = z.object({
  vatCase: z.enum(["housing", "other"]).optional(),
  vatReason: zOptText(200),
  energy: z.boolean().optional(),
  subcontractors: zOptText(500),
  schedule: zOptText(200),
  wasteQuantity: zOptText(120),
  wasteCost: zOptText(120),
  category: z.enum(["services", "goods", "mixed"]).optional(),
  serviceDate: zDate.nullish(),
});

/** Adresse des travaux : celle du chantier, sinon celle du client. */
const sitePlace = { address: sites.address, postalCode: sites.postalCode, city: sites.city };
const placeOf = (s: { address: string | null; postalCode: string | null; city: string | null } | null, c: { address: string | null; postalCode: string | null; city: string | null }) => {
  const a = s?.address || s?.city ? s : c;
  return [a.address, [a.postalCode, a.city].filter(Boolean).join(" ")].filter(Boolean).join(", ") || null;
};

export const quoteInput = z.object({
  clientId: zId,
  siteId: zId.nullish(),
  parentQuoteId: zId.nullish(),
  title: zText(300),
  issueDate: zDate.nullish(),
  validUntil: zDate.nullish(),
  notes: zOptText(10000),
  reverseCharge: z.boolean().default(false),
  legal: docLegalInput.nullish(),
  depositPercent: z.number().int().min(0).max(100, "100 % au plus").transform((n) => n || null).nullish(),
  signingPlace: z.enum(["home", "remote", "urgent"]).nullish(),
  lines: z.array(lineInput).max(1000).default([]),
});

async function quoteScope(tx: Tx, ctx: Ctx, perm: Permission = "quotes.read") {
  const ids = await accessibleSiteIds(tx, ctx, perm);
  if (ids === null) return undefined;
  // Un client ne voit jamais un brouillon, même avec son adresse exacte.
  if (ctx.role === "client") return and(ne(quotes.status, "draft"), or(ids.length ? inArray(quotes.siteId, ids) : sql`false`, sql`${quotes.clientId} in (select id from clients where portal_membership_id = ${ctx.membershipId})`));
  return ids.length ? inArray(quotes.siteId, ids) : sql`false`;
}

export async function listQuotes(ctx: Ctx, opts: { status?: string; clientId?: string; siteId?: string; q?: string; page?: number } = {}) {
  requirePerm(ctx, "quotes.read");
  const w = pageWindow(opts.page, 500);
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
      .orderBy(desc(quotes.createdAt), asc(quotes.id))
      .limit(w.limit)
      .offset(w.offset);
  });
}

/** Montants HT par statut. Les variantes d'une même demande comptent une fois, pour la plus élevée. */
export async function quoteTotals(ctx: Ctx) {
  requirePerm(ctx, "quotes.read");
  return read(ctx, async (tx) => {
    const g = tx
      .select({ status: quotes.status, ht: sql<number>`max(${quotes.totalHtCents})`.as("ht") })
      .from(quotes)
      .where(and(isNull(quotes.deletedAt), await quoteScope(tx, ctx), ctx.role === "client" ? ne(quotes.status, "draft") : undefined))
      .groupBy(quotes.status, sql`coalesce(${quotes.variantGroupId}, ${quotes.id})`)
      .as("g");
    return tx.select({ status: g.status, count: sql<number>`count(*)::int`, htCents: sql<number>`coalesce(sum(${g.ht}), 0)::float8` }).from(g).groupBy(g.status);
  });
}

export async function getQuote(ctx: Ctx, id: string) {
  requirePerm(ctx, "quotes.read");
  return read(ctx, async (tx) => {
    const scope = await quoteScope(tx, ctx);
    const [row] = await tx
      .select({ quote: quotes, client: clients, siteName: sites.name, site: sitePlace })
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
      place: placeOf(row.site, row.client),
      quote: showCost ? row.quote : { ...row.quote, estimatedCostCents: 0 },
      lines: showCost ? lines : lines.map((l) => ({ ...l, unitCostCents: null })),
      invoices: linked,
      totals: computeTotals(lines),
    };
  });
}

/** L'autoliquidation ne vaut qu'entre professionnels assujettis : jamais pour un particulier, ni en franchise de TVA. */
export async function assertReverseCharge(tx: Tx, ctx: Ctx, clientId: string) {
  if (ctx.settings.legal?.vatExempt) throw new AppError("Vous êtes en franchise de TVA : l'autoliquidation ne s'applique pas", "invalid");
  const [c] = await tx.select({ kind: clients.kind }).from(clients).where(eq(clients.id, clientId));
  if (c?.kind !== "company") throw new AppError("L'autoliquidation concerne la sous-traitance pour une entreprise : ce client est enregistré comme particulier", "invalid");
}

async function writeQuoteLines(tx: Tx, ctx: Ctx, quoteId: string, input: QuoteLineInput[], reverseCharge: boolean, known: QuoteLineInput[] = []) {
  let lines = input.map((l) => ({ ...l, vatRate: lineVat(ctx, l.vatRate, reverseCharge) }));
  // Une personne qui ne voit pas les coûts ne doit pas les effacer en enregistrant : on reprend ceux du devis, puis de la base de prix.
  if (!can(ctx, "field.site.budget")) {
    const before: QuoteLineInput[] = [...(await tx.select().from(quoteLines).where(eq(quoteLines.quoteId, quoteId))) as QuoteLineInput[], ...known];
    const ids = lines.flatMap((l) => l.priceItemId ?? []);
    const base = ids.length ? await tx.select({ id: priceItems.id, cost: priceItems.purchasePriceCents }).from(priceItems).where(inArray(priceItems.id, ids)) : [];
    lines = lines.map((l) => ({ ...l, unitCostCents: before.find((b) => b.label === l.label && b.unitCostCents != null)?.unitCostCents ?? base.find((b) => b.id === l.priceItemId)?.cost ?? null }));
  }
  // Un prix retiré ou inconnu de l'entreprise n'est pas gardé en référence : la ligne reste, sans lien.
  const refs = [...new Set(lines.flatMap((l) => l.priceItemId ?? []))];
  const ownPrices = new Set(refs.length ? (await tx.select({ id: priceItems.id }).from(priceItems).where(inArray(priceItems.id, refs))).map((p) => p.id) : []);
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
        vatRate: l.vatRate,
        section: l.section ?? null,
        kind: l.kind ?? null,
        priceItemId: l.priceItemId && ownPrices.has(l.priceItemId) ? l.priceItemId : null,
        priceStatus: l.priceStatus ?? "confirmed",
      })),
    );
  }
  const t = computeTotals(lines);
  await tx.update(quotes).set({ totalHtCents: t.totalHtCents, totalVatCents: t.totalVatCents, totalTtcCents: t.totalTtcCents, estimatedCostCents: t.estimatedCostCents }).where(eq(quotes.id, quoteId));
  return t;
}

/** `known` : lignes d'un modèle, pour garder leurs coûts quand la personne ne les voit pas. */
export async function createQuote(ctx: Ctx, input: z.input<typeof quoteInput>, known?: QuoteLineInput[]) {
  requirePerm(ctx, "quotes.write");
  const { lines, ...data } = parse(quoteInput, input);
  return mutate(ctx, (tx) => createQuoteTx(tx, ctx, data, lines, known));
}

/** Devis pour un client pas encore enregistré : la fiche et le devis sont créés ensemble, ou pas du tout. */
export async function createQuoteForNewClient(ctx: Ctx, client: ClientInput, input: Omit<z.input<typeof quoteInput>, "clientId">, known?: QuoteLineInput[]) {
  requirePerm(ctx, "quotes.write");
  requirePerm(ctx, "clients.write");
  const c = parse(clientInput, client);
  const { lines, ...data } = parse(quoteInput.omit({ clientId: true }), input);
  return mutate(ctx, async (tx) => createQuoteTx(tx, ctx, { ...data, clientId: (await insertClient(tx, ctx, c)).id }, lines, known));
}

async function createQuoteTx(tx: Tx, ctx: Ctx, data: Omit<z.infer<typeof quoteInput>, "lines">, lines: z.infer<typeof lineInput>[], known?: QuoteLineInput[]) {
  const [c] = await tx.select({ id: clients.id }).from(clients).where(eq(clients.id, data.clientId));
  if (!c) throw notFound("Client");
  if (data.siteId) await assertSiteAccess(tx, ctx, "quotes.write", data.siteId);
  await assertRefs(tx, quotes, [data.parentQuoteId], "Devis d'origine");
  if (data.reverseCharge) await assertReverseCharge(tx, ctx, data.clientId);
  const number = await nextNumber(tx, ctx.companyId, "quote", ctx.settings.quotePrefix ?? "DEV");
  const issueDate = data.issueDate ?? today();
  const validUntil = data.validUntil ?? new Date(Date.parse(issueDate) + 30 * 86400000).toISOString().slice(0, 10);
  const [q] = await tx.insert(quotes).values({ ...data, depositPercent: data.depositPercent === undefined ? ctx.settings.depositPercent || null : data.depositPercent, issueDate, validUntil, number, companyId: ctx.companyId, createdBy: ctx.userId }).returning();
  const totals = await writeQuoteLines(tx, ctx, q.id, lines, q.reverseCharge, known);
  await record(tx, ctx, { type: "quote.created", entityType: "quote", entityId: q.id, payload: { number, clientId: q.clientId, siteId: q.siteId, totalHtCents: totals.totalHtCents } });
  const flagged = lines.filter((l) => l.priceStatus !== "confirmed").length;
  return { ...q, ...totals, linesNeedingReview: flagged };
}

export async function updateQuote(ctx: Ctx, id: string, input: Partial<z.input<typeof quoteInput>>) {
  requirePerm(ctx, "quotes.write");
  const { lines, ...data } = parsePartial(quoteInput, input);
  return mutate(ctx, async (tx) => {
    const [before] = await tx.select().from(quotes).where(and(eq(quotes.id, id), isNull(quotes.deletedAt), await quoteScope(tx, ctx, "quotes.write"))).for("update");
    if (!before) throw notFound("Devis");
    if (before.status === "accepted") throw new AppError("Un devis accepté n'est plus modifiable : créez un avenant", "conflict");
    if (data.siteId && data.siteId !== before.siteId) await assertSiteAccess(tx, ctx, "quotes.write", data.siteId);
    if (data.clientId && data.clientId !== before.clientId) {
      const [c] = await tx.select({ id: clients.id }).from(clients).where(eq(clients.id, data.clientId));
      if (!c) throw notFound("Client");
    }
    if (data.parentQuoteId !== before.parentQuoteId) await assertRefs(tx, quotes, [data.parentQuoteId], "Devis d'origine");
    const [q] = await tx.update(quotes).set({ ...data, ...(data.legal ? { legal: { ...before.legal, ...parsePartial(docLegalInput, input.legal) } } : {}), version: before.version + 1 }).where(eq(quotes.id, id)).returning();
    if (q.reverseCharge) await assertReverseCharge(tx, ctx, q.clientId);
    // Case cochée ou décochée sans renvoyer les lignes : la TVA de chaque ligne suit.
    let rows: QuoteLineInput[] | null = lines ?? null;
    if (q.reverseCharge !== before.reverseCharge) {
      rows ??= (await tx.select().from(quoteLines).where(eq(quoteLines.quoteId, id)).orderBy(asc(quoteLines.position))) as QuoteLineInput[];
      // Les taux d'origine ne sont plus connus (0 % pendant l'autoliquidation) : on repart du taux habituel.
      if (!q.reverseCharge) rows = rows.map((l) => ({ ...l, vatRate: l.vatRate || (ctx.settings.defaultVatRate ?? 20) }));
    }
    const totals = rows ? await writeQuoteLines(tx, ctx, id, rows, q.reverseCharge) : null;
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
      .values({ companyId: ctx.companyId, number, clientId: src.clientId, siteId: src.siteId, parentQuoteId: src.parentQuoteId, title: src.title, notes: src.notes, legal: src.legal, depositPercent: src.depositPercent, signingPlace: src.signingPlace, reverseCharge: src.reverseCharge, variantGroupId: groupId, variantLabel, issueDate, validUntil: new Date(Date.parse(issueDate) + 30 * 86400000).toISOString().slice(0, 10), createdBy: ctx.userId })
      .returning();
    const totals = await writeQuoteLines(tx, ctx, q.id, lines as QuoteLineInput[], q.reverseCharge, lines as QuoteLineInput[]);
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
      validUntil: q.validUntil,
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
      row.amounts[i] = (row.amounts[i] ?? 0) + roundCents(l.quantity * l.unitPriceCents);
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
  /** Signature en ligne du client. `inTx` enregistre la preuve dans la même transaction que l'acceptation. */
  signature?: { name: string; ip?: string | null; userAgent?: string | null; pdfSha256: string; signatureId: string; inTx: (tx: Tx, version: number) => Promise<void> },
) {
  const online = ctx.role === "client" || ctx.agent === "signature"; // le client, sur son espace ou par son lien
  requirePerm(ctx, ctx.role === "client" ? "quotes.read" : "quotes.send");
  return mutate(ctx, async (tx) => {
    // Variantes : tout le groupe est verrouillé dans le même ordre, deux acceptations simultanées ne peuvent pas passer.
    const [g] = await tx.select({ v: quotes.variantGroupId }).from(quotes).where(eq(quotes.id, id));
    if (g?.v) await tx.select({ id: quotes.id }).from(quotes).where(eq(quotes.variantGroupId, g.v)).orderBy(asc(quotes.id)).for("update");
    const [before] = await tx.select().from(quotes).where(and(eq(quotes.id, id), isNull(quotes.deletedAt), ctx.role === "client" ? undefined : await quoteScope(tx, ctx, "quotes.send"))).for("update");
    if (!before) throw notFound("Devis");
    if (ctx.role === "client") {
      const scope = await quoteScope(tx, ctx);
      const ok = await tx.select({ id: quotes.id }).from(quotes).where(and(eq(quotes.id, id), scope));
      if (!ok.length || !["accepted", "refused"].includes(status) || before.status !== "sent") throw new AppError("Action impossible sur ce devis", "forbidden");
      if (status === "accepted" && !signature) throw new AppError("Signez le devis pour l'accepter", "invalid");
    }
    if (signature && before.status !== "sent") throw new AppError("Ce devis n'attend plus de signature", "conflict");
    const late = quoteExpired(before);
    if (late && online && status === "accepted") throw new AppError(`Ce devis n'est plus valable depuis le ${dateFr(before.validUntil)} : demandez sa mise à jour`, "conflict");
    if (late && status === "sent") throw new AppError("La date de validité est dépassée : prolongez le devis avant de l'envoyer", "conflict");
    const allowed: Record<string, string[]> = { draft: ["sent", "accepted"], sent: ["accepted", "refused", "expired"], refused: ["sent"], expired: ["sent"], accepted: [] };
    if (!allowed[before.status]?.includes(status)) throw new AppError(`Passage de « ${before.status} » à « ${status} » impossible`, "conflict");
    if (status === "sent" || status === "accepted") {
      const [line] = await tx.select({ id: quoteLines.id }).from(quoteLines).where(eq(quoteLines.quoteId, id)).limit(1);
      if (!line) throw new AppError("Ce devis est vide : ajoutez au moins une ligne", "invalid");
    }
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
        signatureMeta: status === "accepted" && signature ? { ip: signature.ip ?? null, userAgent: signature.userAgent?.slice(0, 300) ?? null, membershipId: ctx.membershipId, pdfSha256: signature.pdfSha256, signatureId: signature.signatureId } : null,
        version: before.version + 1,
      })
      .where(eq(quotes.id, id))
      .returning();
    await signature?.inTx(tx, before.version);
    await followQuote(tx, ctx, q);
    await record(tx, ctx, { type: `quote.${status}`, entityType: "quote", entityId: id, payload: { number: q.number, clientId: q.clientId, siteId: q.siteId, totalHtCents: q.totalHtCents, reason, signedByName: q.signedByName, byClient: online, ...(late && status === "accepted" ? { afterExpiry: true } : {}), pdfSha256: signature?.pdfSha256 } });
    return q;
  });
}

/** Repousse la date de validité, aux mêmes prix. Pour changer un prix, on modifie les lignes du devis. */
export async function extendQuote(ctx: Ctx, input: unknown) {
  requirePerm(ctx, "quotes.send");
  const d = parse(z.object({ id: zId, validUntil: zDate }), input);
  if (d.validUntil < today()) throw new AppError("Choisissez une date à venir", "invalid");
  return mutate(ctx, async (tx) => {
    const [before] = await tx.select().from(quotes).where(and(eq(quotes.id, d.id), isNull(quotes.deletedAt), await quoteScope(tx, ctx, "quotes.send"))).for("update");
    if (!before) throw notFound("Devis");
    if (before.status === "accepted") throw new AppError("Ce devis est déjà accepté", "conflict");
    const [q] = await tx
      .update(quotes)
      .set({ validUntil: d.validUntil, status: before.status === "expired" ? "sent" : before.status, version: before.version + 1 })
      .where(eq(quotes.id, d.id))
      .returning();
    await record(tx, ctx, { type: "quote.extended", entityType: "quote", entityId: q.id, payload: { number: q.number, clientId: q.clientId, siteId: q.siteId, from: before.validUntil, validUntil: q.validUntil, sent: q.status === "sent" } });
    return q;
  });
}

/** Le client demande la mise à jour d'un devis expiré, une fois par semaine au plus. */
export async function requestQuoteRenewal(ctx: Ctx, id: string) {
  requirePerm(ctx, "quotes.read");
  if (ctx.role !== "client" && ctx.agent !== "signature") throw forbidden();
  return mutate(ctx, async (tx) => {
    const [q] = await tx.select().from(quotes).where(and(eq(quotes.id, parse(zId, id)), isNull(quotes.deletedAt), await quoteScope(tx, ctx))).for("update");
    if (!q || q.status === "draft") throw notFound("Devis");
    if (q.status !== "expired" && !(q.status === "sent" && quoteExpired(q))) throw new AppError("Ce devis est toujours valable", "conflict");
    if (await renewalAsked(tx, q.id)) throw new AppError("Votre demande est déjà transmise à l'entreprise", "conflict");
    await record(tx, ctx, { type: "quote.renewal_requested", entityType: "quote", entityId: q.id, payload: { number: q.number, title: q.title, clientId: q.clientId, siteId: q.siteId } });
  });
}

async function renewalAsked(tx: Tx, quoteId: string) {
  const [e] = await tx
    .select({ id: domainEvents.id })
    .from(domainEvents)
    .where(and(eq(domainEvents.entityId, quoteId), eq(domainEvents.type, "quote.renewal_requested"), sql`${domainEvents.createdAt} > now() - interval '7 days'`))
    .limit(1);
  return !!e;
}
export const quoteRenewalAsked = (ctx: Ctx, quoteId: string) => read(ctx, (tx) => renewalAsked(tx, quoteId));

// ---------- Factures ----------

export const invoiceInput = z.object({
  kind: z.enum(["invoice", "deposit", "final"]).default("invoice"),
  clientId: zId,
  siteId: zId.nullish(),
  quoteId: zId.nullish(),
  title: zText(300),
  dueDate: zDate.nullish(),
  notes: zOptText(10000),
  reverseCharge: z.boolean().default(false),
  legal: docLegalInput.nullish(),
  lines: z.array(lineInput).min(1).max(1000),
});

async function invoiceScope(tx: Tx, ctx: Ctx, perm: Permission = "invoices.read") {
  const ids = await accessibleSiteIds(tx, ctx, perm);
  if (ids === null) return undefined;
  // Un client ne voit jamais un brouillon, même avec son adresse exacte.
  if (ctx.role === "client") return and(ne(invoices.status, "draft"), or(ids.length ? inArray(invoices.siteId, ids) : sql`false`, sql`${invoices.clientId} in (select id from clients where portal_membership_id = ${ctx.membershipId})`));
  return ids.length ? inArray(invoices.siteId, ids) : sql`false`;
}

export async function listInvoices(ctx: Ctx, opts: { status?: string; clientId?: string; siteId?: string; overdue?: boolean; q?: string; page?: number } = {}) {
  requirePerm(ctx, "invoices.read");
  const w = pageWindow(opts.page, 500);
  const q = opts.q?.trim();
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
          opts.overdue ? invoiceOverdue : undefined,
          q ? or(ilike(invoices.title, `%${q}%`), ilike(invoices.number, `%${q}%`), ilike(clients.name, `%${q}%`)) : undefined,
        ),
      )
      .orderBy(desc(invoices.createdAt), asc(invoices.id))
      .limit(w.limit)
      .offset(w.offset);
  });
}

/** Reste à encaisser (TTC), réparti selon le retard par rapport à l'échéance. */
export async function receivables(ctx: Ctx) {
  requirePerm(ctx, "invoices.read");
  return read(ctx, async (tx) => {
    // Une retenue de garantie pas encore exigible n'est jamais en retard : elle reste dans « à venir ».
    const late = sql`case when ${invoiceDueNow} > 0 then coalesce(current_date - ${invoiceDueSince}, 0) else 0 end`;
    const bucket = sql<"due" | "d30" | "d60" | "more">`case when ${late} <= 0 then 'due' when ${late} <= 30 then 'd30' when ${late} <= 60 then 'd60' else 'more' end`;
    const rows = await tx
      .select({ bucket, count: sql<number>`count(*)::int`, cents: sql<number>`coalesce(sum(${invoiceDueNow}), 0)::float8`, held: sql<number>`coalesce(sum(${invoiceDue} - ${invoiceDueNow}), 0)::float8` })
      .from(invoices)
      .where(and(invoiceOpen, await invoiceScope(tx, ctx)))
      .groupBy(sql`1`);
    const held = rows.reduce((n, r) => n + r.held, 0);
    const out = rows.map((r) => ({ bucket: r.bucket, count: r.count, cents: r.cents + (r.bucket === "due" ? held : 0) }));
    return held && !out.some((r) => r.bucket === "due") ? [...out, { bucket: "due" as const, count: 0, cents: held }] : out;
  });
}

export async function getInvoice(ctx: Ctx, id: string) {
  requirePerm(ctx, "invoices.read");
  return read(ctx, async (tx) => {
    const scope = await invoiceScope(tx, ctx);
    const [row] = await tx
      .select({ invoice: invoices, client: clients, siteName: sites.name, site: sitePlace })
      .from(invoices)
      .innerJoin(clients, eq(clients.id, invoices.clientId))
      .leftJoin(sites, eq(sites.id, invoices.siteId))
      .where(and(eq(invoices.id, id), scope));
    if (!row) throw notFound("Facture");
    const [lines, pays] = await Promise.all([
      tx.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, id)).orderBy(asc(invoiceLines.position)),
      tx.select().from(payments).where(eq(payments.invoiceId, id)).orderBy(asc(payments.paidOn)),
    ]);
    const quote = row.invoice.quoteId ? (await tx.select({ id: quotes.id, number: quotes.number, title: quotes.title, legal: quotes.legal }).from(quotes).where(eq(quotes.id, row.invoice.quoteId)))[0] : null;
    return { ...row, place: placeOf(row.site, row.client), legal: { ...quote?.legal, ...row.invoice.legal }, lines, payments: pays, quote, totals: computeTotals(lines) };
  });
}

export async function createInvoice(ctx: Ctx, input: z.input<typeof invoiceInput>) {
  requirePerm(ctx, "invoices.write");
  const { lines: raw, ...data } = parse(invoiceInput, input);
  const lines = raw.map((l) => ({ ...l, vatRate: lineVat(ctx, l.vatRate, data.reverseCharge) }));
  return mutate(ctx, async (tx) => {
    const [c] = await tx.select({ id: clients.id }).from(clients).where(eq(clients.id, data.clientId));
    if (!c) throw notFound("Client");
    if (data.reverseCharge) await assertReverseCharge(tx, ctx, data.clientId);
    if (data.siteId) await assertSiteAccess(tx, ctx, "invoices.write", data.siteId);
    await assertRefs(tx, quotes, [data.quoteId], "Devis");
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

/** Une ligne d'acompte par taux de TVA, pour une ventilation exacte. */
function depositLines(q: { number: string }, qLines: { quantity: number; unitPriceCents: number; vatRate: number }[], pct: number): z.infer<typeof lineInput>[] {
  const byRate = new Map<number, number>();
  qLines.forEach((l) => byRate.set(l.vatRate, (byRate.get(l.vatRate) ?? 0) + roundCents(l.quantity * l.unitPriceCents)));
  return [...byRate].map(([rate, base]) => ({ label: `Acompte ${pct} % sur devis ${q.number}${byRate.size > 1 ? ` (TVA ${rate} %)` : ""}`, unit: "forfait", quantity: 1, unitPriceCents: roundCents((base * pct) / 100), vatRate: rate, priceStatus: "confirmed" as const, section: null, priceItemId: null, unitCostCents: null }));
}
/** Montant TTC de l'acompte prévu au devis, au centime près celui de la future facture. */
export const depositTotal = (ctx: Ctx, q: { number: string; depositPercent: number | null; reverseCharge: boolean }, qLines: Parameters<typeof depositLines>[1]) =>
  q.depositPercent ? computeTotals(depositLines(q, qLines, q.depositPercent).map((l) => ({ ...l, vatRate: lineVat(ctx, l.vatRate, q.reverseCharge) }))).totalTtcCents : 0;

/** Transforme un devis en facture : totale, ou acompte en pourcentage. Déduit les acomptes déjà facturés sur la facture finale. */
export async function invoiceFromQuote(ctx: Ctx, quoteId: string, opts: { kind: "deposit" | "final" | "invoice"; percent?: number; /** Rend l'acompte déjà créé au lieu d'en faire un second. */ once?: boolean }) {
  requirePerm(ctx, "invoices.write");
  return mutate(ctx, async (tx) => {
    const [q] = await tx.select().from(quotes).where(and(eq(quotes.id, quoteId), isNull(quotes.deletedAt), await quoteScope(tx, ctx, "invoices.write"))).for("update");
    if (!q) throw notFound("Devis");
    if (q.status !== "accepted") throw new AppError("Seul un devis accepté peut être facturé", "conflict");
    const qLines = await tx.select().from(quoteLines).where(eq(quoteLines.quoteId, quoteId)).orderBy(asc(quoteLines.position));
    // Jamais plus que le devis : une facture totale ou finale par devis, acomptes déduits. Une facture annulée par avoir ne compte plus.
    const all = await tx.select().from(invoices).where(and(eq(invoices.quoteId, quoteId), ne(invoices.status, "cancelled")));
    // Montant réellement annulé par avoir émis, que la facture ait déjà été payée (somme à rendre) ou non.
    const credited = (invoiceId: string) => -all.filter((i) => i.creditedInvoiceId === invoiceId && i.status !== "draft").reduce((s, i) => s + i.totalTtcCents, 0);
    const existing = all.filter((i) => i.kind !== "credit_note" && !(i.totalTtcCents > 0 && credited(i.id) >= i.totalTtcCents));
    if (existing.some((i) => i.kind === "progress")) throw new AppError("Ce devis est facturé par situations de travaux : continuez avec une nouvelle situation, jusqu'à 100 %.", "conflict");
    const full = existing.find((i) => i.kind !== "deposit");
    if (full) throw new AppError(`Ce devis est déjà facturé (${full.number ?? "brouillon en cours"}). Pour corriger, faites un avoir ou supprimez le brouillon.`, "conflict");
    const deposited = existing.filter((i) => i.kind === "deposit");
    if (opts.once && deposited.length) return deposited[0];
    const pendingDeposit = deposited.find((i) => i.status === "draft");
    if (opts.kind === "invoice" && deposited.length) throw new AppError("Un acompte existe déjà : choisissez « Facture finale », qui le déduit.", "conflict");
    if (opts.kind === "final" && pendingDeposit) throw new AppError("Un acompte est encore en brouillon : émettez-le ou supprimez-le avant la facture finale.", "conflict");
    let lines: z.infer<typeof lineInput>[];
    let title: string;
    if (opts.kind === "deposit") {
      const pct = opts.percent ?? q.depositPercent ?? 30;
      if (!(pct > 0 && pct <= 100)) throw new AppError("Pourcentage d'acompte invalide");
      const already = deposited.reduce((s, i) => s + i.totalTtcCents - credited(i.id), 0);
      if (already + Math.round((q.totalTtcCents * pct) / 100) > q.totalTtcCents + 1) throw new AppError(`Les acomptes dépasseraient le montant du devis (déjà ${(already / 100).toFixed(2).replace(".", ",")} € demandés)`, "invalid");
      lines = depositLines(q, qLines, pct);
      title = `Acompte ${pct} % – ${q.title}`;
    } else {
      lines = qLines.map((l) => ({ label: l.label, unit: l.unit, quantity: l.quantity, unitPriceCents: l.unitPriceCents, vatRate: l.vatRate, priceStatus: "confirmed" as const, section: l.section, priceItemId: l.priceItemId, unitCostCents: null }));
      if (opts.kind === "final") {
        for (const d of deposited) {
          const dLines = await tx.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, d.id));
          dLines.forEach((dl) => lines.push({ label: `Déduction acompte ${d.number}`, unit: "forfait", quantity: -1, unitPriceCents: dl.unitPriceCents, vatRate: dl.vatRate, priceStatus: "confirmed", section: null, priceItemId: null, unitCostCents: null }));
          // Acompte en partie annulé par avoir : seule la part restante est déduite.
          const credits = credited(d.id) ? await tx.select({ l: invoiceLines, number: invoices.number }).from(invoiceLines).innerJoin(invoices, eq(invoices.id, invoiceLines.invoiceId)).where(and(eq(invoices.creditedInvoiceId, d.id), ne(invoices.status, "draft"))) : [];
          credits.forEach(({ l, number }) => lines.push({ label: `Avoir ${number} sur acompte ${d.number}`, unit: "forfait", quantity: -l.quantity, unitPriceCents: l.unitPriceCents, vatRate: l.vatRate, priceStatus: "confirmed", section: null, priceItemId: null, unitCostCents: null }));
        }
      }
      title = `${opts.kind === "final" ? "Facture finale" : "Facture"} – ${q.title}`;
    }
    lines = lines.map((l) => ({ ...l, vatRate: lineVat(ctx, l.vatRate, q.reverseCharge) }));
    const t = computeTotals(lines);
    const due = new Date(Date.now() + (ctx.settings.paymentTermsDays ?? 30) * 86400000).toISOString().slice(0, 10);
    const [inv] = await tx
      .insert(invoices)
      .values({ companyId: ctx.companyId, kind: opts.kind, clientId: q.clientId, siteId: q.siteId, quoteId, title, reverseCharge: q.reverseCharge, dueDate: due, createdBy: ctx.userId, totalHtCents: t.totalHtCents, totalVatCents: t.totalVatCents, totalTtcCents: t.totalTtcCents })
      .returning();
    await tx.insert(invoiceLines).values(lines.map((l, i) => ({ companyId: ctx.companyId, invoiceId: inv.id, position: i, label: l.label, unit: l.unit, quantity: l.quantity, unitPriceCents: l.unitPriceCents, vatRate: l.vatRate })));
    await record(tx, ctx, { type: "invoice.created", entityType: "invoice", entityId: inv.id, payload: { quoteId, kind: opts.kind, totalTtcCents: inv.totalTtcCents } });
    return inv;
  });
}

/** Émission : numéro séquentiel attribué côté serveur ; la facture devient immuable (trigger SQL). */
export async function issueInvoice(ctx: Ctx, id: string, input?: z.input<typeof docLegalInput>) {
  requirePerm(ctx, "invoices.issue");
  const own = parsePartial(docLegalInput, input ?? {});
  return mutate(ctx, async (tx) => {
    const [before] = await tx.select().from(invoices).where(and(eq(invoices.id, id), await invoiceScope(tx, ctx, "invoices.issue"))).for("update");
    if (!before) throw notFound("Facture");
    if (before.status !== "draft") throw new AppError("Facture déjà émise", "conflict");
    if (before.kind === "invoice" && before.totalTtcCents < 0) throw new AppError("Le total de cette facture est négatif : pour rendre une somme au client, faites un avoir", "invalid");
    if (before.reverseCharge) {
      const [c] = await tx.select({ siret: clients.siret, vat: clients.vatNumber }).from(clients).where(eq(clients.id, before.clientId));
      if (!c?.siret && !c?.vat) throw new AppError("Autoliquidation : indiquez le SIRET ou le n° de TVA du client sur sa fiche avant d'émettre la facture", "invalid");
      const [me] = await tx.select({ vat: companies.vatNumber }).from(companies).where(eq(companies.id, ctx.companyId));
      if (!me?.vat) throw new AppError("Autoliquidation : votre n° de TVA doit figurer sur la facture. Ajoutez-le dans Réglages, Entreprise", "invalid");
    }
    const [who] = await tx.select({ c: clients, s: companies }).from(clients).innerJoin(companies, eq(companies.id, clients.companyId)).where(eq(clients.id, before.clientId));
    const [src] = before.quoteId ? await tx.select({ legal: quotes.legal }).from(quotes).where(eq(quotes.id, before.quoteId)) : [];
    const legal = { ...src?.legal, ...before.legal, ...own };
    const missing = missingMentions({ type: before.kind as "invoice", company: { ...who.s, legal: who.s.settings.legal ?? {} }, client: who.c, place: null, doc: legal, lines: [], totalHtCents: before.totalHtCents, reverseCharge: before.reverseCharge }).filter((m) => m.blocks);
    if (missing.length) throw new AppError(`Il manque une mention obligatoire. ${missing.map((m) => `${m.text} : ${m.where === "client" ? "à écrire sur sa fiche" : "à écrire dans Paramètres"}`).join(". ")}.`, "invalid");
    const prefix = before.kind === "credit_note" ? "AV" : (ctx.settings.invoicePrefix ?? "FA");
    const number = await nextNumber(tx, ctx.companyId, before.kind === "credit_note" ? "credit_note" : "invoice", prefix);
    const issueDate = today();
    const dueDate = before.dueDate ?? new Date(Date.now() + (ctx.settings.paymentTermsDays ?? 30) * 86400000).toISOString().slice(0, 10);
    if (who.c.kind === "company" && before.kind !== "credit_note" && dueDate > maxDueDate(issueDate)) throw new AppError(`Entre professionnels, le paiement se fait au plus tard le ${dateFr(maxDueDate(issueDate))} pour une facture du jour. Raccourcissez le délai dans Paramètres`, "invalid");
    // Un avoir réduit d'abord ce que le client doit encore sur la facture d'origine (relances arrêtées si plus rien n'est dû).
    let imputed = 0;
    if (before.creditedInvoiceId) {
      const [orig] = await tx.select().from(invoices).where(eq(invoices.id, before.creditedInvoiceId)).for("update");
      const [done] = await tx.select({ ttc: sql<number>`coalesce(-sum(${invoices.totalTtcCents}), 0)::int` }).from(invoices).where(and(eq(invoices.creditedInvoiceId, orig.id), ne(invoices.status, "draft")));
      if (done.ttc - before.totalTtcCents > orig.totalTtcCents) throw new AppError(`Les avoirs dépasseraient le montant de la facture ${orig.number}`, "conflict");
      const due = orig.totalTtcCents - orig.paidCents - orig.creditedCents;
      imputed = Math.min(-before.totalTtcCents, due);
      if (imputed > 0) await tx.update(invoices).set({ creditedCents: orig.creditedCents + imputed, status: imputed < due ? orig.status : orig.paidCents > 0 ? "paid" : "cancelled" }).where(eq(invoices.id, orig.id));
    }
    // Rien à encaisser (ex. facture finale après 100 % d'acomptes) : soldée dès l'émission, sinon elle passerait en retard.
    const settled = before.kind === "credit_note" ? imputed === -before.totalTtcCents : before.totalTtcCents <= 0;
    const [inv] = await tx.update(invoices).set({ number, status: settled ? "paid" : "issued", creditedCents: -imputed, issueDate, dueDate, legal, issuedAt: new Date() }).where(eq(invoices.id, id)).returning();
    await record(tx, ctx, { type: "invoice.issued", entityType: "invoice", entityId: id, payload: { number, clientId: inv.clientId, siteId: inv.siteId, totalTtcCents: inv.totalTtcCents, dueDate } });
    return inv;
  });
}

export async function deleteDraftInvoice(ctx: Ctx, id: string) {
  requirePerm(ctx, "invoices.write");
  return mutate(ctx, async (tx) => {
    const [inv] = await tx.select().from(invoices).where(and(eq(invoices.id, id), await invoiceScope(tx, ctx, "invoices.write"))).for("update");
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
    const [orig] = await tx.select().from(invoices).where(and(eq(invoices.id, invoiceId), await invoiceScope(tx, ctx, "invoices.issue"))).for("update");
    if (!orig) throw notFound("Facture");
    if (orig.kind === "credit_note") throw new AppError("Impossible de faire un avoir sur un avoir");
    if (orig.status === "draft") throw new AppError("Supprimez simplement le brouillon au lieu de créer un avoir");
    const origLines = await tx.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, invoiceId));
    const [prev] = await tx.select({ ht: sql<number>`coalesce(-sum(${invoices.totalHtCents}), 0)::int` }).from(invoices).where(eq(invoices.creditedInvoiceId, invoiceId));
    // Montant libre : réparti entre les taux de TVA de la facture, au prorata.
    const amount = opts.amountHtCents == null ? 0 : Math.abs(opts.amountHtCents);
    const parts = computeTotals(origLines).vatBreakdown.filter((v) => v.baseCents > 0);
    const base = parts.reduce((s, v) => s + v.baseCents, 0);
    let left = amount;
    const lines =
      opts.amountHtCents == null
        ? origLines.map((l) => ({ label: l.label, unit: l.unit, quantity: -l.quantity, unitPriceCents: l.unitPriceCents, vatRate: l.vatRate }))
        : parts.map((v, i) => {
            const share = i === parts.length - 1 ? left : Math.round((amount * v.baseCents) / base);
            left -= share;
            return { label: `Avoir sur facture ${orig.number} : ${opts.reason}${parts.length > 1 ? ` (TVA ${v.rate} %)` : ""}`, unit: "forfait", quantity: -1, unitPriceCents: share, vatRate: v.rate };
          });
    const t = computeTotals(lines);
    if (!t.totalHtCents) throw new AppError("Indiquez le montant de l'avoir", "invalid");
    if (prev.ht - t.totalHtCents > orig.totalHtCents) throw new AppError(prev.ht ? "Avec les avoirs déjà préparés, le montant de la facture serait dépassé" : "L'avoir dépasse le montant de la facture");
    const [cn] = await tx
      .insert(invoices)
      .values({ companyId: ctx.companyId, kind: "credit_note", clientId: orig.clientId, siteId: orig.siteId, quoteId: orig.quoteId, creditedInvoiceId: orig.id, reverseCharge: orig.reverseCharge, title: `Avoir – ${opts.reason}`.slice(0, 300), notes: opts.reason, createdBy: ctx.userId, totalHtCents: t.totalHtCents, totalVatCents: t.totalVatCents, totalTtcCents: t.totalTtcCents })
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
  const [inv] = await tx.select().from(invoices).where(and(eq(invoices.id, invoiceId), await invoiceScope(tx, ctx, "payments.write"))).for("update");
  if (!inv) throw notFound("Facture");
  if (!["issued", "partially_paid"].includes(inv.status)) throw new AppError("Cette facture n'attend pas de paiement", "conflict");
  // Avoir : la somme est rendue au client, le paiement est donc négatif.
  const sign = inv.kind === "credit_note" ? -1 : 1;
  const remaining = sign * (inv.totalTtcCents - inv.paidCents - inv.creditedCents);
  if (data.amountCents > remaining) throw new AppError(`Le paiement dépasse le reste dû (${(remaining / 100).toFixed(2)} €)`);
  const [p] = await tx.insert(payments).values({ ...data, amountCents: sign * data.amountCents, paidOn: data.paidOn ?? today(), companyId: ctx.companyId, invoiceId, createdBy: ctx.userId }).returning();
  const paid = inv.paidCents + sign * data.amountCents;
  const status = data.amountCents === remaining ? "paid" : "partially_paid";
  await tx.update(invoices).set({ paidCents: paid, status }).where(eq(invoices.id, invoiceId));
  await record(tx, ctx, { type: sign < 0 ? "credit_note.refunded" : status === "paid" ? "invoice.paid" : "payment.received", entityType: "invoice", entityId: invoiceId, payload: { amountCents: data.amountCents, number: inv.number, clientId: inv.clientId, siteId: inv.siteId } });
  return { payment: p, status, remainingCents: remaining - data.amountCents };
}


