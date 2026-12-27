import "server-only";
import type Stripe from "stripe";
import { z } from "zod";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { withSystem, type Tx } from "../db";
import { auditLogs, companies, connectOrders, connectSales, connectSettings, domainEvents, expenses, sites, subscriptions, users } from "../db/schema";
import { can, requirePerm, type Ctx } from "../permissions";
import type { PlatformAdmin } from "../auth/session";
import { AppError, notFound } from "../lib/errors";
import { euros } from "@/lib/format";
import { parse, today, zId, zOptText, zText } from "./_base";
import { getOrder, isWaiting } from "./connect";
import { paymentReady, settingsOf, stocked, withVat } from "./connect-shop";
import { audit } from "./platform";
import { appUrl, stripe } from "./subscription-billing";

/**
 * Vente des appareils par BTP IA (D-044) : l'entreprise paye BTP IA, puis une personne de BTP IA achète chez le
 * fournisseur, qui livre. Rien n'est acheté automatiquement, et rien avant d'être payé.
 * Le paiement reste fermé tant que l'administration ne l'a pas ouvert (société, conditions de vente, Stripe).
 */

/* ---------- Côté entreprise ---------- */

const payInput = z.object({
  id: zId,
  address: z.string().trim().min(10, "Adresse complète : rue, code postal, ville").max(300),
  phone: z.string().trim().min(6).max(30),
  terms: z.literal(true, "Acceptez les conditions de vente pour payer"),
});

/** Adresse proposée : celle du chantier, sinon celle de l'entreprise. */
export async function deliveryDefaults(ctx: Ctx, siteId: string | null) {
  return withSystem(async (tx) => {
    const [c] = await tx.select({ address: companies.address, phone: companies.phone }).from(companies).where(eq(companies.id, ctx.companyId));
    const [s] = siteId ? await tx.select({ address: sites.address, postalCode: sites.postalCode, city: sites.city }).from(sites).where(and(eq(sites.id, siteId), eq(sites.companyId, ctx.companyId))) : [];
    const site = s?.address ? [s.address, [s.postalCode, s.city].filter(Boolean).join(" ")].filter(Boolean).join(", ") : null;
    return { address: site ?? c?.address ?? "", phone: c?.phone ?? "" };
  });
}

/** Ouvre le paiement chez Stripe. Le prix est relu ici : c'est lui que la personne voit avant de donner sa carte. */
export async function payOrder(ctx: Ctx, input: z.input<typeof payInput>) {
  requirePerm(ctx, "purchasing.order");
  if (ctx.actor !== "user") throw new AppError("Seule une personne peut payer une commande", "forbidden");
  const d = parse(payInput, input);
  await getOrder(ctx, d.id);
  return withSystem(async (tx) => {
    const [o] = await tx.select().from(connectOrders).where(and(eq(connectOrders.id, d.id), eq(connectOrders.companyId, ctx.companyId))).for("update");
    if (!o) throw notFound("Commande");
    if (o.status !== "approved") throw new AppError("Cette commande a déjà avancé : rechargez la page", "conflict");
    const { settings, items: [item] } = await stocked(tx, o.productKey);
    if (!settings.salesOpen || !paymentReady() || !settings.taxRateId) throw new AppError("Le paiement n'est pas encore ouvert", "conflict");
    if (!item?.shop.price || !item.supply.resaleOk || item.shop.hidden || isWaiting(item.shop)) throw new AppError("Ce produit ne peut pas être payé pour l'instant : nous vérifions son prix et son stock", "conflict");
    if (o.checkoutId) {
      // Une seule page de paiement ouverte par commande : l'ancienne est fermée avant d'en créer une autre.
      const old = await stripe().checkout.sessions.retrieve(o.checkoutId);
      if (old.status === "complete") throw new AppError("Le paiement est déjà parti : rechargez la page dans un instant", "conflict");
      if (old.status === "open") await stripe().checkout.sessions.expire(o.checkoutId);
    }
    const [company] = await tx.select({ name: companies.name, legalName: companies.legalName }).from(companies).where(eq(companies.id, ctx.companyId));
    const [u] = await tx.select({ email: users.email }).from(users).where(eq(users.id, ctx.userId));
    const [sub] = await tx.select({ customer: subscriptions.providerCustomerId }).from(subscriptions).where(eq(subscriptions.companyId, ctx.companyId));
    const unit = item.shop.price.htCents, buyer = company.legalName || company.name;
    const session = await stripe().checkout.sessions.create({
      mode: "payment",
      allowed_payment_method_types: ["card"],
      client_reference_id: ctx.companyId,
      ...(sub?.customer ? { customer: sub.customer, customer_update: { name: "auto" as const, address: "auto" as const } } : { customer_email: u.email, customer_creation: "always" as const }),
      line_items: [{ quantity: o.quantity, tax_rates: [settings.taxRateId], price_data: { currency: "eur", unit_amount: unit, tax_behavior: "exclusive", product_data: { name: o.productName } } }],
      invoice_creation: { enabled: true },
      metadata: { kind: "connect", orderId: o.id, companyId: ctx.companyId, buyer: buyer.slice(0, 200), costHt: item.costHtCents == null ? "" : String(item.costHtCents * o.quantity), unitHt: String(unit) },
      tax_id_collection: { enabled: true },
      billing_address_collection: "required",
      locale: "fr",
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      success_url: `${appUrl()}/connect/orders/${o.id}?paiement=ok`,
      cancel_url: `${appUrl()}/connect/orders/${o.id}?paiement=annule`,
    });
    if (!session.url) throw new AppError("Page de paiement indisponible", "invalid");
    await tx.update(connectOrders).set({ checkoutId: session.id, unitHtCents: unit, deliveryAddress: d.address, deliveryPhone: d.phone, updatedAt: new Date() }).where(eq(connectOrders.id, o.id));
    await tx.insert(auditLogs).values({ companyId: ctx.companyId, userId: ctx.userId, actor: "user", action: "connect.payment_opened", entityType: "connect_order", entityId: o.id, data: { unitHtCents: unit, quantity: o.quantity, terms: settings.termsUrl } });
    return session.url;
  });
}

