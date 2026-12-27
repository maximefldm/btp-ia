import "server-only";
import { z } from "zod";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { priceItems, purchaseOrderLines, purchaseOrders, quoteLines, quotes, sites, stockItems, supplierComparisons, supplierReviews, suppliers, users } from "../db/schema";
import { accessibleSiteIds, assertSiteAccess, can, requirePerm, siteFilter, type Ctx } from "../permissions";
import { record } from "../events/record";
import { AppError, notFound } from "../lib/errors";
import { alike } from "@/lib/findings";
import { sameUnit } from "@/lib/takeoff";
import { WEIGHT_PRESETS, compareSuppliers, type Availability, type SourcingNeed, type SourcingSupplier, type WeightPreset } from "@/lib/sourcing";
import { mutate, parse, read, today, zDate, zId, zOptText } from "./_base";
import { supplierRecord } from "./memory-bank";
import { availableSurplus } from "./materials";
import { latestOffers } from "./supplier-prices";
import { createPurchaseOrder, poScope } from "./stock";

/** Prix d'achat : même droit que la comparaison des tarifs. */
export const canSource = (ctx: Ctx) => can(ctx, "prices.write") && can(ctx, "stock.read");
function guard(ctx: Ctx) {
  requirePerm(ctx, "prices.write");
  requirePerm(ctx, "stock.read");
}

/** Ce qu'il reste à acheter pour un chantier : fournitures du devis signé, moins ce qui est déjà commandé. */
export async function siteNeeds(ctx: Ctx, siteId: string): Promise<SourcingNeed[]> {
  guard(ctx);
  requirePerm(ctx, "quotes.read");
  return read(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "quotes.read", siteId);
    const lines = await tx
      .select({ priceItemId: quoteLines.priceItemId, label: quoteLines.label, unit: quoteLines.unit, quantity: quoteLines.quantity, itemKind: priceItems.kind, lineKind: quoteLines.kind })
      .from(quoteLines).innerJoin(quotes, eq(quotes.id, quoteLines.quoteId)).innerJoin(priceItems, eq(priceItems.id, quoteLines.priceItemId))
      .where(and(eq(quotes.siteId, siteId), eq(quotes.status, "accepted"), isNull(quotes.deletedAt), sql`(${quoteLines.kind} = 'material' or ${priceItems.kind} = 'material')`));
    const ordered = await tx
      .select({ label: purchaseOrderLines.label, unit: purchaseOrderLines.unit, quantity: purchaseOrderLines.quantity, priceItemId: stockItems.priceItemId })
      .from(purchaseOrderLines).innerJoin(purchaseOrders, eq(purchaseOrders.id, purchaseOrderLines.purchaseOrderId)).leftJoin(stockItems, eq(stockItems.id, purchaseOrderLines.stockItemId))
      .where(and(eq(purchaseOrders.siteId, siteId), sql`${purchaseOrders.status} <> 'cancelled'`));
    const by = new Map<string, SourcingNeed>();
    for (const l of lines) {
      const n = by.get(l.priceItemId!) ?? { priceItemId: l.priceItemId, label: l.label, unit: l.unit, quantity: 0 };
      n.quantity += l.quantity;
      by.set(l.priceItemId!, n);
    }
    return [...by.values()]
      .map((n) => ({ ...n, quantity: Math.round((n.quantity - ordered.filter((o) => sameUnit(o.unit, n.unit) && (o.priceItemId === n.priceItemId || alike(o.label, n.label) >= 0.8)).reduce((s, o) => s + o.quantity, 0)) * 1000) / 1000 }))
      .filter((n) => n.quantity > 0)
      .slice(0, 40);
  });
}

export const comparisonInput = z.object({
  title: zOptText(200),
  siteId: zId.nullish(),
  neededOn: zDate.nullish(),
  preset: z.enum(Object.keys(WEIGHT_PRESETS) as [WeightPreset, ...WeightPreset[]]).default("balanced"),
  needs: z.array(z.object({ priceItemId: zId, quantity: z.number().positive().max(1_000_000) })).min(1, "Ajoutez au moins un article").max(40),
});

