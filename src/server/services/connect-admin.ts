import "server-only";
import { z } from "zod";
import sharp from "sharp";
import { and, eq, ne, sql } from "drizzle-orm";
import { withSystem } from "../db";
import { connectOffers, connectOrders, connectPhotos } from "../db/schema";
import { AVAILABILITY, PRODUCT_MAP, PRODUCTS, type Offer } from "@/lib/connect-catalog";
import type { PlatformAdmin } from "../auth/session";
import { AppError, notFound } from "../lib/errors";
import { parse, zDate, zText } from "./_base";
import { photoColumns, withOffer } from "./connect";
import { audit } from "./platform";

const offerInput = z.object({
  productKey: zText(60),
  seller: zText(80),
  url: z.url({ protocol: /^https$/ }).max(1000),
  priceCents: z.number().int().min(0).max(100_000_000).nullish(),
  vat: z.enum(["ttc", "ht"]).nullish(),
  availability: z.enum(Object.keys(AVAILABILITY) as [Offer["availability"], ...Offer["availability"][]]),
  partner: z.boolean(),
  hidden: z.boolean(),
  checkedOn: zDate,
});

/** Offres et demandes, toutes entreprises confondues : des nombres seulement, jamais qui a demandé. */
export async function adminOffers() {
  return withSystem(async (tx) => {
    const rows = new Map((await tx.select().from(connectOffers)).map((o) => [o.productKey, o]));
    const pics = new Map((await tx.select(photoColumns).from(connectPhotos)).map((r) => [r.key, r]));
    const wanted = new Map((await tx.select({ key: connectOrders.productKey, asked: sql<number>`sum(${connectOrders.quantity})::int`, bought: sql<number>`coalesce(sum(${connectOrders.quantity}) filter (where ${connectOrders.status} in ('ordered','received')), 0)::int` }).from(connectOrders).where(and(ne(connectOrders.status, "cancelled"), ne(connectOrders.status, "refused"))).groupBy(connectOrders.productKey)).map((r) => [r.key, r]));
    return PRODUCTS.map((p) => ({ ...withOffer(p, rows.get(p.key), pics.get(p.key)), ownPhoto: pics.has(p.key), hidden: rows.get(p.key)?.hidden ?? false, asked: wanted.get(p.key)?.asked ?? 0, bought: wanted.get(p.key)?.bought ?? 0 }));
  });
}

export async function saveOffer(admin: PlatformAdmin, input: z.input<typeof offerInput>) {
  const d = parse(offerInput, input);
  if (!PRODUCT_MAP.has(d.productKey)) throw notFound("Produit");
  await withSystem(async (tx) => {
    const values = { ...d, priceCents: d.priceCents ?? null, vat: d.vat ?? null, updatedAt: new Date() };
    await tx.insert(connectOffers).values(values).onConflictDoUpdate({ target: connectOffers.productKey, set: values });
    await audit(tx, admin, null, "platform.offer_saved", { productKey: d.productKey, seller: d.seller, partner: d.partner });
  });
}

const photoInput = z.object({ productKey: zText(60), credit: zText(160), allowed: z.literal(true, "Confirmez que nous avons le droit d'utiliser cette photo") });

/** Photo fournie par le fabricant ou le vendeur : réduite, sans ses données cachées (lieu, appareil), gardée en base. */
export async function savePhoto(admin: PlatformAdmin, input: { productKey: string; credit: string; allowed: boolean }, file: File) {
  const d = parse(photoInput, input as z.input<typeof photoInput>);
  if (!PRODUCT_MAP.has(d.productKey)) throw notFound("Produit");
  if (!file.size) throw new AppError("Choisissez une photo", "invalid");
  if (file.size > 4 * 1024 * 1024) throw new AppError("Photo trop lourde : 4 Mo au plus", "invalid");
  const data = await sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 50_000_000 }).rotate().resize(1000, 1000, { fit: "inside", withoutEnlargement: true }).webp({ quality: 84 }).toBuffer().catch(() => { throw new AppError("Ce fichier n'est pas une photo lisible (JPEG, PNG ou WebP)", "invalid"); });
  await withSystem(async (tx) => {
    const values = { productKey: d.productKey, credit: d.credit, data, updatedAt: new Date() };
    await tx.insert(connectPhotos).values(values).onConflictDoUpdate({ target: connectPhotos.productKey, set: values });
    await audit(tx, admin, null, "platform.photo_saved", { productKey: d.productKey, credit: d.credit });
  });
}

export async function removePhoto(admin: PlatformAdmin, productKey: string) {
  await withSystem(async (tx) => {
    await tx.delete(connectPhotos).where(eq(connectPhotos.productKey, productKey));
    await audit(tx, admin, null, "platform.photo_removed", { productKey });
  });
}

/** Image d'un produit du catalogue : la même pour tout le monde, sans donnée d'entreprise. */
export async function photoData(productKey: string) {
  return withSystem(async (tx) => (await tx.select({ data: connectPhotos.data }).from(connectPhotos).where(eq(connectPhotos.productKey, productKey)))[0]?.data ?? null);
}
