import "server-only";
import { eq } from "drizzle-orm";
import { withSystem, type Tx } from "../db";
import { connectOffers, connectPhotos, connectSettings } from "../db/schema";
import { SUPPLIES, type Supply } from "../connect-supplies";
import { photoOf, PRODUCT_MAP, PRODUCTS, type Photo, type SalePrice, type ShopProduct } from "@/lib/connect-catalog";

/**
 * Prix de vente des appareils : prix d'achat hors taxes, plus la marge de BTP IA (D-044).
 * Ce fichier seul rapproche le catalogue du fournisseur. `ShopProduct` peut sortir vers un client, `Stocked` jamais.
 */
export const VAT_BP = 2000;
export type Settings = typeof connectSettings.$inferSelect;
const DEFAULTS: Settings = { id: "main", marginBp: 1500, salesOpen: false, sellerName: null, sellerSiret: null, sellerVat: null, termsUrl: null, taxRateId: null, contactEmail: null, updatedAt: new Date(0) };

export const paymentReady = () => !!process.env.STRIPE_SECRET_KEY && !!process.env.STRIPE_WEBHOOK_SECRET;
export const withVat = (htCents: number) => htCents + Math.round((htCents * VAT_BP) / 10_000);
/** Taxe non vérifiée : pas de prix d'achat sûr, donc pas de prix de vente. */
export const costHt = (s: Pick<Supply, "priceCents" | "vat">) => (s.priceCents == null || !s.vat ? null : s.vat === "ht" ? s.priceCents : Math.round((s.priceCents * 10_000) / (10_000 + VAT_BP)));
export function salePrice(cost: number | null, marginBp: number): SalePrice | null {
  if (cost == null) return null;
  const htCents = Math.round((cost * (10_000 + marginBp)) / 10_000);
  return { htCents, ttcCents: withVat(htCents) };
}

export async function settingsOf(tx: Tx): Promise<Settings> {
  return (await tx.select().from(connectSettings).where(eq(connectSettings.id, "main")))[0] ?? DEFAULTS;
}

export interface Stocked { shop: ShopProduct; supply: Supply; costHtCents: number | null; marginBp: number; ownPhoto: boolean }

/** Réservé au serveur : fournisseur, coût et marge compris. */
export async function stocked(tx: Tx, only?: string): Promise<{ settings: Settings; items: Stocked[] }> {
  const settings = await settingsOf(tx);
  const rows = new Map((await tx.select().from(connectOffers).where(only ? eq(connectOffers.productKey, only) : undefined)).map((o) => [o.productKey, o]));
  const photos = new Map((await tx.select({ key: connectPhotos.productKey, credit: connectPhotos.credit, at: connectPhotos.updatedAt }).from(connectPhotos).where(only ? eq(connectPhotos.productKey, only) : undefined)).map((r) => [r.key, r]));
  const items = (only ? [PRODUCT_MAP.get(only)].filter((p) => !!p) : PRODUCTS).map((p) => {
    const o = rows.get(p.key), ph = photos.get(p.key);
    const supply: Supply = o ? { seller: o.seller, url: o.url, priceCents: o.priceCents, vat: o.vat as Supply["vat"], availability: o.availability as Supply["availability"], checkedOn: o.checkedOn, resaleOk: o.resaleOk, marginBp: o.marginBp } : SUPPLIES[p.key];
    const cost = costHt(supply), marginBp = supply.marginBp ?? settings.marginBp;
    const photo: Photo | undefined = ph ? { src: `/api/connect/photos/${p.key}?v=${ph.at.getTime()}`, credit: ph.credit, source: null } : photoOf(p.key);
    return { shop: { ...p, photo, price: salePrice(cost, marginBp), availability: supply.availability, hidden: o?.hidden ?? false }, supply, costHtCents: cost, marginBp, ownPhoto: !!ph };
  });
  return { settings, items };
}

/** Le catalogue tel qu'une entreprise peut le voir. L'ordre ne dépend jamais de notre marge. */
export const shopProducts = async () => (await withSystem((tx) => stocked(tx))).items.map((i) => i.shop);
export const shopProduct = async (key: string) => (await withSystem((tx) => stocked(tx, key))).items[0]?.shop ?? null;
/** Vente ouverte, et par qui. */
export async function storefront() {
  const s = await withSystem(settingsOf);
  return { open: s.salesOpen && paymentReady(), termsUrl: s.termsUrl, sellerName: s.sellerName, sellerSiret: s.sellerSiret };
}