/** Compare les fournisseurs pour un besoin réel et garde le résultat avec les données utilisées ce jour-là. */
export async function compareForNeed(ctx: Ctx, input: z.input<typeof comparisonInput>) {
  guard(ctx);
  const d = parse(comparisonInput, input);
  const ids = [...new Set(d.needs.map((n) => n.priceItemId))];
  const offers = await latestOffers(ctx, ids);
  return mutate(ctx, async (tx) => {
    if (d.siteId) await assertSiteAccess(tx, ctx, "stock.read", d.siteId);
    const items = await tx.select({ id: priceItems.id, label: priceItems.label, unit: priceItems.unit }).from(priceItems).where(inArray(priceItems.id, ids));
    if (items.length !== ids.length) throw notFound("Article");
    const needs: SourcingNeed[] = ids.map((id) => ({ priceItemId: id, label: items.find((i) => i.id === id)!.label, unit: items.find((i) => i.id === id)!.unit, quantity: d.needs.filter((n) => n.priceItemId === id).reduce((s, n) => s + n.quantity, 0) }));
    // Un prix donné dans une autre unité ne se compare pas : il est écarté et signalé.
    const usable = offers.filter((o) => !o.unit || sameUnit(o.unit, needs.find((n) => n.priceItemId === o.priceItemId)!.unit));
    const who = [...new Set(usable.map((o) => o.supplierId))];
    if (!who.length) throw new AppError(offers.length ? "Les tarifs connus sont dans une autre unité que vos articles : corrigez l'unité à l'import" : "Aucun tarif fournisseur pour ces articles. Importez une grille ou ajoutez un prix.", "invalid");
    const rows = await tx.select().from(suppliers).where(inArray(suppliers.id, who));
    const past = await supplierRecord(tx, ctx.companyId);
    const reviews = await tx.select({ id: supplierReviews.supplierId, n: sql<number>`count(*)::int`, quality: sql<number>`avg(${supplierReviews.quality})::float` }).from(supplierReviews).where(inArray(supplierReviews.supplierId, who)).groupBy(supplierReviews.supplierId);
    const list: SourcingSupplier[] = rows.map((s) => ({
      id: s.id, name: s.name, preferred: s.preferred, transportCents: s.transportCents, freeShippingCents: s.freeShippingCents, minOrderCents: s.minOrderCents, deliveryDays: s.deliveryDays, paymentDays: s.paymentDays, terms: s.terms,
      record: past.find((p) => p.id === s.id) ?? null,
      review: reviews.find((r) => r.id === s.id) ?? null,
      offers: usable.filter((o) => o.supplierId === s.id).map((o) => ({ priceItemId: o.priceItemId!, unitCents: o.purchasePriceCents, validFrom: o.validFrom, availability: o.availability as Availability | null, availableQuantity: o.availableQuantity, leadDays: o.leadDays })),
    }));
    const weights = WEIGHT_PRESETS[d.preset].weights;
    const result = compareSuppliers(needs, list, weights, d.neededOn ?? null, today());
    const title = d.title ?? (needs.length === 1 ? `${needs[0].label}` : `${needs[0].label} et ${needs.length - 1} autre${needs.length > 2 ? "s" : ""}`).slice(0, 200);
    const [row] = await tx.insert(supplierComparisons).values({ companyId: ctx.companyId, siteId: d.siteId ?? null, title, neededOn: d.neededOn ?? null, needs, weights, result, recommendedId: result.recommended?.id ?? null, createdBy: ctx.userId }).returning();
    await record(tx, ctx, { type: "suppliers.compared", entityType: "supplier_comparison", entityId: row.id, payload: { title, siteId: row.siteId, suppliers: result.rows.length, recommendedId: row.recommendedId } });
    return row;
  });
}

async function scope(tx: Parameters<Parameters<typeof read>[1]>[0], ctx: Ctx) {
  const ids = await accessibleSiteIds(tx, ctx, "stock.read");
  return ids === null ? undefined : siteFilter(supplierComparisons.siteId, ids);
}

