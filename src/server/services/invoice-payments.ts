import "server-only";
import type Stripe from "stripe";
import { and, asc, desc, eq, gt, inArray, lt, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { withSystem, type Tx } from "../db";
import { billingEvents, clients, companies, companyWebsites, invoices, memberships, onlinePayments, paymentPlans, paymentSettings, quotes, users } from "../db/schema";
import { record } from "../events/record";
import { notify } from "../events/processor";
import { requirePerm, type Ctx } from "../permissions";
import { AppError, forbidden, notFound } from "../lib/errors";
import { sign, verifySignature } from "../lib/crypto";
import { rateLimit } from "../lib/rate-limit";
import { isTestCompany } from "../lib/testers";
import { getInvoice, recordPaymentTx } from "./billing";
import { invoicePdf } from "./pdf";
import { linkCtx } from "./signing";
import { appUrl, stripe } from "./subscription-billing";
import { activePlan, afterPlanPayment, planMail, stopPlanTx } from "./payment-plans";
import { mutate, parse, read, today } from "./_base";
import { dueNow } from "@/lib/progress-billing";
import { splitPayment } from "@/lib/installments";
import { depositFrom } from "@/lib/signing";
import { dateFr, euros } from "@/lib/format";

/**
 * Factures payées en ligne par les clients (D-058). Chaque entreprise a son propre compte Stripe : le client la paie directement,
 * l'argent ne passe jamais par BTP IA, qui ne prend aucune commission. Seuls restent les frais de Stripe, à la charge de l'entreprise.
 * L'entreprise ne va jamais chez Stripe : elle ouvre et suit son compte dans l'application (D-072).
 * Variables : STRIPE_SECRET_KEY, STRIPE_PUBLISHABLE_KEY et STRIPE_CONNECT_WEBHOOK_SECRET (webhook des comptes reliés, autre secret que celui de l'abonnement).
 */
export const cardPaymentsOpen = () => !!process.env.STRIPE_SECRET_KEY && !!process.env.STRIPE_PUBLISHABLE_KEY && !!process.env.STRIPE_CONNECT_WEBHOOK_SECRET;
/** Klarna est un crédit : ouvert le 31/12/2026 sur décision de FLORENCE, au choix de chaque entreprise, éteint par défaut chez elle. KLARNA_OPEN=0 le ferme partout. */
export const klarnaOpen = () => process.env.KLARNA_OPEN !== "0";
/** Klarna en 3 fois en France : jusqu'à 4 500 €, particuliers seulement. */
const KLARNA_MAX_CENTS = 450_000;

type Settings = typeof paymentSettings.$inferSelect;
type Payment = typeof onlinePayments.$inferSelect;
const MIN_CENTS = 50; // minimum accepté par Stripe en euros

const usable = (s: Settings | null | undefined) => cardPaymentsOpen() && !!s?.accountId && s.ready && s.enabled;
const settingsOf = async (tx: Tx, companyId: string) => (await tx.select().from(paymentSettings).where(eq(paymentSettings.companyId, companyId)))[0] ?? null;
const ownersOf = async (tx: Tx, companyId: string) => (await tx.select({ u: memberships.userId }).from(memberships).where(and(eq(memberships.companyId, companyId), eq(memberships.role, "owner"), eq(memberships.status, "active")))).map((r) => r.u);

// ---------- Réglages de l'entreprise ----------

function requireOwner(ctx: Ctx) {
  if (ctx.role !== "owner") throw forbidden("Seul le patron gère l'encaissement en ligne");
}

export async function paymentSetup(ctx: Ctx) {
  requireOwner(ctx);
  const s = await read(ctx, (tx) => settingsOf(tx, ctx.companyId));
  return { open: cardPaymentsOpen(), linked: !!s?.accountId, ready: !!s?.ready, enabled: s?.enabled ?? true, maxCardCents: s?.maxCardCents ?? null, maxTimes: s?.maxTimes ?? 1, klarna: !!s?.klarna, klarnaOpen: klarnaOpen(), depositPercent: ctx.settings.depositPercent ?? null, logo: logoUrl(s), iban: ctx.settings.legal?.iban ?? null };
}

const setupInput = z.object({ enabled: z.boolean(), maxCardCents: z.number().int().min(100, "1 € au moins").max(100_000_000).nullish(), maxTimes: z.number().int().min(1).max(3), klarna: z.boolean(), depositPercent: z.number().int().min(0).max(100, "100 % au plus").nullish() });
export async function savePaymentSetup(ctx: Ctx, input: z.input<typeof setupInput>, logo?: { bytes: Buffer } | "remove") {
  requireOwner(ctx);
  const d = parse(setupInput, input);
  let image: Buffer | null | undefined = logo === "remove" ? null : undefined;
  if (logo && logo !== "remove") {
    const { default: sharp } = await import("sharp");
    image = await sharp(logo.bytes, { limitInputPixels: 50_000_000 }).rotate().resize(480, 160, { fit: "inside", withoutEnlargement: true }).webp({ quality: 90 }).toBuffer()
      .catch(() => { throw new AppError("Logo illisible : choisissez une image PNG ou JPEG", "invalid"); });
  }
  const values = { enabled: d.enabled, maxCardCents: d.maxCardCents ?? null, maxTimes: d.maxTimes, klarna: d.klarna && klarnaOpen(), ...(image !== undefined && { logo: image }) };
  if (values.klarna) {
    const accountId = (await read(ctx, (tx) => settingsOf(tx, ctx.companyId)))?.accountId;
    if (!accountId) throw new AppError("Ouvrez d'abord votre compte de paiement", "conflict");
    await stripe().v2.core.accounts.update(accountId, { configuration: { merchant: { capabilities: { klarna_payments: { requested: true } } } } });
  }
  await mutate(ctx, async (tx) => {
    await tx.update(companies).set({ settings: sql`${companies.settings} || ${JSON.stringify({ depositPercent: d.depositPercent ?? 0 })}::jsonb` }).where(eq(companies.id, ctx.companyId));
    await tx.insert(paymentSettings).values({ companyId: ctx.companyId, ...values }).onConflictDoUpdate({ target: paymentSettings.companyId, set: { ...values, updatedAt: new Date() } });
    await record(tx, ctx, { type: "payments.settings_updated", entityType: "company", entityId: ctx.companyId, payload: { enabled: d.enabled, maxCardCents: d.maxCardCents ?? null, maxTimes: d.maxTimes, klarna: values.klarna, depositPercent: d.depositPercent ?? 0 } });
  });
}
const logoUrl = (s: Settings | null) => (s?.logo ? `data:image/webp;base64,${s.logo.toString("base64")}` : null);

/** Compte de paiement de l'entreprise, créé au premier passage. Sans tableau de bord Stripe : tout se fait dans l'application. */
async function ensureAccount(ctx: Ctx) {
  requireOwner(ctx);
  if (ctx.actor !== "user") throw forbidden("Seule une personne peut ouvrir le compte");
  if (!cardPaymentsOpen()) throw new AppError("Le paiement par carte n'est pas encore ouvert", "conflict");
  if (await isTestCompany(ctx.companyId)) throw new AppError("Compte de test : aucun paiement possible", "invalid");
  const known = (await read(ctx, (tx) => settingsOf(tx, ctx.companyId)))?.accountId;
  if (known) return known;
  const [c] = await withSystem((tx) => tx.select({ name: companies.name, email: sql<string>`coalesce(${companies.email}, ${users.email})` }).from(companies).innerJoin(users, eq(users.id, ctx.userId)).where(eq(companies.id, ctx.companyId)));
  const { id: accountId } = await stripe().v2.core.accounts.create({
    display_name: c.name,
    contact_email: c.email,
    dashboard: "none",
    identity: { country: "fr" },
    configuration: { merchant: { capabilities: { card_payments: { requested: true } } } },
    // Stripe prélève ses frais à l'entreprise et porte le risque : rien ne passe par BTP IA.
    defaults: { currency: "eur", locales: ["fr-FR"], responsibilities: { fees_collector: "stripe", losses_collector: "stripe" } },
    metadata: { companyId: ctx.companyId },
  }, { idempotencyKey: `account-${ctx.companyId}` });
  await mutate(ctx, async (tx) => {
    await tx.insert(paymentSettings).values({ companyId: ctx.companyId, accountId }).onConflictDoUpdate({ target: paymentSettings.companyId, set: { accountId, updatedAt: new Date() } });
    await record(tx, ctx, { type: "payments.account_created", entityType: "company", entityId: ctx.companyId });
  });
  return accountId;
}

/** Accès de courte durée aux écrans du compte (identité, IBAN, justificatifs, contestations), affichés dans la page. */
export async function accountSession(ctx: Ctx) {
  const account = await ensureAccount(ctx);
  const on = { enabled: true };
  const s = await stripe().accountSessions.create({ account, components: { account_onboarding: on, account_management: on, notification_banner: on, documents: on, disputes_list: { enabled: true, features: { refund_management: false, dispute_management: true, capture_payments: false } } } });
  return s.client_secret;
}

/** Argent de l'entreprise : à venir, disponible, derniers virements vers sa banque. */
export async function accountMoney(ctx: Ctx) {
  requireOwner(ctx);
  const accountId = (await read(ctx, (tx) => settingsOf(tx, ctx.companyId)))?.accountId;
  if (!accountId || !cardPaymentsOpen()) return null;
  const [balance, payouts] = await Promise.all([stripe().balance.retrieve({}, { stripeAccount: accountId }), stripe().payouts.list({ limit: 10 }, { stripeAccount: accountId })]);
  const eur = (l: { amount: number; currency: string }[]) => l.filter((x) => x.currency === "eur").reduce((n, x) => n + x.amount, 0);
  return {
    availableCents: eur(balance.available), pendingCents: eur(balance.pending),
    payouts: payouts.data.map((p) => ({ id: p.id, amountCents: p.amount, on: new Date(p.arrival_date * 1000).toISOString().slice(0, 10), status: p.status as "paid" | "pending" | "in_transit" | "canceled" | "failed" })),
  };
}

/** Relit chez Stripe si le compte peut encaisser. Prévient le patron quand cela change. */
export async function refreshAccount(companyId: string) {
  const s = await withSystem((tx) => settingsOf(tx, companyId));
  if (!s?.accountId || !cardPaymentsOpen()) return false;
  const a = await stripe().v2.core.accounts.retrieve(s.accountId, { include: ["configuration.merchant"] });
  const ready = a.configuration?.merchant?.capabilities?.card_payments?.status === "active";
  await setReady(companyId, ready);
  return ready;
}
async function setReady(companyId: string, ready: boolean) {
  await withSystem(async (tx) => {
    const [changed] = await tx.update(paymentSettings).set({ ready, updatedAt: new Date() }).where(and(eq(paymentSettings.companyId, companyId), ne(paymentSettings.ready, ready))).returning({ id: paymentSettings.id });
    if (!changed) return;
    await notify(tx, companyId, await ownersOf(tx, companyId), ready
      ? { type: "billing.card_ready", title: "Vos clients peuvent payer par carte", body: "Le lien de paiement est maintenant ajouté à vos emails de facture et à vos relances.", link: "/settings/payments", priority: 1 }
      : { type: "billing.card_stopped", title: "Le paiement par carte est arrêté", body: "Une information manque sur votre compte de paiement. Complétez-la pour le rouvrir.", link: "/settings/payments", priority: 1 });
  });
}

// ---------- Lien de paiement ----------

export const payToken = (invoiceId: string) => `${invoiceId}.${sign(`invoice:${invoiceId}`)}`;
export const payLink = (invoiceId: string) => `${appUrl()}/payer/${payToken(invoiceId)}`;

const payable = (i: { status: string; kind: string }) => ["issued", "partially_paid"].includes(i.status) && i.kind !== "credit_note";

/** Lien à joindre à un message, seulement si le client peut vraiment payer en ligne. */
export async function payLinkFor(ctx: Ctx, i: Parameters<typeof dueNow>[0] & { id: string; status: string; kind: string }) {
  if (!payable(i) || dueNow(i).cents < MIN_CENTS || !cardPaymentsOpen()) return null;
  const s = await read(ctx, (tx) => settingsOf(tx, ctx.companyId));
  return usable(s) && (s!.maxCardCents == null || dueNow(i).cents <= s!.maxCardCents) ? payLink(i.id) : null;
}

/** Paiement en vérification, ou étalement en cours : la facture ne se relance pas. */
export const paymentPending = async (ctx: Ctx, invoiceId: string) =>
  !!(await read(ctx, (tx) => activePlan(tx, invoiceId))) || (await read(ctx, (tx) => tx.select({ id: onlinePayments.id }).from(onlinePayments).where(and(eq(onlinePayments.invoiceId, invoiceId), eq(onlinePayments.status, "processing"))).limit(1))).length > 0;

/** Suivi sur la page d'une facture : lien, paiements en ligne, sommes à rendre. */
export async function invoicePayments(ctx: Ctx, invoiceId: string) {
  const { invoice } = await getInvoice(ctx, invoiceId);
  const [link, plan, settings, rows] = await Promise.all([
    payLinkFor(ctx, invoice),
    read(ctx, (tx) => activePlan(tx, invoice.id)),
    read(ctx, (tx) => settingsOf(tx, ctx.companyId)),
    read(ctx, (tx) => tx.select().from(onlinePayments).where(and(eq(onlinePayments.invoiceId, invoice.creditedInvoiceId ?? invoice.id), inArray(onlinePayments.status, ["processing", "paid"]))).orderBy(desc(onlinePayments.createdAt))),
  ]);
  return { link, plan: plan && { parts: plan.parts, next: plan.next, nextOn: plan.nextOn, tries: plan.tries }, times: invoice.kind === "deposit" ? null : (invoice.maxTimes ?? settings?.maxTimes ?? 1), rows: rows.map((r) => ({ id: r.id, klarna: r.method === "klarna", status: r.status, amountCents: r.amountCents, excessCents: r.excessCents, dispute: r.dispute, at: r.createdAt })), refundable: rows.reduce((n, r) => n + refundable(r), 0) };
}
/** Part d'un paiement encore remboursable par un avoir (hors trop-perçu, rendu à part). */
const refundable = (r: Payment) => (r.status === "paid" && r.dispute !== "open" && r.dispute !== "lost" ? Math.max(r.amountCents - r.excessCents - r.refundedCents, 0) : 0);

async function byToken(token: string) {
  const [id, sig, extra] = token.split(".");
  if (extra !== undefined || !sig || !z.uuid().safeParse(id).success || !verifySignature(`invoice:${id}`, sig)) return null;
  const [r] = await withSystem((tx) =>
    tx.select({ invoice: invoices, client: clients, company: companies, settings: paymentSettings, site: companyWebsites.content, quote: { status: quotes.status, acceptedAt: quotes.acceptedAt, signingPlace: quotes.signingPlace } }).from(invoices)
      .innerJoin(clients, eq(clients.id, invoices.clientId)).innerJoin(companies, eq(companies.id, invoices.companyId))
      .leftJoin(paymentSettings, eq(paymentSettings.companyId, invoices.companyId)).leftJoin(companyWebsites, eq(companyWebsites.companyId, invoices.companyId)).leftJoin(quotes, eq(quotes.id, invoices.quoteId))
      .where(and(eq(invoices.id, id), ne(invoices.status, "draft"), ne(invoices.kind, "credit_note"), eq(companies.status, "active"))),
  );
  return r ?? null;
}
async function need(token: string) {
  const r = await byToken(token);
  if (!r) throw new AppError("Ce lien n'est plus valide", "invalid");
  return r;
}

type Found = NonNullable<Awaited<ReturnType<typeof byToken>>>;
/** Contrat signé chez un particulier : aucun paiement avant cette date (C. conso. L221-10). */
const heldUntil = ({ quote: q, client }: Found) => {
  const from = q?.status === "accepted" && q.acceptedAt ? depositFrom(q, client.kind) : null;
  return from && from > today() ? from : null;
};
/** Le client s'est rétracté : l'acompte n'est plus dû. */
const dropped = (r: Found) => r.invoice.kind === "deposit" && !!r.quote && r.quote.status !== "accepted";
/** Échéanciers proposés par l'entreprise pour cette facture. Un acompte ne s'étale pas. */
function splitsFor(r: Found, dueCents: number) {
  const { invoice: i, settings: s } = r, max = i.kind === "deposit" ? 1 : (i.maxTimes ?? s?.maxTimes ?? 1);
  const issued = i.issueDate ?? today(), done = i.legal?.serviceDate, worksOn = done && done < issued ? done : issued;
  return [2, 3].filter((n) => n <= max).map((n) => splitPayment(dueCents, n, today(), worksOn)).filter((p) => p !== null);
}
const klarnaFor = (r: Found, dueCents: number) => klarnaOpen() && !!r.settings?.klarna && r.client.kind === "individual" && r.invoice.kind !== "deposit" && dueCents <= KLARNA_MAX_CENTS;

/** Ce que voit le client : l'entreprise, sa facture, ce qu'il doit et comment payer. */
export async function payView(token: string) {
  const r = await byToken(token);
  if (!r) return null;
  const { invoice: i, company: c, settings: s } = r;
  const due = dueNow(i), from = heldUntil(r), open = payable(i) && due.cents > 0 && !dropped(r);
  const plan = await withSystem((tx) => activePlan(tx, i.id));
  const last = await withSystem(async (tx) => (await tx.select().from(onlinePayments).where(eq(onlinePayments.invoiceId, i.id)).orderBy(desc(onlinePayments.createdAt)).limit(1))[0]);
  const over = s?.maxCardCents != null && due.cents > s.maxCardCents;
  const card = open && !from && usable(s) && !over && due.cents >= MIN_CENTS && last?.status !== "processing";
  return {
    company: { name: c.legalName || c.name, phone: c.phone, email: c.email, siret: c.siret, address: c.address },
    logo: logoUrl(s), brand: r.site?.brand ?? null,
    client: r.client.name,
    invoice: { number: i.number, title: i.title, issueDate: i.issueDate, dueDate: i.dueDate, totalTtcCents: i.totalTtcCents, paidCents: i.paidCents, creditedCents: i.creditedCents, heldCents: due.held, status: i.status },
    dueCents: open ? due.cents : 0,
    settled: i.status === "paid" || (payable(i) && !due.cents),
    processing: last?.status === "processing",
    dropped: dropped(r), from: open ? from : null, card,
    plan: open && plan ? { parts: plan.parts, next: plan.next, nextOn: plan.nextOn, late: plan.tries > 0 } : null,
    splits: card && !plan ? splitsFor(r, due.cents) : [],
    klarna: card && !plan && klarnaFor(r, due.cents),
    iban: open && !from ? (c.settings.legal?.iban ?? null) : null,
  };
}
export type PayView = NonNullable<Awaited<ReturnType<typeof payView>>>;

export async function payPdf(token: string) {
  const { invoice } = await need(token);
  return invoicePdf(await linkCtx(invoice.companyId, "paiement"), invoice.id);
}

/** Recherche depuis le site de l'artisan : numéro et montant exact de la facture, pour ne rien révéler à qui ne l'a pas. */
export async function findInvoice(slug: string, input: { number: string; amountCents: number | null }, ip: string) {
  const [w] = await withSystem((tx) => tx.select({ companyId: companyWebsites.companyId }).from(companyWebsites).where(and(eq(companyWebsites.slug, slug), eq(companyWebsites.published, true))));
  if (!w) throw notFound("Entreprise");
  if (!(await rateLimit(`payfind:${ip}`, 10, 3_600_000)) || !(await rateLimit(`payfind:${w.companyId}`, 200, 86_400_000))) throw new AppError("Trop d'essais. Réessayez dans une heure, ou utilisez le lien reçu avec votre facture", "limit");
  const number = input.number.trim().toUpperCase();
  const [i] = !number || !input.amountCents ? [] : await withSystem((tx) => tx.select({ id: invoices.id }).from(invoices).where(and(eq(invoices.companyId, w.companyId), sql`upper(${invoices.number}) = ${number}`, eq(invoices.totalTtcCents, input.amountCents!), ne(invoices.status, "draft"), ne(invoices.kind, "credit_note"))));
  if (!i) throw new AppError("Aucune facture ne correspond. Vérifiez le numéro et le montant total TTC", "not_found");
  return payToken(i.id);
}
/** Entreprise dont le site porte le bouton « Payer ma facture ». */
export async function payDesk(slug: string) {
  const [r] = await withSystem((tx) => tx.select({ company: companies.name, settings: paymentSettings, content: companyWebsites.content }).from(companyWebsites).innerJoin(companies, eq(companies.id, companyWebsites.companyId)).leftJoin(paymentSettings, eq(paymentSettings.companyId, companies.id)).where(and(eq(companyWebsites.slug, slug), eq(companyWebsites.published, true), eq(companies.status, "active"))));
  return r && usable(r.settings) ? { name: r.company, logo: logoUrl(r.settings), brand: r.content.brand } : null;
}
export const cardReady = async (tx: Tx, companyId: string) => usable(await settingsOf(tx, companyId));

// ---------- Paiement ----------

/** Ouvre la page de paiement sécurisée. Montant fixé par le serveur, un seul paiement ouvert à la fois. */
export async function startInvoicePayment(token: string, how: { times?: number; klarna?: boolean; ip?: string } = {}) {
  const found = await need(token), times = how.times ?? 1, from = heldUntil(found);
  if (dropped(found)) throw new AppError("Ce devis a été annulé : il n'y a rien à payer", "conflict");
  if (from) throw new AppError(`Vous pourrez payer à partir du ${dateFr(from)} : la loi interdit tout paiement avant`, "conflict");
  if (await isTestCompany(found.company.id)) throw new AppError("Compte de test : aucun paiement possible", "invalid");
  const before = await withSystem((tx) => tx.select().from(onlinePayments).where(and(eq(onlinePayments.invoiceId, found.invoice.id), inArray(onlinePayments.status, ["open", "processing"]))));
  // Un paiement tapé dans un autre onglet est d'abord relu : on ne fait jamais payer deux fois.
  for (const p of before) {
    const cs = await sessionOf(p);
    if (cs.status === "open") await stripe().checkout.sessions.expire(p.checkoutId, {}, { stripeAccount: p.accountId }).catch(() => { throw new AppError("Un paiement est déjà en cours pour cette facture. Rechargez la page", "conflict"); });
    await settle(cs.status === "open" ? { ...cs, status: "expired" } : cs, p.accountId);
  }
  const url = await withSystem(async (tx) => {
    const [i] = await tx.select().from(invoices).where(eq(invoices.id, found.invoice.id)).for("update");
    const s = await settingsOf(tx, i.companyId), due = dueNow(i).cents;
    if (!payable(i) || due < MIN_CENTS) throw new AppError("Cette facture est déjà réglée", "conflict");
    if (!usable(s) || (s!.maxCardCents != null && due > s!.maxCardCents)) throw new AppError("Le paiement par carte n'est pas disponible pour cette facture", "conflict");
    if ((await tx.select({ id: onlinePayments.id }).from(onlinePayments).where(and(eq(onlinePayments.invoiceId, i.id), inArray(onlinePayments.status, ["open", "processing"])))).length) throw new AppError("Un paiement est déjà en cours pour cette facture. Patientez un instant", "conflict");
    const plan = await activePlan(tx, i.id);
    if (plan && (times > 1 || how.klarna)) throw new AppError("Cette facture est déjà payée en plusieurs fois", "conflict");
    if (how.klarna && !klarnaFor({ ...found, invoice: i, settings: s }, due)) throw new AppError("Klarna n'est pas disponible pour cette facture", "conflict");
    const parts = times > 1 ? splitsFor({ ...found, invoice: i, settings: s }, due).find((p) => p.length === times) : null;
    if (parts === undefined) throw new AppError("Ce paiement en plusieurs fois n'est plus possible. Rechargez la page", "conflict");
    const amount = parts?.[0].cents ?? due;
    const back = `${appUrl()}/payer/${payToken(i.id)}`;
    const cs = await stripe().checkout.sessions.create({
      mode: "payment",
      allowed_payment_method_types: [how.klarna ? "klarna" : "card"], // Apple Pay et Google Pay en font partie
      ...(found.client.email && { customer_email: found.client.email }),
      line_items: [{ quantity: 1, price_data: { currency: "eur", unit_amount: amount, product_data: { name: `Facture ${i.number}${parts ? `, paiement 1 sur ${times}` : ""}`, description: i.title.slice(0, 300) } } }],
      // En plusieurs fois : la carte est gardée par Stripe pour les échéances acceptées par le client.
      ...(parts && { customer_creation: "always" as const }),
      payment_intent_data: { description: `Facture ${i.number}`, metadata: { invoiceId: i.id }, ...(parts && { setup_future_usage: "off_session" as const }) },
      metadata: { invoiceId: i.id },
      submit_type: "pay",
      locale: "fr",
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      success_url: `${back}?retour=ok`,
      cancel_url: `${back}?retour=annule`,
    }, { stripeAccount: s!.accountId! }).catch((e: { type?: string }) => {
      if (how.klarna && e.type === "StripeInvalidRequestError") throw new AppError("Klarna n'est pas disponible pour le moment : payez par carte", "conflict");
      throw e;
    });
    if (!cs.url) throw new AppError("Page de paiement indisponible", "invalid");
    const [p] = parts ? await tx.insert(paymentPlans).values({ companyId: i.companyId, invoiceId: i.id, accountId: s!.accountId!, parts, acceptedIp: how.ip }).returning({ id: paymentPlans.id }) : [];
    await tx.insert(onlinePayments).values({ companyId: i.companyId, invoiceId: i.id, accountId: s!.accountId!, checkoutId: cs.id, amountCents: amount, planId: p?.id, method: how.klarna ? "klarna" : "card" });
    return cs.url;
  });
  return url;
}

const sessionOf = async (p: Pick<Payment, "checkoutId" | "accountId">): Promise<SessionState> => {
  const o = { stripeAccount: p.accountId };
  return p.checkoutId.startsWith("pi_") ? intentState(await stripe().paymentIntents.retrieve(p.checkoutId, {}, o)) : stripe().checkout.sessions.retrieve(p.checkoutId, {}, o);
};
/** Échéance débitée sans page de paiement, lue comme les autres paiements. */
export const intentState = (i: Stripe.PaymentIntent): SessionState => ({ id: i.id, status: i.status === "processing" ? "complete" : i.status === "succeeded" ? "complete" : "expired", payment_status: i.status === "succeeded" ? "paid" : "unpaid", amount_total: i.amount_received, currency: i.currency, payment_intent: i.id });

/** Applique l'état d'un paiement, une seule fois, d'après notre propre enregistrement et jamais d'après les données jointes par Stripe. */
type SessionState = Pick<Stripe.Checkout.Session, "id" | "status" | "payment_status" | "amount_total" | "currency" | "payment_intent">;
export async function settle(cs: SessionState, accountId: string, failed = false): Promise<string | null> {
  const [known] = await withSystem((tx) => tx.select({ companyId: onlinePayments.companyId, planId: onlinePayments.planId, status: onlinePayments.status }).from(onlinePayments).where(and(eq(onlinePayments.checkoutId, cs.id), eq(onlinePayments.accountId, accountId))));
  if (!known) return null;
  const ctx = await linkCtx(known.companyId, "paiement");
  // Premier paiement d'un étalement : la carte à débiter ensuite est relue chez Stripe.
  const first = known.planId && known.status !== "paid" && cs.payment_status === "paid" && cs.id.startsWith("cs_") ? await stripe().paymentIntents.retrieve(idOf(cs.payment_intent)!, {}, { stripeAccount: accountId }) : null;
  let planId: string | null = null;
  const status = await mutate(ctx, async (tx) => {
    const [p] = await tx.select().from(onlinePayments).where(eq(onlinePayments.checkoutId, cs.id)).for("update");
    if (p.status === "paid") return p.status;
    const set = (v: Partial<Payment>) => tx.update(onlinePayments).set({ ...v, updatedAt: new Date() }).where(eq(onlinePayments.id, p.id));
    const paymentIntent = idOf(cs.payment_intent);
    if (cs.payment_status !== "paid") {
      const status = failed ? "failed" : cs.status === "expired" ? "expired" : cs.status === "complete" ? "processing" : "open";
      if (status !== p.status) await set({ status, paymentIntent });
      return status;
    }
    if (cs.currency !== "eur" || cs.amount_total !== p.amountCents) throw new Error(`Montant inattendu pour ${cs.id}`);
    const [i] = await tx.select().from(invoices).where(eq(invoices.id, p.invoiceId)).for("update");
    const owed = payable(i) ? Math.max(i.totalTtcCents - i.paidCents - i.creditedCents, 0) : 0;
    const kept = Math.min(owed, p.amountCents), excess = p.amountCents - kept;
    await set({ status: "paid", paymentIntent, excessCents: excess });
    if (kept) await recordPaymentTx(tx, ctx, i.id, { amountCents: kept, method: p.method === "klarna" ? "Klarna" : "Carte en ligne", reference: paymentIntent });
    if (excess) await notify(tx, p.companyId, await ownersOf(tx, p.companyId), { type: "invoice_difficulty", title: `Facture ${i.number} payée deux fois`, body: `Le client a payé ${euros(excess)} de trop par carte. Rendez-les en un clic depuis la facture.`, link: `/invoices/${i.id}`, priority: 1 });
    if (p.planId && (await afterPlanPayment(tx, ctx, p.planId, first && { customerId: idOf(first.customer), paymentMethodId: idOf(first.payment_method) })) === "started") planId = p.planId;
    return "paid";
  });
  if (planId) await planMail(planId, "started").catch((e) => console.error("[paiement] échéancier", planId, e));
  return status;
}
const idOf = (o: string | { id: string } | null | undefined) => (typeof o === "string" ? o : (o?.id ?? null));

/** Encaissement sur place : l'écran de l'artisan suit la facture pendant que le client paie sur son téléphone. */
export async function collectView(ctx: Ctx, invoiceId: string) {
  requirePerm(ctx, "payments.write");
  const { invoice: i, client } = await getInvoice(ctx, invoiceId);
  return { number: i.number, title: i.title, client: client.name, clientEmail: client.email, dueCents: dueNow(i).cents, paidCents: i.paidCents, status: i.status, link: await payLinkFor(ctx, i) };
}
export async function collectState(ctx: Ctx, invoiceId: string) {
  requirePerm(ctx, "payments.write");
  await getInvoice(ctx, invoiceId); // droit de voir cette facture
  const state = await payState(payToken(invoiceId));
  const { invoice } = await getInvoice(ctx, invoiceId);
  return { paidCents: invoice.paidCents, state };
}

/** Nombre de paiements proposé au client pour cette facture, à la place du réglage de l'entreprise. */
export async function setInvoiceTimes(ctx: Ctx, invoiceId: string, times: number) {
  requirePerm(ctx, "payments.write");
  const { invoice } = await getInvoice(ctx, invoiceId), maxTimes = parse(z.number().int().min(1).max(3), times);
  await mutate(ctx, async (tx) => {
    await tx.update(invoices).set({ maxTimes }).where(eq(invoices.id, invoice.id));
    await record(tx, ctx, { type: "invoice.times_set", entityType: "invoice", entityId: invoice.id, payload: { maxTimes } });
  });
}
export async function stopPlan(ctx: Ctx, invoiceId: string) {
  requirePerm(ctx, "payments.write");
  if (ctx.actor !== "user") throw forbidden("Seule une personne peut arrêter un échéancier");
  await getInvoice(ctx, invoiceId);
  await mutate(ctx, async (tx) => {
    const plan = await activePlan(tx, invoiceId, true);
    if (!plan) throw new AppError("Aucun échéancier en cours sur cette facture", "conflict");
    await stopPlanTx(tx, ctx, plan);
  });
}

/** État montré pendant la vérification : relu chez Stripe, sans attendre son message. */
export async function payState(token: string): Promise<"paid" | "processing" | "failed" | "open"> {
  const { invoice } = await need(token);
  const [p] = await withSystem((tx) => tx.select().from(onlinePayments).where(eq(onlinePayments.invoiceId, invoice.id)).orderBy(desc(onlinePayments.createdAt)).limit(1));
  if (!p) return "open";
  const status = p.status === "open" || p.status === "processing" ? await settle(await sessionOf(p), p.accountId) : p.status;
  return status === "paid" || status === "processing" ? status : status === "open" ? "open" : "failed";
}

/** Rattrapage : paiements dont le message de Stripe ne serait jamais arrivé. */
export async function sweepPayments() {
  if (!cardPaymentsOpen()) return;
  const rows = await withSystem((tx) => tx.select().from(onlinePayments).where(and(inArray(onlinePayments.status, ["open", "processing"]), lt(onlinePayments.createdAt, new Date(Date.now() - 5 * 60_000)), gt(onlinePayments.createdAt, new Date(Date.now() - 30 * 86_400_000)))).orderBy(asc(onlinePayments.updatedAt)).limit(25));
  for (const p of rows) {
    try {
      const status = await settle(await sessionOf(p), p.accountId);
      if (status === p.status) await withSystem((tx) => tx.update(onlinePayments).set({ updatedAt: new Date() }).where(eq(onlinePayments.id, p.id)));
    } catch (e) { console.error("[paiement]", p.id, e); }
  }
}

// ---------- Remboursement ----------

async function giveBack(p: Payment, amountCents: number, key: string) {
  if (!p.paymentIntent) throw new AppError("Paiement introuvable : faites un virement, puis enregistrez-le", "invalid");
  const r = await stripe().refunds.create({ payment_intent: p.paymentIntent, amount: amountCents }, { stripeAccount: p.accountId, idempotencyKey: key }).catch((e: { type?: string; code?: string }) => {
    if (e.type === "StripeInvalidRequestError") throw new AppError("Remboursement refusé. Vérifiez le solde de votre compte de paiement", "invalid");
    throw e;
  });
  if (r.status === "failed" || r.status === "canceled") throw new AppError("Le remboursement a échoué : la banque du client l'a refusé", "invalid");
}

/** Rembourse un avoir sur la carte qui a payé la facture d'origine, puis l'enregistre. */
export async function refundCreditNote(ctx: Ctx, creditNoteId: string) {
  requirePerm(ctx, "payments.write");
  if (ctx.actor !== "user") throw forbidden("Seule une personne peut rembourser un client");
  const { invoice: note } = await getInvoice(ctx, creditNoteId);
  if (note.kind !== "credit_note" || !note.creditedInvoiceId) throw new AppError("Seul un avoir se rembourse", "invalid");
  return mutate(ctx, async (tx) => {
    const [n] = await tx.select().from(invoices).where(eq(invoices.id, note.id)).for("update");
    let left = -(n.totalTtcCents - n.paidCents - n.creditedCents);
    if (n.status === "draft" || left <= 0) throw new AppError("Rien à rembourser sur cet avoir", "conflict");
    const rows = await tx.select().from(onlinePayments).where(eq(onlinePayments.invoiceId, note.creditedInvoiceId!)).orderBy(desc(onlinePayments.createdAt)).for("update");
    let done = 0;
    for (const p of rows) {
      const part = Math.min(left, refundable(p));
      if (part <= 0) continue;
      await giveBack(p, part, `refund-${n.id}-${p.id}-${p.refundedCents}`);
      await tx.update(onlinePayments).set({ refundedCents: p.refundedCents + part, updatedAt: new Date() }).where(eq(onlinePayments.id, p.id));
      await recordPaymentTx(tx, ctx, n.id, { amountCents: part, method: "Remboursement sur la carte", reference: p.paymentIntent });
      left -= part; done += part;
    }
    if (!done) throw new AppError("Aucun paiement par carte à rembourser : faites un virement, puis enregistrez-le", "conflict");
    return done;
  });
}

/** Rend au client ce qu'il a payé en trop. */
export async function refundExcess(ctx: Ctx, paymentId: string) {
  requirePerm(ctx, "payments.write");
  if (ctx.actor !== "user") throw forbidden("Seule une personne peut rembourser un client");
  const [row] = await read(ctx, (tx) => tx.select({ invoiceId: onlinePayments.invoiceId }).from(onlinePayments).where(eq(onlinePayments.id, parse(z.uuid(), paymentId))));
  if (!row) throw notFound("Paiement");
  await getInvoice(ctx, row.invoiceId); // droit de voir cette facture
  return mutate(ctx, async (tx) => {
    const [p] = await tx.select().from(onlinePayments).where(eq(onlinePayments.id, paymentId)).for("update");
    if (!p.excessCents) throw new AppError("Rien à rendre sur ce paiement", "conflict");
    await giveBack(p, p.excessCents, `excess-${p.id}`);
    // Sortie du calcul : ce qui reste compté est la part gardée pour la facture.
    await tx.update(onlinePayments).set({ amountCents: p.amountCents - p.excessCents, excessCents: 0, updatedAt: new Date() }).where(eq(onlinePayments.id, p.id));
    await record(tx, ctx, { type: "payment.excess_refunded", entityType: "invoice", entityId: p.invoiceId, payload: { amountCents: p.excessCents } });
    return p.excessCents;
  });
}

// ---------- Messages de Stripe ----------

/**
 * Événement d'un compte relié. L'entreprise a la main sur ce compte et sur les données qu'elle y écrit :
 * on ne se sert que des identifiants enregistrés par nous, avec le compte d'où vient l'événement.
 */
export async function handleConnectEvent(event: Stripe.Event) {
  const accountId = event.account;
  if (!accountId) return "ignored";
  const [owner] = await withSystem((tx) => tx.select({ companyId: paymentSettings.companyId }).from(paymentSettings).where(eq(paymentSettings.accountId, accountId)));
  if (!owner) return "ignored";
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
    case "checkout.session.expired":
      await settle(event.data.object, accountId);
      break;
    case "checkout.session.async_payment_failed":
      await settle(event.data.object, accountId, true);
      break;
    case "account.updated":
      await refreshAccount(owner.companyId);
      break;
    case "account.application.deauthorized":
      await setReady(owner.companyId, false);
      break;
    case "charge.dispute.created":
    case "charge.dispute.closed":
    case "charge.refunded":
      if (!(await afterPayment(event, accountId))) return "duplicate";
      break;
    default:
      return "ignored";
  }
  return event.type;
}

