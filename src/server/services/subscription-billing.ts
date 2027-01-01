import "server-only";
import { isTestCompany } from "../lib/testers";
import Stripe from "stripe";
import { and, eq, sql } from "drizzle-orm";
import { withSystem, type Tx } from "../db";
import { auditLogs, billingEvents, companies, memberships, plans, subscriptions, users } from "../db/schema";
import { sendEmail } from "../integrations/email";
import { AppError, forbidden, notFound } from "../lib/errors";
import { inDays } from "../lib/trial";
import type { Ctx } from "../permissions";
import { acceptTerms } from "./terms";

/**
 * Abonnement BTP IA payé en ligne (Stripe Checkout + portail client Stripe), par carte ou prélèvement sur IBAN.
 * Il se prend sur le site, jamais dans l'application des magasins. Prix hors taxes, TVA ajoutée au paiement.
 * Aucune donnée de carte ne transite par BTP IA. Le statut fait foi après réception du webhook signé.
 * Variables : STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, APP_URL.
 */
let client: Stripe | null = null;
export function stripe() {
  if (!process.env.STRIPE_SECRET_KEY) throw new AppError("Le paiement en ligne n'est pas configuré", "invalid");
  return (client ??= new Stripe(process.env.STRIPE_SECRET_KEY));
}
export const appUrl = () => (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");

const billingPage = (ctx: Ctx) => `${appUrl()}${ctx.locked ? "/essai-termine" : "/settings/billing"}`;

function requireOwner(ctx: Ctx) {
  if (ctx.role !== "owner") throw forbidden("Seul le patron gère l'abonnement");
}

export async function billingOverview(ctx: Ctx) {
  requireOwner(ctx);
  const offer = await (await import("./sale-settings")).offerOf("subscription");
  return withSystem(async (tx) => {
    const [sub] = await tx.select({ s: subscriptions, plan: plans }).from(subscriptions).leftJoin(plans, eq(plans.id, subscriptions.planId)).where(eq(subscriptions.companyId, ctx.companyId));
    const available = await tx.select().from(plans).where(eq(plans.active, true)).orderBy(plans.priceMonthlyCents);
    return { subscription: sub?.s ?? null, plan: sub?.plan ?? null, plans: available, offer };
  });
}

const ONLINE = ["active", "trialing", "past_due"];
/** Formule vendue en ligne : ni gratuite, ni sur devis. */
export const sellable = (p: { priceMonthlyCents: number; features: Record<string, boolean> }) => p.priceMonthlyCents > 0 && !p.features.quote;

async function chosenPlan(ctx: Ctx, planId: string) {
  requireOwner(ctx);
  if (ctx.actor !== "user") throw forbidden("Seule une personne peut payer l'abonnement");
  if (await isTestCompany(ctx.companyId)) throw new AppError("Compte de test : aucun paiement possible", "invalid");
  const { saleSettings, termsLink } = await import("./sale-settings");
  return withSystem(async (tx) => {
    const [plan] = await tx.select().from(plans).where(and(eq(plans.id, planId), eq(plans.active, true)));
    if (!plan) throw notFound("Formule");
    if (!sellable(plan)) throw new AppError(plan.features.quote ? "Cette formule est sur devis : écrivez au support" : "Cette formule est gratuite : aucun paiement nécessaire", "invalid");
    const sale = await saleSettings(tx, "subscription");
    if (!sale?.salesOpen || !sale.taxRateId || !process.env.STRIPE_WEBHOOK_SECRET) throw new AppError("Le paiement n'est pas encore ouvert", "conflict");
    const [sub] = await tx.select().from(subscriptions).where(eq(subscriptions.companyId, ctx.companyId));
    return { plan, sub, taxRateId: sale.taxRateId, termsUrl: termsLink(sale) };
  });
}

/** Un produit Stripe par formule, au même identifiant : il porte le nom écrit sur la facture. */
async function productOf(plan: { id: string; name: string }) {
  const id = `btpia_${plan.id}`, name = `BTP IA ${plan.name}`;
  try {
    const p = await stripe().products.retrieve(id);
    if (p.name !== name) await stripe().products.update(id, { name });
  } catch (e) {
    if ((e as { code?: string }).code !== "resource_missing") throw e;
    await stripe().products.create({ id, name });
  }
  return id;
}

/** Ouvre une session de paiement Stripe pour la formule choisie ; renvoie l'URL de redirection. */
export async function startCheckout(ctx: Ctx, planId: string, terms: boolean) {
  const { plan, sub, taxRateId, termsUrl } = await chosenPlan(ctx, planId);
  if (!terms) throw new AppError("Acceptez les conditions de vente pour payer", "invalid");
  if (sub?.providerSubscriptionId && ONLINE.includes(sub.status)) throw new AppError("Un abonnement est déjà actif : utilisez « Passer à cette formule »", "conflict");
  const [who] = await withSystem((tx) => tx.select({ email: users.email }).from(users).where(eq(users.id, ctx.userId)));
  // Paiement tapé dans un autre onglet, pas encore annoncé par Stripe : ne pas ouvrir un second abonnement.
  if (sub?.providerCustomerId) {
    const live = await stripe().subscriptions.list({ customer: sub.providerCustomerId, status: "all", limit: 20 });
    if (live.data.some((s) => ONLINE.includes(s.status) && s.metadata.companyId === ctx.companyId)) throw new AppError("Votre paiement est déjà parti : rechargez la page dans un instant", "conflict");
  }
  const product = await productOf(plan), page = billingPage(ctx);
  const session = await stripe().checkout.sessions.create({
    mode: "subscription",
    allowed_payment_method_types: ["card", "sepa_debit"],
    client_reference_id: ctx.companyId,
    ...(sub?.providerCustomerId ? { customer: sub.providerCustomerId, customer_update: { name: "auto" as const, address: "auto" as const } } : { customer_email: who.email }),
    line_items: [{ quantity: 1, tax_rates: [taxRateId], price_data: { currency: "eur", unit_amount: plan.priceMonthlyCents, tax_behavior: "exclusive", recurring: { interval: "month" }, product } }],
    // Abonnement pris avant la fin de l'essai : les jours gratuits restants sont gardés (Stripe demande au moins 48 h).
    subscription_data: { metadata: { companyId: ctx.companyId, planId: plan.id }, ...(ctx.trialEndsAt && ctx.trialEndsAt > inDays(2.1) && { trial_end: Math.floor(ctx.trialEndsAt.getTime() / 1000) }) },
    metadata: { kind: "subscription", companyId: ctx.companyId, planId: plan.id },
    tax_id_collection: { enabled: true },
    billing_address_collection: "required",
    locale: "fr",
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    success_url: `${page}?paiement=ok`,
    cancel_url: `${page}?paiement=annule`,
  });
  if (!session.url) throw new AppError("Page de paiement indisponible", "invalid");
  await withSystem(async (tx) => {
    await acceptTerms(tx, { companyId: ctx.companyId, userId: ctx.userId, context: "subscription" });
    await tx.insert(auditLogs).values({ companyId: ctx.companyId, userId: ctx.userId, actor: "user", action: "billing.payment_opened", entityType: "subscription", data: { planId: plan.id, htCents: plan.priceMonthlyCents, terms: termsUrl } });
  });
  return session.url;
}

/** Changement de formule sur un abonnement en cours, compté au jour près. */
export async function changePlan(ctx: Ctx, planId: string) {
  const { plan, sub, taxRateId } = await chosenPlan(ctx, planId);
  if (!sub?.providerSubscriptionId || !["active", "trialing"].includes(sub.status)) throw new AppError(sub?.status === "past_due" ? "Réglez d'abord le paiement en attente depuis « Gérer mon abonnement »" : "Aucun abonnement en cours", "conflict");
  if (sub.planId === plan.id) throw new AppError("C'est déjà votre formule", "conflict");
  const s = await stripe().subscriptions.retrieve(sub.providerSubscriptionId);
  const item = s.items.data[0];
  const up = plan.priceMonthlyCents > (item.price.unit_amount ?? 0);
  const next = await stripe().subscriptions.update(s.id, {
    items: [{ id: item.id, tax_rates: [taxRateId], price_data: { currency: "eur", unit_amount: plan.priceMonthlyCents, tax_behavior: "exclusive", recurring: { interval: "month" }, product: await productOf(plan) } }],
    metadata: { companyId: ctx.companyId, planId: plan.id },
    // Plus cher : la différence est débitée maintenant, et rien ne change si la carte refuse. Moins cher : déduite de la prochaine facture.
    ...(up ? { proration_behavior: "always_invoice" as const, payment_behavior: "error_if_incomplete" as const } : { proration_behavior: "create_prorations" as const }),
  }).catch((e: { type?: string }) => {
    if (e.type === "StripeCardError") throw new AppError("La banque a refusé le paiement : rien n'a changé. Changez de carte dans « Gérer mon abonnement »", "invalid");
    throw e;
  });
  await withSystem((tx) => applySubscription(tx, next, ctx.companyId));
  return plan.name;
}

/** État relu pendant la vérification qui suit le paiement. */
export async function subscriptionStatus(ctx: Ctx) {
  requireOwner(ctx);
  const [s] = await withSystem((tx) => tx.select({ status: subscriptions.status, online: subscriptions.providerSubscriptionId }).from(subscriptions).where(eq(subscriptions.companyId, ctx.companyId)));
  return s?.online ? s.status : null;
}

/** Portail Stripe : carte, factures, changement ou résiliation. */
export async function openBillingPortal(ctx: Ctx) {
  requireOwner(ctx);
  const [sub] = await withSystem((tx) => tx.select().from(subscriptions).where(eq(subscriptions.companyId, ctx.companyId)));
  if (!sub?.providerCustomerId) throw new AppError("Aucun abonnement payé en ligne pour le moment", "invalid");
  const s = await stripe().billingPortal.sessions.create({ customer: sub.providerCustomerId, return_url: billingPage(ctx), locale: "fr" });
  return s.url;
}

const STATUS: Record<string, string> = { active: "active", trialing: "trialing", past_due: "past_due", unpaid: "past_due", incomplete: "past_due", canceled: "cancelled", incomplete_expired: "cancelled", paused: "past_due" };

/** Fin de période : sur l'abonnement (anciennes versions d'API) ou sur ses lignes (versions récentes). */
function periodEnd(s: Stripe.Subscription): Date | null {
  const raw = s as unknown as { current_period_end?: number; items?: { data?: { current_period_end?: number }[] } };
  const t = raw.current_period_end ?? raw.items?.data?.map((i) => i.current_period_end ?? 0).reduce((a, b) => Math.max(a, b), 0);
  return t ? new Date(t * 1000) : null;
}

/** Essai et abonnement : le patron est prévenu par email seulement. Les notifications s'affichent aussi dans l'application des magasins, où rien ne doit en parler (D-046). */
export async function mailOwners(companyId: string, subject: string, text: string) {
  const owners = await withSystem((tx) => tx.select({ name: users.name, email: users.email }).from(memberships).innerJoin(users, eq(users.id, memberships.userId)).where(and(eq(memberships.companyId, companyId), eq(memberships.role, "owner"), eq(memberships.status, "active"))));
  for (const o of owners) await sendEmail({ to: o.email, onBehalfOf: companyId, subject, text: `Bonjour ${o.name},\n\n${text}\n\nL'équipe BTP IA` }).catch((e) => console.error("[abonnement]", companyId, e));
}

async function applySubscription(tx: Tx, s: Stripe.Subscription, companyHint?: string | null) {
  const companyId = s.metadata?.companyId || companyHint;
  if (!companyId) return null;
  const [company] = await tx.select({ id: companies.id }).from(companies).where(eq(companies.id, companyId));
  if (!company) return null;
  if (s.status === "incomplete") return null; // premier paiement pas encore passé : aucun accès
  const metaPlan = s.metadata?.planId;
  const [existing] = await tx.select().from(subscriptions).where(eq(subscriptions.companyId, companyId));
  // Fin annoncée en retard d'un ancien abonnement : elle ne coupe pas le nouveau.
  if (existing?.providerSubscriptionId && existing.providerSubscriptionId !== s.id && ONLINE.includes(existing.status) && !ONLINE.includes(s.status)) return null;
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
  // Résilié : l'accès s'arrête comme à la fin d'un essai.
  await tx.update(companies).set({ planId, ...(status === "cancelled" && { trialEndsAt: sql`coalesce(${companies.trialEndsAt}, now())`, trialNotice: 0 }) }).where(eq(companies.id, companyId));
  await tx.insert(auditLogs).values({ companyId, actor: "system", action: "billing.subscription_synced", entityType: "subscription", data: { status, planId, provider: "stripe", subscription: s.id } });
  return { companyId, status, previous: existing?.status ?? null };
}

/**
 * Webhook Stripe : signature vérifiée sur le corps brut, chaque événement traité une seule fois.
 * Renvoie le type traité (ou « ignored »).
 */
export async function handleStripeWebhook(rawBody: string, signature: string | null) {
  const { STRIPE_WEBHOOK_SECRET: own, STRIPE_CONNECT_WEBHOOK_SECRET: linked } = process.env;
  if (!own && !linked) throw new AppError("Webhook non configuré", "invalid");
  if (!signature) throw new AppError("Signature manquante", "forbidden");
  const open = (secret?: string) => {
    try {
      return secret ? Stripe.webhooks.constructEvent(rawBody, signature, secret) : null;
    } catch {
      return null;
    }
  };
  const event = open(own) ?? open(linked);
  if (!event) throw new AppError("Signature invalide", "forbidden");
  // Compte d'une entreprise : elle peut y écrire ce qu'elle veut, donc jamais traité comme un événement de BTP IA.
  if (event.account) return (await import("./invoice-payments")).handleConnectEvent(event);
  let sold: string | null = null, website: string | null = null, mail: Parameters<typeof mailOwners> | null = null;
  const handled = await withSystem(async (tx) => {
    const inserted = await tx.insert(billingEvents).values({ providerEventId: event.id, type: event.type }).onConflictDoNothing().returning({ id: billingEvents.id });
    if (!inserted.length) return "duplicate";
    let companyId: string | null = null;
    switch (event.type) {
      case "checkout.session.completed":
      // Moyens de paiement confirmés plus tard (prélèvement) : ventes d'appareils et sites web.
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
          mail = [r.companyId, "Votre abonnement BTP IA est résilié", `L'accès est arrêté pour toute l'équipe. Rien n'est effacé : vos chantiers, devis et factures restent enregistrés.\n\nReprendre, télécharger vos données ou les faire effacer :\n${appUrl()}/settings/billing`];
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
            mail = [row.companyId, "Le paiement de votre abonnement BTP IA n'est pas passé", `Changez de carte ou d'IBAN pour garder l'accès :\n${appUrl()}/settings/billing`];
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
  if (mail) await mailOwners(...(mail as Parameters<typeof mailOwners>));
  if (website) await (await import("./websites")).tellWebsiteSale(website);
  if (sold) {
    await (await import("./connect-sales")).tellAdmins(sold);
    void import("../events/processor").then((m) => m.kickEventProcessor());
  }
  return handled;
}