export async function listComparisons(ctx: Ctx) {
  guard(ctx);
  return read(ctx, async (tx) => tx.select({ id: supplierComparisons.id, title: supplierComparisons.title, createdAt: supplierComparisons.createdAt, neededOn: supplierComparisons.neededOn, siteName: sites.name, recommended: sql<string | null>`(select p.name from suppliers p where p.id = ${supplierComparisons.recommendedId})`, chosen: sql<string | null>`(select p.name from suppliers p where p.id = ${supplierComparisons.chosenId})` }).from(supplierComparisons).leftJoin(sites, eq(sites.id, supplierComparisons.siteId)).where(await scope(tx, ctx)).orderBy(desc(supplierComparisons.createdAt)).limit(50));
}

export async function getComparison(ctx: Ctx, id: string) {
  guard(ctx);
  return read(ctx, async (tx) => {
    const [row] = await tx.select({ c: supplierComparisons, siteName: sites.name, author: users.name, order: purchaseOrders.number, chooser: sql<string | null>`(select u.name from users u where u.id = ${supplierComparisons.chosenBy})` }).from(supplierComparisons).leftJoin(sites, eq(sites.id, supplierComparisons.siteId)).leftJoin(users, eq(users.id, supplierComparisons.createdBy)).leftJoin(purchaseOrders, eq(purchaseOrders.id, supplierComparisons.purchaseOrderId)).where(and(eq(supplierComparisons.id, parse(zId, id)), await scope(tx, ctx)));
    if (!row) throw notFound("Comparaison");
    // Déjà en trop ailleurs : à regarder avant d'acheter.
    const spare = await availableSurplus(tx, row.c.needs, row.c.siteId);
    return { ...row, spare };
  });
}

/** Choix de la personne, avec sa raison, puis bon de commande préparé. Rien n'est envoyé au fournisseur ici. */
export async function chooseSupplier(ctx: Ctx, input: { id: string; supplierId: string; why?: string | null }) {
  guard(ctx);
  requirePerm(ctx, "purchasing.request");
  const d = parse(z.object({ id: zId, supplierId: zId, why: zOptText(1000) }), input);
  const { c } = await getComparison(ctx, d.id);
  if (c.purchaseOrderId) throw new AppError("Une commande existe déjà pour cette comparaison", "conflict");
  const r = c.result.rows.find((x) => x.id === d.supplierId);
  if (!r) throw notFound("Fournisseur");
  const lines = c.needs.map((n, i) => ({ n, l: r.lines[i] })).filter((x) => !x.l.problem && x.l.unitCents != null);
  if (!lines.length) throw new AppError("Ce fournisseur n'a aucun de ces articles", "invalid");
  if (d.supplierId !== c.recommendedId && !d.why) throw new AppError("Dites en une ligne pourquoi vous préférez ce fournisseur : la raison est gardée", "invalid");
  // Verrou avant la commande : deux clics ne font pas deux commandes.
  await mutate(ctx, async (tx) => {
    const [row] = await tx.update(supplierComparisons).set({ chosenId: d.supplierId, chosenWhy: d.why, chosenBy: ctx.userId, chosenAt: new Date() }).where(and(eq(supplierComparisons.id, c.id), isNull(supplierComparisons.chosenAt))).returning({ id: supplierComparisons.id });
    if (!row) throw new AppError("Le choix est déjà fait pour cette comparaison", "conflict");
  });
  try {
    const stock = await read(ctx, (tx) => tx.select({ id: stockItems.id, priceItemId: stockItems.priceItemId }).from(stockItems).where(and(isNull(stockItems.deletedAt), eq(stockItems.kind, "consumable"), inArray(stockItems.priceItemId, lines.map((x) => x.n.priceItemId!)))));
    const po = await createPurchaseOrder(ctx, {
      supplierId: d.supplierId, siteId: c.siteId, expectedDate: r.arrival,
      notes: `Comparaison du ${c.createdAt.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" })}${r.transportCents ? `. Transport annoncé : ${(r.transportCents / 100).toLocaleString("fr-FR", { minimumFractionDigits: 2 })} € HT` : ""}`,
      // Pour un chantier, l'achat est une dépense du chantier ; sans chantier, il alimente le stock.
      lines: lines.map(({ n, l }) => ({ stockItemId: c.siteId ? null : stock.find((s) => s.priceItemId === n.priceItemId)?.id ?? null, label: n.label, unit: n.unit, quantity: n.quantity, unitPriceCents: l.unitCents! })),
    });
    await mutate(ctx, async (tx) => {
      await tx.update(supplierComparisons).set({ purchaseOrderId: po.id }).where(eq(supplierComparisons.id, c.id));
      await record(tx, ctx, { type: "supplier.chosen", entityType: "supplier_comparison", entityId: c.id, payload: { supplier: r.name, recommended: d.supplierId === c.recommendedId, why: d.why, purchaseOrderId: po.id } });
    });
    return po;
  } catch (e) {
    await mutate(ctx, (tx) => tx.update(supplierComparisons).set({ chosenId: null, chosenWhy: null, chosenBy: null, chosenAt: null }).where(and(eq(supplierComparisons.id, c.id), isNull(supplierComparisons.purchaseOrderId))));
    throw e;
  }
}

