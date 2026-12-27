import "server-only";
import { z } from "zod";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { priceItems, supplierPrices, suppliers } from "../db/schema";
import { record } from "../events/record";
import { AppError, notFound } from "../lib/errors";
import { requirePerm, type Ctx } from "../permissions";
import { mutate, parse, read, today, zDate, zId, zOptText } from "./_base";
import { upsertPriceItem } from "./billing";
import { mapColumns, norm, parseCsv } from "./onboarding";
import type { Availability } from "@/lib/sourcing";

/**
 * Tarifs fournisseurs : import de grilles CSV, rapprochement avec la base de prix,
 * comparaison des fournisseurs et application du meilleur prix d'achat.
 * Chaque import ajoute des relevés : l'historique des tarifs reste consultable.
 */

const COLS = {
  ref: ["ref", "reference", "refarticle", "code", "codearticle", "sku", "article"],
  label: ["designation", "libelle", "label", "description", "produit", "nomarticle"],
  unit: ["unite", "unit", "uv", "conditionnement"],
  stock: ["disponibilite", "dispo", "stock", "enstock", "etat"],
  days: ["delai", "delaijours", "delailivraison", "jours", "leadtime"],
  price: ["prix", "prixachat", "prixachatht", "prixht", "prixnet", "prixnetht", "tarif", "tarifht", "pu", "puht", "price", "netprice"],
};
const MAX_ROWS = 5000;

/** « Oui », « En stock », « 120 », « Sur commande », « Rupture »… Un mot inconnu reste vide : on n'invente pas une disponibilité. */
export function parseAvailability(raw: string | null): { availability: Availability | null; quantity: number | null } {
  const t = norm(raw ?? "");
  if (!t) return { availability: null, quantity: null };
  if (/^\d+([.,]\d+)?$/.test(raw!.trim())) { const n = Number(raw!.trim().replace(",", ".")); return { availability: n > 0 ? "in_stock" : "unavailable", quantity: n > 0 ? n : null }; }
  if (/rupture|indispo|epuise|arrete|horsstock|pasenstock|^non$/.test(t)) return { availability: "unavailable", quantity: null };
  if (/commande|reappro/.test(t)) return { availability: "on_order", quantity: null };
  if (/enstock|^stock$|^oui$|dispo/.test(t)) return { availability: "in_stock", quantity: null };
  return { availability: null, quantity: null };
}

/** "1 234,56 €" → 123456 ; null si illisible ou hors bornes. */
export function parseEuroCents(raw: string | null | undefined) {
  if (!raw) return null;
  let s = raw.replace(/[€\s\u00a0\u202f]/g, "").replace(/HT$/i, "");
  if (s.includes(",") && s.includes(".")) s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  else s = s.replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const c = Math.round(Number(s) * 100);
  return c > 0 && c <= 100_000_000 ? c : null;
}

const offerState = (stock: string | null, days: string | null) => {
  const a = parseAvailability(stock);
  const lead = Number(days?.match(/\d+/)?.[0] ?? NaN);
  return { availability: a.availability, availableQuantity: a.quantity, leadDays: Number.isInteger(lead) && lead <= 365 ? lead : null };
};

export interface SupplierImportReport {
  imported: number;
  matched: number;
  skipped: { line: number; reason: string }[];
  unmappedColumns: string[];
}