/** Commande annulée : sa page de paiement est fermée. Si le paiement est déjà parti, il ressort « à rembourser ». */
export async function closeCheckout(checkoutId: string) {
  if (paymentReady()) await stripe().checkout.sessions.expire(checkoutId).catch(() => {});
}

/** Paiement confirmé par Stripe (webhook signé, traité une seule fois). */
export async function applyOrderPayment(tx: Tx, cs: Stripe.Checkout.Session) {
  const m = cs.metadata ?? {};
  if (m.kind !== "connect" || cs.payment_status !== "paid" || !zId.safeParse(m.orderId).success) return null;
  const [o] = await tx.select().from(connectOrders).where(eq(connectOrders.id, m.orderId)).for("update");
  // Commande annulée entre-temps, supprimée ou déjà payée : l'argent est rendu, on n'achète rien.
  const good = !!o && o.status === "approved" && o.checkoutId === cs.id;
  const { items: [item] } = o ? await stocked(tx, o.productKey) : { items: [] };
  const soldHt = o ? Number(m.unitHt) * o.quantity : 0;
  await tx.insert(connectSales).values({
    checkoutId: cs.id, orderId: m.orderId, buyer: m.buyer || "Entreprise supprimée", productKey: o?.productKey ?? "", productName: o?.productName ?? "Commande supprimée", quantity: o?.quantity ?? 0,
    soldHtCents: soldHt, paidTtcCents: cs.amount_total ?? 0, paymentIntent: typeof cs.payment_intent === "string" ? cs.payment_intent : (cs.payment_intent?.id ?? null),
    seller: item?.supply.seller ?? null, expectedHtCents: m.costHt ? Number(m.costHt) : null, refundDue: !good,
  }).onConflictDoNothing();
  if (!good) return o?.companyId ?? null;
  const [e] = await tx.insert(expenses).values({ companyId: o.companyId, siteId: o.siteId, category: "equipment", label: `${o.productName}${o.quantity > 1 ? ` × ${o.quantity}` : ""}`, amountHtCents: soldHt, vatCents: Math.max(0, (cs.amount_total ?? withVat(soldHt)) - soldHt), spentOn: today(), notes: "BTP IA Connect" }).returning({ id: expenses.id });
  await tx.update(connectOrders).set({ status: "paid", paidAt: new Date(), paidHtCents: soldHt, expenseId: e.id, updatedAt: new Date() }).where(eq(connectOrders.id, o.id));
  await emit(tx, o, "paid");
  await emit(tx, o, "expense.created", { siteId: o.siteId, amountHtCents: soldHt, label: o.productName }, e.id);
  return o.companyId;
}

