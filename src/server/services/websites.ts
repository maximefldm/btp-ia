import "server-only";
import { companyOpen } from "../lib/trial";
import type Stripe from "stripe";
import { z } from "zod";
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { withSystem, type Tx } from "../db";
import { auditLogs, companies, companyWebsites, documents, googleReviews, memberships, subscriptions, users } from "../db/schema";
import { can, requirePerm, type Ctx } from "../permissions";
import type { PlatformAdmin } from "../auth/session";
import { record } from "../events/record";
import { notify } from "../events/processor";
import { AppError, notFound } from "../lib/errors";
import { sign } from "../lib/crypto";
import { photoVersion } from "../lib/photo-versions";
import { rateLimit } from "../lib/rate-limit";
import { storage } from "../lib/storage";
import { isTestCompany } from "../lib/testers";
import { cityOf, EMERGENCIES, EMERGENCY_KEYS, introFor, PARTS, QUALITY_MAX, REPLIES, REPLY_KEYS, slugify, starterFor, upToDate, WEBSITE_PRICE_HT, WEBSITE_SALE, yearsSince, type WebsiteContent } from "@/lib/website";
import { isStock, stock, type Picture, type SiteData } from "@/components/artisan-site/data";
import { dateFr, euros } from "@/lib/format";
import { isOwnDomain } from "@/lib/own-domain";
import { mutate, parse, read, zEmail, zId, zOptText, zText } from "./_base";
import { paymentReady } from "./connect-shop";
import { cardReady } from "./invoice-payments";
import { loadSaleSettings, offerOf, saleSettings, saveSaleSettings, termsLink, type SaleInput } from "./sale-settings";
import { acceptTerms } from "./terms";
import { recordLead } from "./leads";
import { audit } from "./platform";
import { appUrl, stripe } from "./subscription-billing";

/**
 * Site web de l'entreprise (D-056) : créé et vu gratuitement, payé une seule fois pour être mis en ligne.
 * L'hébergement est compris tant que l'entreprise est cliente. Rien ne se vend dans l'application des magasins.
 */
export type Website = typeof companyWebsites.$inferSelect;
export const canWebsite = (ctx: Ctx) => can(ctx, "admin.settings") && (ctx.role === "owner" || ctx.role === "admin");
function gate(ctx: Ctx) {
  requirePerm(ctx, "admin.settings");
  if (!canWebsite(ctx)) throw notFound("Site");
}

async function own(tx: Tx, ctx: Ctx): Promise<Website | undefined> {
  const [w] = await tx.select().from(companyWebsites).where(eq(companyWebsites.companyId, ctx.companyId));
  return w;
}
/** Photos de l'entreprise montrées sur le site : accueil, services et chantiers. */
const ownPhotos = (k: WebsiteContent) => [...new Set([k.hero, ...k.services.map((s) => s.photo), ...k.photos.flatMap((p) => [p.id, p.beforeId])].filter((x): x is string => !!x && !isStock(x)))];
export async function getWebsite(ctx: Ctx): Promise<Website | null> {
  gate(ctx);
  const w = await read(ctx, (tx) => own(tx, ctx));
  if (!w || w.content.hero) return w ?? null;
  const [c] = await withSystem((tx) => tx.select({ trades: companies.trades }).from(companies).where(eq(companies.id, ctx.companyId)));
  return { ...w, content: upToDate(w.content, c.trades) };
}

/* ---------- Contenu ---------- */