export async function importSupplierPrices(ctx: Ctx, supplierId: string, text: string, validFrom?: string | null): Promise<SupplierImportReport> {
  requirePerm(ctx, "prices.write");
  if (text.length > 4_000_000) throw new AppError("Fichier trop volumineux (4 Mo maximum)", "limit");
  const date = validFrom ? zDate.parse(validFrom) : today();
  const rows = parseCsv(text);
  if (rows.length < 2) throw new AppError("Le fichier doit contenir une ligne d'en-têtes puis au moins une ligne", "invalid");
  if (rows.length - 1 > MAX_ROWS) throw new AppError(`${MAX_ROWS} lignes maximum par import`, "limit");
  const [header, ...data] = rows;
  const cols = mapColumns(header, COLS);
  if (cols.label === undefined && cols.ref === undefined) throw new AppError("Colonne « Désignation » ou « Référence » introuvable", "invalid");
  if (cols.price === undefined) throw new AppError("Colonne « Prix » introuvable (ex. « Prix achat HT »)", "invalid");
  const get = (r: string[], f: string) => (cols[f] !== undefined ? r[cols[f]]?.trim() || null : null);

  return mutate(ctx, async (tx) => {
    const [supplier] = await tx.select({ id: suppliers.id, name: suppliers.name }).from(suppliers).where(and(eq(suppliers.id, supplierId), isNull(suppliers.deletedAt)));
    if (!supplier) throw notFound("Fournisseur");
    const items = await tx.select({ id: priceItems.id, code: priceItems.code, label: priceItems.label }).from(priceItems).where(eq(priceItems.active, 1));
    const byCode = new Map(items.filter((i) => i.code).map((i) => [norm(i.code!), i.id]));
    const byLabel = new Map(items.map((i) => [norm(i.label), i.id]));

    const report: SupplierImportReport = { imported: 0, matched: 0, skipped: [], unmappedColumns: header.filter((_, i) => !Object.values(cols).includes(i)) };
    const values: (typeof supplierPrices.$inferInsert)[] = [];
    data.forEach((r, i) => {
      const line = i + 2;
      const ref = get(r, "ref")?.slice(0, 100) ?? null;
      const label = (get(r, "label") ?? ref)?.slice(0, 300);
      if (!label) return report.skipped.push({ line, reason: "Désignation vide" });
      const price = parseEuroCents(get(r, "price"));
      if (price == null) return report.skipped.push({ line, reason: "Prix illisible" });
      const priceItemId = (ref && byCode.get(norm(ref))) || byLabel.get(norm(label)) || null;
      if (priceItemId) report.matched++;
      values.push({ companyId: ctx.companyId, supplierId, priceItemId, supplierRef: ref, label, unit: get(r, "unit")?.slice(0, 20) ?? null, purchasePriceCents: price, validFrom: date, importedBy: ctx.userId, ...offerState(get(r, "stock"), get(r, "days")) });
    });
    for (let i = 0; i < values.length; i += 500) await tx.insert(supplierPrices).values(values.slice(i, i + 500));
    report.imported = values.length;
    await record(tx, ctx, { type: "supplier_prices.imported", entityType: "supplier", entityId: supplierId, payload: { supplier: supplier.name, imported: report.imported, matched: report.matched } });
    return report;
  });
}

/** Rattache manuellement une ligne de tarif fournisseur à un article de la base de prix. */
export async function linkSupplierPrice(ctx: Ctx, supplierPriceId: string, priceItemId: string | null) {
  requirePerm(ctx, "prices.write");
  return mutate(ctx, async (tx) => {
    if (priceItemId) {
      const [it] = await tx.select({ id: priceItems.id }).from(priceItems).where(eq(priceItems.id, priceItemId));
      if (!it) throw notFound("Prix");
    }
    const [row] = await tx.update(supplierPrices).set({ priceItemId }).where(eq(supplierPrices.id, supplierPriceId)).returning({ id: supplierPrices.id });
    if (!row) throw notFound("Tarif fournisseur");
  });
}

const manualOffer = z.object({
  supplierId: zId, priceItemId: zId, purchasePriceCents: z.number().int().positive().max(100_000_000), supplierRef: zOptText(100),
  availability: z.enum(["in_stock", "on_order", "unavailable"]).nullish(), availableQuantity: z.number().min(0).max(1_000_000).nullish(), leadDays: z.number().int().min(0).max(365).nullish(),
});
/** Prix donné par un fournisseur au téléphone ou sur un devis : un relevé de plus, daté du jour. */
export async function addSupplierOffer(ctx: Ctx, input: z.input<typeof manualOffer>) {
  requirePerm(ctx, "prices.write");
  const d = parse(manualOffer, input);
  return mutate(ctx, async (tx) => {
    const [s] = await tx.select({ id: suppliers.id, name: suppliers.name }).from(suppliers).where(and(eq(suppliers.id, d.supplierId), isNull(suppliers.deletedAt)));
    if (!s) throw notFound("Fournisseur");
    const [it] = await tx.select().from(priceItems).where(eq(priceItems.id, d.priceItemId));
    if (!it) throw notFound("Prix");
    const [row] = await tx.insert(supplierPrices).values({ ...d, companyId: ctx.companyId, label: it.label, unit: it.unit, validFrom: today(), source: "manual", importedBy: ctx.userId }).returning();
    await record(tx, ctx, { type: "supplier_prices.added", entityType: "supplier", entityId: s.id, payload: { supplier: s.name, label: it.label } });
    return row;
  });
}

