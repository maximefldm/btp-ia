import "server-only";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { withSystem, type Tx } from "../db";
import { connectSettings } from "../db/schema";
import type { PlatformAdmin } from "../auth/session";
import { AppError } from "../lib/errors";
import { inDays, OPENING_DAYS } from "../lib/trial";
import { paymentReady } from "./connect-shop";
import { audit } from "./platform";
import { appUrl, stripe } from "./subscription-billing";
import { parse, zOptText } from "./_base";
import { publisher } from "@/lib/publisher";

/** Ouverture d'une vente faite par BTP IA (abonnement, site web) : vendeur identifié, conditions de vente, Stripe et taux de TVA. */
export type Sale = "subscription" | "website";
export const saleSettings = async (tx: Tx, id: Sale) => (await tx.select().from(connectSettings).where(eq(connectSettings.id, id)))[0] ?? null;

const input = z.object({ salesOpen: z.boolean(), sellerName: zOptText(120), sellerSiret: z.string().transform((v) => v.replace(/\s/g, "")).pipe(z.string().regex(/^\d{14}$/, "14 chiffres")).nullish(), termsUrl: z.url({ protocol: /^https$/ }).max(500).nullish() });
export type SaleInput = z.input<typeof input>;

export async function saveSaleSettings(admin: PlatformAdmin, id: Sale, raw: SaleInput) {
  const d = parse(input, raw);
  if (d.salesOpen) {
    const p = publisher();
    const missing = [!(p.name && p.address && p.siret && p.email && p.phone && p.director) && "les mentions légales du site (LEGAL_* dans Vercel)", !d.sellerName && "le nom de la société", !d.sellerSiret && "le SIRET", !paymentReady() && "le compte Stripe (clé et webhook)"].filter(Boolean);
    if (missing.length) throw new AppError(`Avant d'ouvrir le paiement, il manque : ${missing.join(", ")}`, "invalid");
  }
  await withSystem(async (tx) => {
    const old = await saleSettings(tx, id);
    const taxRateId = old?.taxRateId ?? (d.salesOpen ? (await stripe().taxRates.create({ display_name: "TVA", percentage: 20, inclusive: false, country: "FR" })).id : null);
    const values = { salesOpen: d.salesOpen, sellerName: d.sellerName ?? null, sellerSiret: d.sellerSiret ?? null, termsUrl: d.termsUrl ?? null, taxRateId, updatedAt: new Date() };
    await tx.insert(connectSettings).values({ id, marginBp: 0, ...values }).onConflictDoUpdate({ target: connectSettings.id, set: values });
    if (id === "subscription" && d.salesOpen && !old?.salesOpen) await (await import("./trials")).graceTrials(tx, inDays(OPENING_DAYS));
    await audit(tx, admin, null, `platform.${id}_settings`, { salesOpen: d.salesOpen });
  });
}
export const loadSaleSettings = (id: Sale) => withSystem((tx) => saleSettings(tx, id));
/** Page des conditions de l'application, sauf autre lien choisi dans l'administration. */
export const termsLink = (s: { termsUrl: string | null } | null) => s?.termsUrl || `${appUrl()}/conditions`;
/** Vente ouverte, vue par une entreprise. */
export async function offerOf(id: Sale) {
  const s = await loadSaleSettings(id);
  return { open: !!s?.salesOpen && !!s.taxRateId && paymentReady(), termsUrl: termsLink(s), seller: s?.sellerName ?? null };
}