const zPhoto = z.union([zId, z.string().refine(isStock, "Photo à choisir")]);
const contentInput = z.object({
  brand: z.string().regex(/^#[0-9a-f]{6}$/i, "Couleur illisible"),
  headline: zText(90),
  intro: zText(400),
  city: zText(80),
  area: zText(120),
  phone: z.string().trim().min(6, "Téléphone à renseigner").max(30),
  email: z.string().trim().toLowerCase().pipe(z.email()),
  hero: zPhoto,
  services: z.array(z.object({ photo: zPhoto, title: zText(80), text: zText(400) })).min(1, "Gardez au moins un service").max(8),
  since: z.number().int().min(1900, "Année à vérifier").refine((y) => y <= new Date().getFullYear(), "Année à vérifier").nullish(),
  quality: z.array(z.object({ title: zText(60), text: zText(160) })).max(QUALITY_MAX, `Gardez ${QUALITY_MAX} engagements au plus`).optional(),
  reply: z.enum(REPLY_KEYS).nullish(),
  hours: zOptText(80),
  emergency: z.enum(EMERGENCY_KEYS).nullish(),
  freeQuote: z.boolean().optional(),
  jobs: z.array(z.enum(PARTS)).min(1, "Choisissez au moins un type de travaux"),
  photos: z.array(z.object({ id: zId, beforeId: zId.nullish(), title: zText(80), note: zOptText(160) })).max(12),
  photosAllowed: z.boolean(),
  follow: z.boolean(),
  reviews: z.boolean(),
  publisher: zText(120),
  mediator: zOptText(300),
  wantedDomain: z.string().trim().toLowerCase().regex(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.(?:fr|com|bzh|eu|net|paris|corsica|alsace)$/, "Adresse attendue, par exemple dupont-toiture.fr").nullish(),
});
export type WebsiteInput = z.input<typeof contentInput>;

/** Première version, faite avec ce que l'application sait déjà. */
export async function createWebsite(ctx: Ctx) {
  gate(ctx);
  const { company, email, taken } = await withSystem(async (tx) => {
    const [company] = await tx.select().from(companies).where(eq(companies.id, ctx.companyId));
    const [u] = await tx.select({ name: users.name, email: users.email }).from(users).where(eq(users.id, ctx.userId));
    const base = slugify(company.name);
    const taken = new Set((await tx.select({ s: companyWebsites.slug }).from(companyWebsites).where(or(eq(companyWebsites.slug, base), sql`${companyWebsites.slug} like ${`${base}-%`}`))).map((r) => r.s));
    return { company, email: u, taken };
  });
  const base = slugify(company.name);
  let slug = base;
  for (let i = 2; taken.has(slug); i++) slug = `${base}-${i}`;
  const s = starterFor(company.trades), city = cityOf(company.address);
  const content: WebsiteContent = {
    brand: s.brand, headline: city ? `${s.headline} à ${city}` : s.headline, intro: introFor(s.intro, city),
    city, area: city ? `${city} et environs` : "", phone: company.phone ?? "", email: company.email ?? email.email,
    hero: s.hero, services: s.services, jobs: s.jobs, photos: [], photosAllowed: false, follow: false, reviews: false, publisher: email.name, mediator: null, wantedDomain: null,
  };
  await mutate(ctx, async (tx) => {
    const done = await tx.insert(companyWebsites).values({ companyId: ctx.companyId, slug, content }).onConflictDoNothing().returning({ id: companyWebsites.id });
    if (done.length) await record(tx, ctx, { type: "website.created", entityType: "website", entityId: done[0].id });
  });
}

export async function saveWebsite(ctx: Ctx, input: WebsiteInput) {
  gate(ctx);
  const d = parse(contentInput, input);
  await mutate(ctx, async (tx) => {
    const w = await own(tx, ctx);
    if (!w) throw notFound("Site");
    const ids = ownPhotos(d);
    for (const id of ids) {
      const [doc] = await tx.select({ kind: documents.kind, gone: documents.deletedAt }).from(documents).where(eq(documents.id, id));
      if (!doc || doc.gone || doc.kind !== "photo") throw notFound("Photo");
    }
    if (w.published && ids.length && !d.photosAllowed) throw new AppError("Le site est en ligne : confirmez l'accord de vos clients pour montrer ces photos", "invalid");
    await tx.update(companyWebsites).set({ content: d }).where(eq(companyWebsites.id, w.id));
    await record(tx, ctx, { type: "website.updated", entityType: "website", entityId: w.id });
  });
}

/** Une fiche Google est reliée et des avis écrits sont relevés. */
export const hasGoogleReviews = async (ctx: Ctx) => (await read(ctx, (tx) => tx.select({ id: googleReviews.id }).from(googleReviews).where(isNotNull(googleReviews.comment)).limit(1))).length > 0;

/** Ce qui manque avant la mise en ligne : mentions obligatoires d'un site professionnel (loi du 21 juin 2004, art. 1-1). */
export async function missingFor(ctx: Ctx, w: Website) {
  const [c] = await withSystem((tx) => tx.select().from(companies).where(eq(companies.id, ctx.companyId)));
  const k = w.content;
  return [!k.mediator && !c.settings.legal?.mediator && "le médiateur de la consommation", !c.siret && "le SIRET", !c.address && "l'adresse de l'entreprise", !k.phone && "le téléphone", !k.city && "la ville", !k.publisher && "le responsable du site", ownPhotos(k).length > 0 && !k.photosAllowed && "l'accord de vos clients pour les photos"].filter((x): x is string => !!x);
}

export async function publishWebsite(ctx: Ctx, on: boolean) {
  gate(ctx);
  if (ctx.actor !== "user") throw new AppError("Seule une personne peut mettre le site en ligne", "forbidden");
  const w = await getWebsite(ctx);
  if (!w) throw notFound("Site");
  if (on) {
    if (!w.paidAt) throw new AppError("Le site se met en ligne une fois payé", "conflict");
    const missing = await missingFor(ctx, w);
    if (missing.length) throw new AppError(`Avant la mise en ligne, il manque : ${missing.join(", ")}`, "invalid");
  }
  await mutate(ctx, async (tx) => {
    await tx.update(companyWebsites).set({ published: on, publishedAt: on ? (w.publishedAt ?? new Date()) : w.publishedAt }).where(eq(companyWebsites.id, w.id));
    await record(tx, ctx, { type: on ? "website.published" : "website.unpublished", entityType: "website", entityId: w.id });
  });
}

/* ---------- Affichage ---------- */

type Company = typeof companies.$inferSelect;
/** Contenu prêt à afficher. `photo` donne l'adresse de chaque image : privée dans l'aperçu, publique en ligne. */
export function siteData(c: Company, w: Pick<Website, "content">, photo: (id: string) => string, reviews: SiteData["reviews"] = [], payUrl?: string): SiteData {
  const k = w.content, l = c.settings.legal ?? {};
  const who = [c.legalName || c.name, l.legalForm, l.capital && `capital de ${l.capital}`].filter(Boolean).join(", ");
  const picture = (p: string, alt: string): Picture => (isStock(p) ? stock(p) : { src: photo(p), alt });
  return {
    name: c.name, trade: c.trades.join(", "), city: k.city, area: k.area, phone: k.phone, email: k.email, address: c.address ?? undefined, brand: k.brand,
    headline: k.headline, intro: k.intro, hero: picture(k.hero, c.name), services: k.services.map((s) => ({ title: s.title, text: s.text, picture: picture(s.photo, s.title) })), jobs: k.jobs, follow: k.follow, payUrl,
    years: yearsSince(k.since) || undefined, quality: k.quality ?? [],
    reply: k.reply ? REPLIES[k.reply] : undefined, emergency: k.emergency ? EMERGENCIES[k.emergency] : undefined, hours: k.hours ?? undefined, freeQuote: k.freeQuote,
    works: k.photos.map((p) => ({ title: p.title, note: p.note ?? "", image: photo(p.id), before: p.beforeId ? photo(p.beforeId) : undefined })),
    pictureNote: [k.hero, ...k.services.map((s) => s.photo)].some(isStock) ? "Photos d'illustration." : undefined,
    reviews, reviewNote: "Avis publiés sur Google, les plus récents d'abord, bons ou mauvais. Nous ne vérifions pas que leurs auteurs ont été clients.",
    facts: [
      { label: "Zone d'intervention", value: k.area },
      ...(l.insurer ? [{ label: "Assurance décennale", value: [l.insurer, l.insurancePolicy && `contrat ${l.insurancePolicy}`, l.insuranceCoverage].filter(Boolean).join(", ") }] : []),
    ],
    legal: [
      `Éditeur : ${who}${c.siret ? `, SIRET ${c.siret}` : ""}${l.rcs ? `, ${l.rcs}` : ""}${c.vatNumber ? `, TVA ${c.vatNumber}` : ""}. Responsable de la publication : ${k.publisher}.`,
      "Hébergement : Vercel Inc., 440 N Barranca Avenue #4133, Covina, CA 91723, États-Unis. Site créé avec BTP IA.",
      ...([k.hero, ...k.services.map((s) => s.photo)].some(isStock) ? ["Certaines photos de l'accueil et des services sont des illustrations (Pexels). Elles ne montrent ni un chantier ni une personne de l'entreprise."] : []),
      ...(k.mediator || l.mediator ? [`Médiateur de la consommation : ${k.mediator || l.mediator}.`] : []),
      `Vos demandes sont lues par ${c.name} seule, pour y répondre, et effacées après 3 ans sans suite. Vous pouvez les consulter, les corriger ou les faire effacer en écrivant à ${k.email}, et saisir la CNIL. Aucun cookie de suivi.`,
    ],
  };
}

/** Photos encore présentes et avis récents. Google interdit de garder un avis plus de 30 jours sans le relire. */
async function show(tx: Tx, c: Company, raw: Website, photo: (id: string) => string) {
  const w = { ...raw, content: upToDate(raw.content, c.trades) }, ids = ownPhotos(w.content), first = starterFor(c.trades);
  const kept = new Set(ids.length ? (await tx.select({ id: documents.id }).from(documents).where(and(inArray(documents.id, ids), eq(documents.companyId, c.id), eq(documents.kind, "photo"), isNull(documents.deletedAt)))).map((d) => d.id) : []);
  const photos = w.content.photos.filter((p) => kept.has(p.id)).map((p) => ({ ...p, beforeId: p.beforeId && kept.has(p.beforeId) ? p.beforeId : null }));
  // Une photo supprimée des documents laisse la place à celle du métier.
  const here = (p: string, other: string) => (isStock(p) || kept.has(p) ? p : other);
  const reviews = w.content.reviews ? await tx.select().from(googleReviews).where(and(eq(googleReviews.companyId, c.id), sql`length(trim(coalesce(${googleReviews.comment}, ''))) > 0`, gte(googleReviews.fetchedAt, new Date(Date.now() - 30 * 86_400_000)))).orderBy(desc(googleReviews.postedAt)).limit(6) : [];
  const pay = (await cardReady(tx, c.id)) ? `${appUrl()}/payer?e=${w.slug}` : undefined;
  return siteData(c, { content: { ...w.content, photos, hero: here(w.content.hero, first.hero), services: w.content.services.map((s, i) => ({ ...s, photo: here(s.photo, first.services[i % first.services.length].photo) })) } }, photo, reviews.map((r) => ({ author: r.author ?? "Anonyme", text: r.comment!, stars: Math.min(5, Math.max(1, r.rating)), date: dateFr(r.postedAt) })), pay);
}

export async function previewWebsite(ctx: Ctx) {
  const w = await getWebsite(ctx);
  if (!w) return null;
  return withSystem(async (tx) => {
    const [c] = await tx.select().from(companies).where(eq(companies.id, ctx.companyId));
    return show(tx, c, w, (id) => `/api/documents/${id}?size=view`);
  });
}

/** Site en ligne, par son adresse chez nous ou par son nom de domaine. Payé, publié, entreprise toujours cliente. */
async function live(by: { slug: string } | { domain: string }) {
  const [r] = await withSystem((tx) => tx.select({ w: companyWebsites, c: companies }).from(companyWebsites).innerJoin(companies, eq(companies.id, companyWebsites.companyId)).leftJoin(subscriptions, eq(subscriptions.companyId, companies.id)).where(and(
    "slug" in by ? eq(companyWebsites.slug, by.slug) : eq(companyWebsites.domain, by.domain),
    eq(companyWebsites.published, true), isNotNull(companyWebsites.paidAt), companyOpen(), sql`coalesce(${subscriptions.status}, 'active') <> 'cancelled'`)));
  return r ?? null;
}
export async function publicWebsite(by: { slug: string } | { domain: string }) {
  const r = await live(by);
  return r && { slug: r.w.slug, domain: r.w.domain, site: await withSystem((tx) => show(tx, r.c, r.w, (id) => `/api/site-artisan/${r.w.slug}/${id}`)) };
}

/** Photo d'un site en ligne : seulement celles que l'entreprise a choisies, en version réduite et sans données cachées. */
export async function websitePhoto(slug: string, id: string) {
  const r = await live({ slug });
  if (!r || !zId.safeParse(id).success || !ownPhotos(upToDate(r.w.content, r.c.trades)).includes(id)) return null;
  const [doc] = await withSystem((tx) => tx.select().from(documents).where(and(eq(documents.id, id), eq(documents.companyId, r.c.id), sql`${documents.deletedAt} is null`)));
  if (!doc) return null;
  const v = await photoVersion(doc, "view");
  if (!v) return null;
  const { default: sharp } = await import("sharp");
  return sharp(v.bytes ?? (await storage().get(v.key)), { limitInputPixels: 220_000_000 }).rotate().resize(1800, 1800, { fit: "inside", withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
}

const quoteInput = z.object({ jobs: z.array(z.string().trim().max(60)).max(7), details: zText(2000), name: zText(120), phone: zOptText(30), email: zEmail, zip: z.string().trim().regex(/^\d{5}$/, "5 chiffres") })
  .refine((d) => d.phone || d.email, "laissez un téléphone ou un email");
/** Demande faite sur le site : elle devient un prospect et prévient les responsables. */
export async function websiteLead(slug: string, input: unknown) {
  const r = await live({ slug });
  if (!r) throw new AppError("Ce site n'est plus en ligne", "invalid");
  const d = parse(quoteInput, input);
  if (!(await rateLimit(`leadform:${r.c.id}`, 200, 86_400_000))) throw new AppError(`Trop de demandes aujourd'hui : appelez le ${r.w.content.phone}`, "limit");
  const externalId = `form:${sign([r.c.id, d.name, d.phone, d.email, d.details, new Date().toISOString().slice(0, 10)].join("|"))}`;
  await recordLead(r.c.id, { source: "website", externalId, name: d.name, phone: d.phone, email: d.email, city: d.zip, message: [d.jobs.length ? `Travaux : ${d.jobs.join(", ")}` : null, `Code postal : ${d.zip}`, d.details].filter(Boolean).join("\n") });
}

/* ---------- Paiement, une seule fois ---------- */

export const websiteOffer = () => offerOf(WEBSITE_SALE);

export async function buyWebsite(ctx: Ctx, terms: boolean) {
  gate(ctx);
  if (ctx.actor !== "user") throw new AppError("Seule une personne peut payer le site", "forbidden");
  if (!terms) throw new AppError("Acceptez les conditions de vente pour payer", "invalid");
  if (await isTestCompany(ctx.companyId)) throw new AppError("Compte de test : aucun paiement possible", "invalid");
  return withSystem(async (tx) => {
    const [w] = await tx.select().from(companyWebsites).where(eq(companyWebsites.companyId, ctx.companyId)).for("update");
    if (!w) throw notFound("Site");
    if (w.paidAt) throw new AppError("Le site est déjà payé", "conflict");
    const s = await saleSettings(tx, WEBSITE_SALE);
    if (!s?.salesOpen || !s.taxRateId || !paymentReady()) throw new AppError("Le paiement n'est pas encore ouvert", "conflict");
    if (w.checkoutId) {
      const old = await stripe().checkout.sessions.retrieve(w.checkoutId);
      if (old.status === "complete") throw new AppError("Le paiement est déjà parti : rechargez la page dans un instant", "conflict");
      if (old.status === "open") await stripe().checkout.sessions.expire(w.checkoutId);
    }
    const [u] = await tx.select({ email: users.email }).from(users).where(eq(users.id, ctx.userId));
    const [sub] = await tx.select({ customer: subscriptions.providerCustomerId }).from(subscriptions).where(eq(subscriptions.companyId, ctx.companyId));
    const session = await stripe().checkout.sessions.create({
      mode: "payment",
      allowed_payment_method_types: ["card"],
      client_reference_id: ctx.companyId,
      ...(sub?.customer ? { customer: sub.customer, customer_update: { name: "auto" as const, address: "auto" as const } } : { customer_email: u.email, customer_creation: "always" as const }),
      line_items: [{ quantity: 1, tax_rates: [s.taxRateId], price_data: { currency: "eur", unit_amount: WEBSITE_PRICE_HT, tax_behavior: "exclusive", product_data: { name: "Site web, payé une seule fois" } } }],
      invoice_creation: { enabled: true },
      metadata: { kind: "website", websiteId: w.id, companyId: ctx.companyId },
      tax_id_collection: { enabled: true },
      billing_address_collection: "required",
      locale: "fr",
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      success_url: `${appUrl()}/site-web?paiement=ok`,
      cancel_url: `${appUrl()}/site-web?paiement=annule`,
    });
    if (!session.url) throw new AppError("Page de paiement indisponible", "invalid");
    await acceptTerms(tx, { companyId: ctx.companyId, userId: ctx.userId, context: "website" });
    await tx.update(companyWebsites).set({ checkoutId: session.id }).where(eq(companyWebsites.id, w.id));
    await tx.insert(auditLogs).values({ companyId: ctx.companyId, userId: ctx.userId, actor: "user", action: "website.payment_opened", entityType: "website", entityId: w.id, data: { htCents: WEBSITE_PRICE_HT, terms: termsLink(s) } });
    return session.url;
  });
}

/** Paiement confirmé par Stripe (webhook signé, traité une seule fois). Renvoie le message à donner à l'administration. */
export async function applyWebsitePayment(tx: Tx, cs: Stripe.Checkout.Session): Promise<{ companyId: string | null; tell: string } | null> {
  const m = cs.metadata ?? {};
  if (m.kind !== "website" || cs.payment_status !== "paid" || !zId.safeParse(m.websiteId).success) return null;
  const [w] = await tx.select().from(companyWebsites).where(eq(companyWebsites.id, m.websiteId)).for("update");
  if (!w || w.paidAt || w.checkoutId !== cs.id) return { companyId: w?.companyId ?? null, tell: `À rembourser dans Stripe : paiement de site web en double ou sans site (${cs.id}).` };
  await tx.update(companyWebsites).set({ paidAt: new Date(), paidHtCents: cs.amount_subtotal ?? WEBSITE_PRICE_HT, paidTtcCents: cs.amount_total ?? null, paymentIntent: typeof cs.payment_intent === "string" ? cs.payment_intent : (cs.payment_intent?.id ?? null) }).where(eq(companyWebsites.id, w.id));
  await tx.insert(auditLogs).values({ companyId: w.companyId, actor: "system", action: "website.paid", entityType: "website", entityId: w.id, data: { ttcCents: cs.amount_total } });
  const chiefs = await tx.select({ u: memberships.userId }).from(memberships).where(and(eq(memberships.companyId, w.companyId), eq(memberships.role, "owner"), eq(memberships.status, "active")));
  await notify(tx, w.companyId, chiefs.map((c) => c.u), { type: "website.paid", title: "Votre site web est prêt", body: "Relisez-le une dernière fois, puis mettez-le en ligne.", link: "/site-web", priority: 1 });
  const [c] = await tx.select({ name: companies.name }).from(companies).where(eq(companies.id, w.companyId));
  return { companyId: w.companyId, tell: `${c?.name ?? "Une entreprise"} a payé son site web (${euros(cs.amount_total ?? 0)} TTC).${w.content.wantedDomain ? ` Adresse à acheter à son nom : ${w.content.wantedDomain}.` : ""}` };
}

/** Prévient l'administration. Sans service d'email, la page d'administration suffit. */
export async function tellWebsiteSale(text: string) {
  const to = await withSystem((tx) => tx.select({ email: users.email }).from(users).where(eq(users.isPlatformAdmin, true)));
  const { sendEmail } = await import("../integrations/email");
  for (const { email } of to) await sendEmail({ to: email, subject: "Site web vendu", text: `${text}\n\n${appUrl()}/admin/sites` }).catch(() => {});
}

/* ---------- Administration de la plateforme ---------- */

export const adminWebsites = () => withSystem((tx) => tx.select({ w: companyWebsites, name: companies.name, siret: companies.siret, address: companies.address }).from(companyWebsites).innerJoin(companies, eq(companies.id, companyWebsites.companyId)).orderBy(desc(companyWebsites.paidAt), asc(companies.name)).limit(300));
export const loadWebsiteSettings = () => loadSaleSettings(WEBSITE_SALE);
export const saveWebsiteSettings = (admin: PlatformAdmin, input: SaleInput) => saveSaleSettings(admin, WEBSITE_SALE, input);

const domainInput = z.object({ id: zId, domain: z.string().trim().toLowerCase().max(100).transform((v) => v.replace(/^www\./, "")).pipe(z.string().regex(/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/, "Adresse attendue, par exemple dupont-toiture.fr")).nullish() });
/** L'adresse a été achetée au nom de l'artisan et reliée à l'hébergement : son site y répond. */
export async function setWebsiteDomain(admin: PlatformAdmin, input: z.input<typeof domainInput>) {
  const d = parse(domainInput, input);
  await withSystem(async (tx) => {
    const [w] = await tx.select().from(companyWebsites).where(eq(companyWebsites.id, d.id)).for("update");
    if (!w) throw notFound("Site");
    if (d.domain && (d.domain === new URL(appUrl()).hostname || isOwnDomain(d.domain))) throw new AppError("C'est l'adresse de BTP IA", "invalid");
    if (d.domain && !w.paidAt) throw new AppError("Ce site n'est pas payé : n'achetez pas son adresse", "conflict");
    if (d.domain && (await tx.select({ id: companyWebsites.id }).from(companyWebsites).where(and(eq(companyWebsites.domain, d.domain), ne(companyWebsites.id, w.id)))).length) throw new AppError("Cette adresse sert déjà à un autre site", "conflict");
    await tx.update(companyWebsites).set({ domain: d.domain ?? null }).where(eq(companyWebsites.id, w.id));
    await audit(tx, admin, w.companyId, "platform.website_domain", { domain: d.domain ?? null }, { type: "website", id: w.id });
  });
}