/** Dernier relevé par (article, fournisseur). */
export async function latestOffers(ctx: Ctx, priceItemIds?: string[]) {
  return read(ctx, (tx) =>
    tx
      .selectDistinctOn([supplierPrices.priceItemId, supplierPrices.supplierId], {
        priceItemId: supplierPrices.priceItemId,
        supplierId: supplierPrices.supplierId,
        supplierName: suppliers.name,
        supplierRef: supplierPrices.supplierRef,
        purchasePriceCents: supplierPrices.purchasePriceCents,
        unit: supplierPrices.unit,
        validFrom: supplierPrices.validFrom,
        availability: supplierPrices.availability,
        availableQuantity: supplierPrices.availableQuantity,
        leadDays: supplierPrices.leadDays,
      })
      .from(supplierPrices)
      .innerJoin(suppliers, eq(suppliers.id, supplierPrices.supplierId))
      .where(and(sql`${supplierPrices.priceItemId} is not null`, isNull(suppliers.deletedAt), priceItemIds ? inArray(supplierPrices.priceItemId, priceItemIds) : undefined))
      .orderBy(supplierPrices.priceItemId, supplierPrices.supplierId, desc(supplierPrices.validFrom), desc(supplierPrices.createdAt)),
  );
}

export interface PriceComparison {
  priceItemId: string;
  label: string;
  unit: string;
  currentPurchaseCents: number | null;
  currentSupplierId: string | null;
  salePriceCents: number;
  offers: { supplierId: string; supplierName: string; supplierRef: string | null; purchasePriceCents: number; unit: string | null; validFrom: string }[];
  best: { supplierId: string; supplierName: string; purchasePriceCents: number } | null;
  /** Économie unitaire si on passe au meilleur prix (positif = gain). */
  savingCents: number | null;
  marginNowPct: number | null;
  marginBestPct: number | null;
}

const margin = (sale: number, cost: number | null) => (cost == null || sale <= 0 ? null : Math.round(((sale - cost) / sale) * 1000) / 10);

export async function compareSupplierPrices(ctx: Ctx, opts: { q?: string; onlySavings?: boolean; limit?: number } = {}): Promise<PriceComparison[]> {
  requirePerm(ctx, "prices.write");
  const offers = await latestOffers(ctx);
  const ids = [...new Set(offers.map((o) => o.priceItemId!))];
  if (!ids.length) return [];
  const items = await read(ctx, (tx) => tx.select().from(priceItems).where(inArray(priceItems.id, ids)));
  const q = opts.q ? norm(opts.q) : "";
  const out: PriceComparison[] = [];
  for (const it of items) {
    if (q && !norm(`${it.label} ${it.code ?? ""}`).includes(q)) continue;
    const list = offers
      .filter((o) => o.priceItemId === it.id)
      .map((o) => ({ supplierId: o.supplierId, supplierName: o.supplierName, supplierRef: o.supplierRef, purchasePriceCents: o.purchasePriceCents, unit: o.unit, validFrom: o.validFrom }))
      .sort((a, b) => a.purchasePriceCents - b.purchasePriceCents);
    const best = list[0] ? { supplierId: list[0].supplierId, supplierName: list[0].supplierName, purchasePriceCents: list[0].purchasePriceCents } : null;
    const savingCents = best && it.purchasePriceCents != null ? it.purchasePriceCents - best.purchasePriceCents : null;
    if (opts.onlySavings && !(savingCents && savingCents > 0)) continue;
    out.push({
      priceItemId: it.id,
      label: it.label,
      unit: it.unit,
      currentPurchaseCents: it.purchasePriceCents,
      currentSupplierId: it.supplierId,
      salePriceCents: it.salePriceCents,
      offers: list,
      best,
      savingCents,
      marginNowPct: margin(it.salePriceCents, it.purchasePriceCents),
      marginBestPct: best ? margin(it.salePriceCents, best.purchasePriceCents) : null,
    });
  }
  return out.sort((a, b) => (b.savingCents ?? -Infinity) - (a.savingCents ?? -Infinity) || a.label.localeCompare(b.label, "fr")).slice(0, opts.limit ?? 500);
}

