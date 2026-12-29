import "server-only";
import { isTestCompany } from "../lib/testers";
import Stripe from "stripe";
import { and, eq } from "drizzle-orm";
import { withSystem, type Tx } from "../db";
import { auditLogs, billingEvents, companies, memberships, plans, subscriptions, users } from "../db/schema";
import { notify } from "../events/processor";
import { AppError, forbidden, notFound } from "../lib/errors";
import type { Ctx } from "../permissions";

/**
 * Abonnement BTP IA payé en ligne (Stripe Checkout + portail client Stripe).
 * Aucune donnée de carte ne transite par BTP IA. Le statut fait foi après réception du webhook signé.
 * Variables : STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, APP_URL.
 */
export const onlinePaymentConfigured = () => !!process.env.STRIPE_SECRET_KEY;

let client: Stripe | null = null;
export function stripe() {
  if (!process.env.STRIPE_SECRET_KEY) throw new AppError("Le paiement en ligne n'est pas configuré", "invalid");
  return (client ??= new Stripe(process.env.STRIPE_SECRET_KEY));
}
export const appUrl = () => (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");

function requireOwner(ctx: Ctx) {
  if (ctx.role !== "owner") throw forbidden("Seul le patron gère l'abonnement");
}

export async function billingOverview(ctx: Ctx) {
  requireOwner(ctx);
  return withSystem(async (tx) => {
    const [sub] = await tx.select({ s: subscriptions, plan: plans }).from(subscriptions).leftJoin(plans, eq(plans.id, subscriptions.planId)).where(eq(subscriptions.companyId, ctx.companyId));
    const available = await tx.select().from(plans).where(eq(plans.active, true)).orderBy(plans.priceMonthlyCents);
    return { subscription: sub?.s ?? null, plan: sub?.plan ?? null, plans: available, online: onlinePaymentConfigured() };
  });
}

/** Ouvre une session de paiement Stripe pour la formule choisie ; renvoie l'URL de redirection. */
export async function startCheckout(ctx: Ctx, planId: string) {
  requireOwner(ctx);
  if (await isTestCompany(ctx.companyId)) throw new AppError("Compte de test : aucun paiement possible", "invalid");
  const { plan, sub, company, email } = await withSystem(async (tx) => {
    const [plan] = await tx.select().from(plans).where(and(eq(plans.id, planId), eq(plans.active, true)));
    if (!plan) throw notFound("Formule");
    const [sub] = await tx.select().from(subscriptions).where(eq(subscriptions.companyId, ctx.companyId));
    const [company] = await tx.select({ name: companies.name, legalName: companies.legalName }).from(companies).where(eq(companies.id, ctx.companyId));
    const [u] = await tx.select({ email: users.email }).from(users).where(eq(users.id, ctx.userId));
    return { plan, sub, company, email: u.email };
  });
  if (plan.priceMonthlyCents <= 0) throw new AppError("Cette formule est gratuite : aucun paiement nécessaire", "invalid");
  if (sub?.providerSubscriptionId && ["active", "trialing", "past_due"].includes(sub.status)) {
    throw new AppError("Un abonnement en ligne est déjà actif : changez de formule depuis « Gérer mon abonnement »", "conflict");
  }
  const session = await stripe().checkout.sessions.create({
    mode: "subscription",
    client_reference_id: ctx.companyId,
    ...(sub?.providerCustomerId ? { customer: sub.providerCustomerId } : { customer_email: email }),
    line_items: [{ quantity: 1, price_data: { currency: "eur", unit_amount: plan.priceMonthlyCents, recurring: { interval: "month" }, product_data: { name: `BTP IA ${plan.name}` } } }],
    subscription_data: { metadata: { companyId: ctx.companyId, planId: plan.id } },
    metadata: { companyId: ctx.companyId, planId: plan.id, company: company.legalName || company.name },
    tax_id_collection: { enabled: true },
    billing_address_collection: "required",
    locale: "fr",
    success_url: `${appUrl()}/settings/billing?paiement=ok`,
    cancel_url: `${appUrl()}/settings/billing?paiement=annule`,
  });
  if (!session.url) throw new AppError("Session de paiement indisponible", "invalid");
  return session.url;
}

/** Portail Stripe : carte, factures, changement ou résiliation. */
export async function openBillingPortal(ctx: Ctx) {
  requireOwner(ctx);
  const [sub] = await withSystem((tx) => tx.select().from(subscriptions).where(eq(subscriptions.companyId, ctx.companyId)));
  if (!sub?.providerCustomerId) throw new AppError("Aucun abonnement payé en ligne pour le moment", "invalid");
  const s = await stripe().billingPortal.sessions.create({ customer: sub.providerCustomerId, return_url: `${appUrl()}/settings/billing`, locale: "fr" });
  return s.url;
}

const STATUS: Record<string, string> = { active: "active", trialing: "trialing", past_due: "past_due", unpaid: "past_due", incomplete: "past_due", canceled: "cancelled", incomplete_expired: "cancelled", paused: "past_due" };

/** Fin de période : sur l'abonnement (anciennes versions d'API) ou sur ses lignes (versions récentes). */
function periodEnd(s: Stripe.Subscription): Date | null {
  const raw = s as unknown as { current_period_end?: number; items?: { data?: { current_period_end?: number }[] } };
  const t = raw.current_period_end ?? raw.items?.data?.map((i) => i.current_period_end ?? 0).reduce((a, b) => Math.max(a, b), 0);
  return t ? new Date(t * 1000) : null;
}

async function ownerIds(tx: Tx, companyId: string) {
  return (await tx.select({ u: memberships.userId }).from(memberships).where(and(eq(memberships.companyId, companyId), eq(memberships.role, "owner"), eq(memberships.status, "active")))).map((r) => r.u);
}

async function applySubscription(tx: Tx, s: Stripe.Subscription, companyHint?: string | null) {
  const companyId = s.metadata?.companyId || companyHint;
  if (!companyId) return null;
  const [company] = await tx.select({ id: companies.id }).from(companies).where(eq(companies.id, companyId));
  if (!company) return null;
  const metaPlan = s.metadata?.planId;
  const [existing] = await tx.select().from(subscriptions).where(eq(subscriptions.companyId, companyId));
  const planId = (metaPlan && (await tx.select({ id: plans.id }).from(plans).where(eq(plans.id, metaPlan)))[0]?.id) || existing?.planId;
  if (!planId) return null;
  const status = STATUS[s.status] ?? "past_due";
  const values = {
    planId,
    status,
    currentPeriodEnd: periodEnd(s),
    providerCustomerId: typeof s.customer === "string" ? s.customer : s.customer.id,
    providerSubscriptionId: s.id,
    cancelAtPeriodEnd: !!s.cancel_at_period_end,
    updatedAt: new Date(),
  };
  await tx.insert(subscriptions).values({ companyId, ...values }).onConflictDoUpdate({ target: subscriptions.companyId, set: values });
  await tx.update(companies).set({ planId }).where(eq(companies.id, companyId));
  await tx.insert(auditLogs).values({ companyId, actor: "system", action: "billing.subscription_synced", entityType: "subscription", data: { status, planId, provider: "stripe", subscription: s.id } });
  return { companyId, status, previous: existing?.status ?? null };
}

/**
 * Webhook Stripe : signature vérifiée sur le corps brut, chaque événement traité une seule fois.
 * Renvoie le type traité (ou « ignored »).
 */
export async function handleStripeWebhook(rawBody: string, signature: string | null) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) throw new AppError("Webhook non configuré", "invalid");
  if (!signature) throw new AppError("Signature manquante", "forbidden");
  let event: Stripe.Event;
  try {
    event = Stripe.webhooks.constructEvent(rawBody, signature, secret);
  } catch {
    throw new AppError("Signature invalide", "forbidden");
  }
  let sold: string | null = null, website: string | null = null;
  const handled = await withSystem(async (tx) => {
    const inserted = await tx.insert(billingEvents).values({ providerEventId: event.id, type: event.type }).onConflictDoNothing().returning({ id: billingEvents.id });
    if (!inserted.length) return "duplicate";
    let companyId: string | null = null;
    switch (event.type) {
      case "checkout.session.completed":
      // Moyens de paiement confirmés plus tard (prélèvement) : ventes d'appareils seulement.
      case "checkout.session.async_payment_succeeded": {
        const cs = event.data.object;
        const subId = typeof cs.subscription === "string" ? cs.subscription : cs.subscription?.id;
        if (cs.mode === "subscription" && subId) {
          const s = await stripe().subscriptions.retrieve(subId);
          companyId = (await applySubscription(tx, s, cs.client_reference_id))?.companyId ?? null;
        } else if (cs.mode === "payment" && cs.metadata?.kind === "connect") {
          companyId = await (await import("./connect-sales")).applyOrderPayment(tx, cs);
          sold = cs.id;
        } else if (cs.mode === "payment" && cs.metadata?.kind === "website") {
          const r = await (await import("./websites")).applyWebsitePayment(tx, cs);
          companyId = r?.companyId ?? null;
          website = r?.tell ?? null;
        }
        break;
      }
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted": {
        const r = await applySubscription(tx, event.data.object);
        companyId = r?.companyId ?? null;
        if (r && r.status === "cancelled" && r.previous !== "cancelled") {
          await notify(tx, r.companyId, await ownerIds(tx, r.companyId), { type: "billing.cancelled", title: "Abonnement BTP IA résilié", body: "Vos données restent accessibles en lecture. Réabonnez-vous depuis Paramètres → Abonnement.", link: "/settings/billing", priority: 1 });
        }
        break;
      }
      case "invoice.payment_failed": {
        const inv = event.data.object as unknown as { subscription?: string | { id: string } | null; parent?: { subscription_details?: { subscription?: string | { id: string } } } };
        const ref = inv.parent?.subscription_details?.subscription ?? inv.subscription;
        const subId = typeof ref === "string" ? ref : ref?.id;
        if (subId) {
          const [row] = await tx.select().from(subscriptions).where(eq(subscriptions.providerSubscriptionId, subId));
          if (row) {
            companyId = row.companyId;
            await tx.update(subscriptions).set({ status: "past_due", updatedAt: new Date() }).where(eq(subscriptions.id, row.id));
            await notify(tx, row.companyId, await ownerIds(tx, row.companyId), { type: "billing.payment_failed", title: "Échec du paiement de l'abonnement", body: "Mettez à jour votre moyen de paiement pour éviter la suspension.", link: "/settings/billing", priority: 1 });
          }
        }
        break;
      }
      default:
        return "ignored";
    }
    if (companyId) await tx.update(billingEvents).set({ companyId }).where(eq(billingEvents.providerEventId, event.id));
    return event.type;
  });
  if (website) await (await import("./websites")).tellWebsiteSale(website);
  if (sold) {
    await (await import("./connect-sales")).tellAdmins(sold);
    void import("../events/processor").then((m) => m.kickEventProcessor());
  }
  return handled;
}