/** Avis sur une livraison reçue : un par personne et par commande, modifiable. */
export async function reviewDelivery(ctx: Ctx, input: { purchaseOrderId: string; quality: number; service?: number | null; comment?: string | null }) {
  requirePerm(ctx, "stock.write");
  const d = parse(z.object({ purchaseOrderId: zId, quality: z.number().int().min(1).max(5), service: z.number().int().min(1).max(5).nullish(), comment: zOptText(1000) }), input);
  return mutate(ctx, async (tx) => {
    const [po] = await tx.select().from(purchaseOrders).where(and(eq(purchaseOrders.id, d.purchaseOrderId), await poScope(tx, ctx)));
    if (!po) throw notFound("Commande");
    if (!["partially_delivered", "delivered", "closed"].includes(po.status)) throw new AppError("Donnez votre avis une fois la livraison reçue", "conflict");
    const set = { quality: d.quality, service: d.service ?? null, comment: d.comment };
    const [row] = await tx.insert(supplierReviews).values({ ...set, companyId: ctx.companyId, supplierId: po.supplierId, purchaseOrderId: po.id, createdBy: ctx.userId }).onConflictDoUpdate({ target: [supplierReviews.purchaseOrderId, supplierReviews.createdBy], set }).returning();
    await record(tx, ctx, { type: "supplier.reviewed", entityType: "supplier", entityId: po.supplierId, payload: { purchaseOrderId: po.id, quality: d.quality } });
    return row;
  });
}

export async function orderReview(ctx: Ctx, purchaseOrderId: string) {
  requirePerm(ctx, "stock.read");
  return read(ctx, async (tx) => (await tx.select().from(supplierReviews).where(and(eq(supplierReviews.purchaseOrderId, parse(zId, purchaseOrderId)), eq(supplierReviews.createdBy, ctx.userId))))[0] ?? null);
}

/** Fiche d'un fournisseur : conditions, ponctualité constatée, avis. */
export async function supplierSheet(ctx: Ctx, id: string) {
  requirePerm(ctx, "stock.read");
  return read(ctx, async (tx) => {
    const [s] = await tx.select().from(suppliers).where(and(eq(suppliers.id, parse(zId, id)), isNull(suppliers.deletedAt)));
    if (!s) throw notFound("Fournisseur");
    const rec = (await supplierRecord(tx, ctx.companyId)).find((r) => r.id === s.id) ?? null;
    const reviews = await tx.select({ r: supplierReviews, author: users.name, order: purchaseOrders.number }).from(supplierReviews).leftJoin(users, eq(users.id, supplierReviews.createdBy)).leftJoin(purchaseOrders, eq(purchaseOrders.id, supplierReviews.purchaseOrderId)).where(eq(supplierReviews.supplierId, s.id)).orderBy(desc(supplierReviews.createdAt)).limit(30);
    return { supplier: s, record: rec && { ...rec, cents: can(ctx, "finance.read") ? rec.cents : null }, reviews, average: reviews.length ? reviews.reduce((t, x) => t + x.r.quality, 0) / reviews.length : null };
  });
}