/** Lignes importées non rattachées à la base de prix (à relier ou à créer). */
export async function unmatchedSupplierPrices(ctx: Ctx, limit = 100) {
  requirePerm(ctx, "prices.write");
  return read(ctx, (tx) =>
    tx
      .select({ id: supplierPrices.id, label: supplierPrices.label, supplierRef: supplierPrices.supplierRef, unit: supplierPrices.unit, purchasePriceCents: supplierPrices.purchasePriceCents, validFrom: supplierPrices.validFrom, supplierName: suppliers.name })
      .from(supplierPrices)
      .innerJoin(suppliers, eq(suppliers.id, supplierPrices.supplierId))
      .where(isNull(supplierPrices.priceItemId))
      .orderBy(desc(supplierPrices.createdAt))
      .limit(limit),
  );
}

/** Historique des tarifs d'un article, tous fournisseurs confondus. */
export async function supplierPriceHistory(ctx: Ctx, priceItemId: string) {
  requirePerm(ctx, "prices.write");
  return read(ctx, (tx) =>
    tx
      .select({ supplierName: suppliers.name, purchasePriceCents: supplierPrices.purchasePriceCents, validFrom: supplierPrices.validFrom, supplierRef: supplierPrices.supplierRef })
      .from(supplierPrices)
      .innerJoin(suppliers, eq(suppliers.id, supplierPrices.supplierId))
      .where(eq(supplierPrices.priceItemId, priceItemId))
      .orderBy(desc(supplierPrices.validFrom), desc(supplierPrices.createdAt))
      .limit(100),
  );
}

/**
 * Applique le meilleur tarif connu (ou celui du fournisseur choisi) comme prix d'achat de l'article.
 * Le prix de vente ne change pas : la marge est recalculée et l'ancien prix part dans l'historique.
 */
export async function applySupplierPrice(ctx: Ctx, priceItemId: string, supplierId?: string | null) {
  requirePerm(ctx, "prices.write");
  const [cmp] = (await compareSupplierPrices(ctx)).filter((c) => c.priceItemId === priceItemId);
  if (!cmp) throw new AppError("Aucun tarif fournisseur rattaché à cet article", "invalid");
  const offer = supplierId ? cmp.offers.find((o) => o.supplierId === supplierId) : cmp.offers[0];
  if (!offer) throw new AppError("Ce fournisseur n'a pas de tarif pour cet article", "invalid");
  const it = await read(ctx, async (tx) => (await tx.select().from(priceItems).where(eq(priceItems.id, priceItemId)))[0]);
  if (!it) throw notFound("Prix");
  await upsertPriceItem(
    ctx,
    {
      kind: it.kind as "service",
      code: it.code,
      label: it.label,
      description: it.description,
      unit: it.unit,
      salePriceCents: it.salePriceCents,
      purchasePriceCents: offer.purchasePriceCents,
      vatRate: it.vatRate,
      estimatedMinutes: it.estimatedMinutes,
      category: it.category,
      supplierId: offer.supplierId,
      priceStatus: "confirmed",
    },
    priceItemId,
  );
  return { label: it.label, supplierName: offer.supplierName, purchasePriceCents: offer.purchasePriceCents, marginPct: margin(it.salePriceCents, offer.purchasePriceCents) };
}

/** Listes pour les formulaires d'import et de rattachement. */
export async function supplierPriceOptions(ctx: Ctx) {
  requirePerm(ctx, "prices.write");
  return read(ctx, async (tx) => ({
    suppliers: await tx.select({ id: suppliers.id, name: suppliers.name }).from(suppliers).where(isNull(suppliers.deletedAt)).orderBy(suppliers.name).limit(300),
    items: await tx.select({ id: priceItems.id, label: priceItems.label, unit: priceItems.unit, code: priceItems.code }).from(priceItems).where(eq(priceItems.active, 1)).orderBy(priceItems.label).limit(2000),
  }));
}