/** Contestation ou remboursement fait depuis Stripe : le patron est prévenu, la facture n'est pas changée à sa place. */
async function afterPayment(event: Stripe.ChargeDisputeCreatedEvent | Stripe.ChargeDisputeClosedEvent | Stripe.ChargeRefundedEvent, accountId: string) {
  const o = event.data.object;
  const pi = typeof o.payment_intent === "string" ? o.payment_intent : o.payment_intent?.id;
  if (!pi) return true;
  return withSystem(async (tx) => {
    const [p] = await tx.select().from(onlinePayments).where(and(eq(onlinePayments.paymentIntent, pi), eq(onlinePayments.accountId, accountId))).for("update");
    if (!p) return true;
    const fresh = await tx.insert(billingEvents).values({ providerEventId: event.id, type: event.type, companyId: p.companyId }).onConflictDoNothing().returning({ id: billingEvents.id });
    if (!fresh.length) return false;
    const [i] = await tx.select({ number: invoices.number }).from(invoices).where(eq(invoices.id, p.invoiceId));
    const tell = async (title: string, body: string) => notify(tx, p.companyId, await ownersOf(tx, p.companyId), { type: "invoice_difficulty", title, body, link: `/invoices/${p.invoiceId}`, priority: 1 });
    if (event.type === "charge.refunded") {
      const total = event.data.object.amount_refunded, charged = event.data.object.amount;
      // Ce que nous avons rendu nous-mêmes : avoirs et trop-perçu (sorti du montant compté).
      const ours = p.refundedCents + (charged - p.amountCents);
      if (total <= ours) return true;
      await tx.update(onlinePayments).set({ refundedCents: p.refundedCents + total - ours, updatedAt: new Date() }).where(eq(onlinePayments.id, p.id));
      await tell(`Facture ${i.number} : ${euros(total - ours)} remboursés`, "Faites un avoir du même montant, puis enregistrez ce remboursement dessus, pour que vos comptes restent justes.");
      return true;
    }
    const status = event.type === "charge.dispute.created" ? "open" : event.data.object.status === "lost" ? "lost" : "won";
    // Messages arrivés dans le désordre : une contestation terminée ne se rouvre pas.
    if (status === "open" && p.dispute) return true;
    await tx.update(onlinePayments).set({ dispute: status, updatedAt: new Date() }).where(eq(onlinePayments.id, p.id));
    // Paiement contesté : plus aucune échéance n'est débitée.
    const plan = status === "open" ? await activePlan(tx, p.invoiceId, true) : null;
    if (plan) await stopPlanTx(tx, await linkCtx(p.companyId, "paiement"), plan);
    const sum = euros(event.data.object.amount);
    await (status === "open" ? tell(`Facture ${i.number} : le client conteste son paiement`, `Sa banque a repris ${sum} en attendant. Répondez avant la date limite dans Paiement des factures, « Mon compte de paiement », avec le devis signé et les photos du chantier.`)
      : status === "lost" ? tell(`Facture ${i.number} : contestation perdue`, `${sum} ont été rendus au client. La facture reste notée payée dans BTP IA : voyez avec votre comptable comment réclamer cette somme.`)
        : tell(`Facture ${i.number} : contestation gagnée`, `${sum} vous sont rendus.`));
    return true;
  });
}