type Order = typeof connectOrders.$inferSelect;
const emit = (tx: Tx, o: Order, type: string, payload?: Record<string, unknown>, entityId?: string) =>
  tx.insert(domainEvents).values({ companyId: o.companyId, type: type.includes(".") ? type : `connect.order_${type}`, entityType: payload ? "expense" : "connect_order", entityId: entityId ?? o.id, actorKind: "system", payload: payload ?? { name: o.productName, quantity: o.quantity, siteId: o.siteId, requestedBy: o.requestedBy } });

/** Prévient les administrateurs de la plateforme qu'un appareil est à acheter. Sans service d'email, la page d'administration suffit. */
export async function tellAdmins(checkoutId: string) {
  const { sale, to } = await withSystem(async (tx) => ({
    sale: (await tx.select().from(connectSales).where(eq(connectSales.checkoutId, checkoutId)))[0],
    to: await tx.select({ email: users.email }).from(users).where(eq(users.isPlatformAdmin, true)),
  }));
  if (!sale) return;
  const { sendEmail } = await import("../integrations/email");
  const what = `${sale.productName}${sale.quantity > 1 ? ` × ${sale.quantity}` : ""}`;
  for (const { email } of to) await sendEmail({ to: email, subject: sale.refundDue ? `À rembourser : ${what}` : `À acheter : ${what}`, text: `${sale.refundDue ? "Ce paiement ne correspond à aucune commande en attente. Remboursez-le." : `${sale.buyer} a payé ${euros(sale.soldHtCents)} HT. Achetez l'appareil chez le fournisseur.`}\n\n${appUrl()}/admin/connect/sales` }).catch(() => {});
}

/* ---------- Administration de la plateforme ---------- */

export async function adminSales() {
  return withSystem(async (tx) =>
    tx.select({ s: connectSales, status: connectOrders.status, address: connectOrders.deliveryAddress, phone: connectOrders.deliveryPhone, tracking: connectOrders.tracking }).from(connectSales).leftJoin(connectOrders, eq(connectOrders.id, connectSales.orderId)).orderBy(desc(connectSales.paidAt)).limit(200),
  );
}
export const salesToDo = () => withSystem(async (tx) => (await tx.select({ n: sql<number>`count(*)::int` }).from(connectSales).where(and(isNull(connectSales.boughtAt), isNull(connectSales.refundedAt))))[0].n);

async function lockSale(tx: Tx, checkoutId: string) {
  const [s] = await tx.select().from(connectSales).where(eq(connectSales.checkoutId, checkoutId)).for("update");
  if (!s) throw notFound("Vente");
  if (s.refundedAt) throw new AppError("Cette vente est déjà remboursée", "conflict");
  const [o] = await tx.select().from(connectOrders).where(eq(connectOrders.id, s.orderId)).for("update");
  return { s, o: o as Order | undefined };
}

const boughtInput = z.object({ checkoutId: zText(200), boughtHtCents: z.number().int().min(0).max(100_000_000).nullish(), supplierRef: zOptText(120), tracking: zOptText(300) });
/** L'administration a acheté l'appareil chez le fournisseur, ou complète le suivi. */
export async function markBought(admin: PlatformAdmin, input: z.input<typeof boughtInput>) {
  const d = parse(boughtInput, input);
  await withSystem(async (tx) => {
    const { s, o } = await lockSale(tx, d.checkoutId);
    if (s.refundDue) throw new AppError("Ce paiement est à rembourser : n'achetez rien", "conflict");
    if (!o || !["paid", "ordered", "received"].includes(o.status)) throw new AppError("Cette commande ne peut plus être achetée", "conflict");
    if (!s.boughtAt && d.boughtHtCents == null) throw new AppError("Indiquez le prix payé au fournisseur, hors taxes", "invalid");
    await tx.update(connectSales).set({ boughtAt: s.boughtAt ?? new Date(), boughtHtCents: d.boughtHtCents ?? s.boughtHtCents, supplierRef: d.supplierRef }).where(eq(connectSales.checkoutId, s.checkoutId));
    await tx.update(connectOrders).set({ tracking: d.tracking, updatedAt: new Date(), ...(o.status === "paid" ? { status: "ordered", orderedAt: new Date() } : {}) }).where(eq(connectOrders.id, o.id));
    if (o.status === "paid") await emit(tx, o, "ordered");
    // Journal lu et exporté par l'entreprise : jamais notre prix d'achat ici, il est dans connect_sales.
    await audit(tx, admin, o.companyId, "platform.connect_bought", { product: s.productKey }, { type: "connect_order", id: o.id });
  });
  kick();
}

/** Rend tout l'argent par Stripe, puis annule la commande et sa dépense. */
export async function refundSale(admin: PlatformAdmin, checkoutId: string, confirmed: boolean) {
  if (!confirmed) throw new AppError("Cochez la case pour confirmer le remboursement", "invalid");
  await withSystem(async (tx) => {
    const { s, o } = await lockSale(tx, checkoutId);
    if (!s.paymentIntent) throw new AppError("Paiement introuvable : remboursez-le depuis Stripe", "invalid");
    await stripe().refunds.create({ payment_intent: s.paymentIntent }, { idempotencyKey: `connect-refund-${s.checkoutId}` });
    await tx.update(connectSales).set({ refundedAt: new Date() }).where(eq(connectSales.checkoutId, s.checkoutId));
    if (o && !s.refundDue) {
      if (o.expenseId) await tx.delete(expenses).where(and(eq(expenses.id, o.expenseId), eq(expenses.companyId, o.companyId)));
      await tx.update(connectOrders).set({ status: "refunded", expenseId: null, updatedAt: new Date() }).where(eq(connectOrders.id, o.id));
      await emit(tx, o, "refunded");
    }
    await audit(tx, admin, o?.companyId ?? null, "platform.connect_refunded", { product: s.productKey, paidTtcCents: s.paidTtcCents }, { type: "connect_order", id: s.orderId });
  });
  kick();
}
const kick = () => void import("../events/processor").then((m) => m.kickEventProcessor());

const settingsInput = z.object({
  marginBp: z.number().int().min(0, "La marge ne peut pas être négative").max(10_000),
  salesOpen: z.boolean(),
  sellerName: zOptText(120),
  sellerSiret: z.string().transform((v) => v.replace(/\s/g, "")).pipe(z.string().regex(/^\d{14}$/, "14 chiffres")).nullish(),
  sellerVat: zOptText(20),
  termsUrl: z.url({ protocol: /^https$/ }).max(500).nullish(),
});
/** Marge générale et ouverture du paiement. On n'ouvre pas la vente sans vendeur identifié, conditions de vente et Stripe. */
export async function saveSettings(admin: PlatformAdmin, input: z.input<typeof settingsInput>) {
  const d = parse(settingsInput, input);
  if (d.salesOpen) {
    const missing = [!d.sellerName && "le nom de la société", !d.sellerSiret && "le SIRET", !d.termsUrl && "le lien des conditions de vente", !paymentReady() && "le compte Stripe (clé et webhook)"].filter(Boolean);
    if (missing.length) throw new AppError(`Avant d'ouvrir le paiement, il manque : ${missing.join(", ")}`, "invalid");
  }
  await withSystem(async (tx) => {
    const old = await settingsOf(tx);
    const taxRateId = old.taxRateId ?? (d.salesOpen ? (await stripe().taxRates.create({ display_name: "TVA", percentage: 20, inclusive: false, country: "FR" })).id : null);
    const values = { marginBp: d.marginBp, salesOpen: d.salesOpen, sellerName: d.sellerName ?? null, sellerSiret: d.sellerSiret ?? null, sellerVat: d.sellerVat ?? null, termsUrl: d.termsUrl ?? null, taxRateId, updatedAt: new Date() };
    await tx.insert(connectSettings).values({ id: "main", ...values }).onConflictDoUpdate({ target: connectSettings.id, set: values });
    await audit(tx, admin, null, "platform.connect_settings", { marginBp: d.marginBp, salesOpen: d.salesOpen });
  });
}
export const loadSettings = () => withSystem(settingsOf);
export const canPay = (ctx: Ctx) => can(ctx, "purchasing.order");
