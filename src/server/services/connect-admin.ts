import "server-only";
import { z } from "zod";
import { and, ne, sql } from "drizzle-orm";
import { withSystem } from "../db";
import { connectOffers, connectOrders } from "../db/schema";
import { AVAILABILITY, PRODUCT_MAP, PRODUCTS, type Offer } from "@/lib/connect-catalog";
import type { PlatformAdmin } from "../auth/session";
import { notFound } from "../lib/errors";
import { parse, zDate, zText } from "./_base";
import { withOffer } from "./connect";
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
    const wanted = new Map((await tx.select({ key: connectOrders.productKey, asked: sql<number>`sum(${connectOrders.quantity})::int`, bought: sql<number>`coalesce(sum(${connectOrders.quantity}) filter (where ${connectOrders.status} in ('ordered','received')), 0)::int` }).from(connectOrders).where(and(ne(connectOrders.status, "cancelled"), ne(connectOrders.status, "refused"))).groupBy(connectOrders.productKey)).map((r) => [r.key, r]));
    return PRODUCTS.map((p) => ({ ...withOffer(p, rows.get(p.key)), hidden: rows.get(p.key)?.hidden ?? false, asked: wanted.get(p.key)?.asked ?? 0, bought: wanted.get(p.key)?.bought ?? 0 }));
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
