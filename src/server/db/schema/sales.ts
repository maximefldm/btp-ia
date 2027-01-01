import { boolean, doublePrecision, index, integer, jsonb, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import type { WebsiteContent } from "@/lib/website";
import { companyId, createdAt, deletedAt, id, ts, updatedAt } from "./_common";

/**
 * Prospection (email en priorité). Données minimales, base légale tracée, opposition respectée,
 * purge automatique des prospects inactifs depuis 3 ans (recommandation CNIL).
 */
export const prospects = pgTable(
  "prospects",
  {
    id: id(),
    companyId: companyId(),
    kind: text("kind").notNull().default("company"), // company | individual
    name: text("name").notNull(),
    contactName: text("contact_name"),
    email: text("email"),
    phone: text("phone"),
    city: text("city"),
    segment: text("segment"), // ex. syndic, architecte, particulier rénovation
    source: text("source").notNull().default("manual"), // manual | import | referral | website | ai | meta | google | leboncoin | platform | facebook_group | tender
    legalBasis: text("legal_basis").notNull().default("legitimate_interest"), // legitimate_interest (B2B) | consent | request (la personne nous a écrit : on répond, sans campagne)
    consentAt: ts("consent_at"), // date de l'accord préalable : sans elle, aucun email de campagne
    consentSource: text("consent_source"), // où et comment l'accord a été donné (preuve)
    status: text("status").notNull().default("new"), // new | contacted | replied | meeting | converted | refused | unsubscribed
    refusalReason: text("refusal_reason"),
    nextActionAt: ts("next_action_at"),
    lastContactAt: ts("last_contact_at"),
    clientId: uuid("client_id"),
    adCampaignId: uuid("ad_campaign_id"), // publicité à l'origine de la demande
    notes: text("notes"),
    optedOutAt: ts("opted_out_at"),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (t) => [index("prospects_company_idx").on(t.companyId, t.status), index("prospects_email_idx").on(t.companyId, t.email)],
);

export const prospectCampaigns = pgTable("prospect_campaigns", {
  id: id(),
  companyId: companyId(),
  name: text("name").notNull(),
  segment: jsonb("segment").$type<{ segment?: string | null; city?: string | null; statuses?: string[] }>().notNull().default({}),
  subject: text("subject").notNull(),
  body: text("body").notNull(), // variables : {{nom}}, {{contact}}, {{ville}}
  status: text("status").notNull().default("draft"), // draft | sent
  approvedBy: uuid("approved_by"),
  sentAt: ts("sent_at"),
  createdBy: uuid("created_by"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/**
 * Publicités et annonces : Facebook/Instagram et Google sont créées sur le compte publicitaire de l'entreprise,
 * Leboncoin et les groupes Facebook (pas d'API de dépôt pour les artisans) sont préparés puis publiés à la main.
 */
export const adCampaigns = pgTable(
  "ad_campaigns",
  {
    id: id(),
    companyId: companyId(),
    channel: text("channel").notNull(), // meta | google | leboncoin | facebook_group
    name: text("name").notNull(),
    status: text("status").notNull().default("draft"), // draft | launching | active | paused | ended | error
    headline: text("headline").notNull(), // Google : un titre par ligne
    body: text("body").notNull(), // Google : une description par ligne
    keywords: jsonb("keywords").$type<string[]>().notNull().default([]),
    photoIds: jsonb("photo_ids").$type<string[]>().notNull().default([]), // une photo, ou avant puis après
    city: text("city"),
    latitude: doublePrecision("latitude"),
    longitude: doublePrecision("longitude"),
    radiusKm: integer("radius_km").notNull().default(25),
    budgetCents: integer("budget_cents").notNull().default(0), // budget TOTAL, jamais dépassé
    days: integer("days").notNull().default(14),
    landingUrl: text("landing_url"),
    publishedUrl: text("published_url"),
    external: jsonb("external").$type<AdExternal>().notNull().default({}),
    stats: jsonb("stats").$type<AdStats>().notNull().default({}),
    statsAt: ts("stats_at"),
    lastError: text("last_error"),
    approvedBy: uuid("approved_by"),
    launchedAt: ts("launched_at"),
    endsAt: ts("ends_at"),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("ad_campaigns_company_idx").on(t.companyId, t.status)],
);
export interface AdExternal { accountId?: string; loginId?: string; pageId?: string; campaign?: string; formId?: string; adSetId?: string; adId?: string }
export interface AdStats { spendCents?: number; impressions?: number; clicks?: number }

/**
 * Site web de l'entreprise, option payée en une fois (D-056). Une seule ligne par entreprise : le contenu, l'adresse et le paiement.
 * Le site n'est visible que payé, publié, et tant que l'entreprise est cliente.
 */
export const companyWebsites = pgTable("company_websites", {
  id: id(),
  companyId: companyId().unique(),
  slug: text("slug").notNull().unique(),
  content: jsonb("content").$type<WebsiteContent>().notNull(),
  published: boolean("published").notNull().default(false),
  publishedAt: ts("published_at"),
  domain: text("domain").unique(), // adresse au nom de l'artisan, posée par l'administration une fois achetée et reliée
  checkoutId: text("checkout_id"),
  paidAt: ts("paid_at"),
  paidHtCents: integer("paid_ht_cents"),
  paidTtcCents: integer("paid_ttc_cents"),
  paymentIntent: text("payment_intent"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/**
 * Annonces de gens qui cherchent une entreprise : appels d'offres publics (BOAMP), alertes et demandes reçues par email
 * de Leboncoin et des plateformes. reply_to = la personne peut être jointe par email : la réponse peut partir de BTP IA.
 */
export const jobAds = pgTable(
  "job_ads",
  {
    id: id(),
    companyId: companyId(),
    source: text("source").notNull(), // boamp | leboncoin | platform
    externalId: text("external_id").notNull(),
    title: text("title").notNull(),
    description: text("description"),
    buyer: text("buyer"), // acheteur public, nom de la personne ou site d'origine
    department: text("department"),
    url: text("url"),
    publishedAt: ts("published_at"),
    deadlineAt: ts("deadline_at"),
    matched: jsonb("matched").$type<string[]>().notNull().default([]), // mots-clés reconnus
    status: text("status").notNull().default("new"), // new | sending | answered | dismissed
    replyTo: text("reply_to"),
    inboxMessageId: uuid("inbox_message_id"), // email d'origine, pour répondre dans le fil
    prospectId: uuid("prospect_id"),
    reply: text("reply"),
    auto: boolean("auto").notNull().default(false), // réponse partie sans clic
    answeredAt: ts("answered_at"),
    lastError: text("last_error"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("job_ads_ext_uq").on(t.companyId, t.externalId), index("job_ads_company_idx").on(t.companyId, t.status)],
);

export const prospectTouches = pgTable(
  "prospect_touches",
  {
    id: id(),
    companyId: companyId(),
    prospectId: uuid("prospect_id").notNull().references(() => prospects.id, { onDelete: "cascade" }),
    campaignId: uuid("campaign_id"),
    channel: text("channel").notNull(), // email | phone | linkedin | whatsapp | meeting | note | form
    direction: text("direction").notNull().default("out"), // out | in
    status: text("status").notNull().default("done"), // done | prepared | failed
    subject: text("subject"),
    body: text("body"),
    externalId: text("external_id"), // identifiant de la demande chez la plateforme : évite les doublons
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("prospect_touches_ext_uq").on(t.companyId, t.externalId), index("prospect_touches_prospect_idx").on(t.prospectId, t.createdAt), index("prospect_touches_campaign_idx").on(t.campaignId)],
);

/**
 * Accord ou refus (STOP) d'un contact, par canal et par adresse. Un STOP bloque tout envoi sur ce canal,
 * quel que soit l'endroit d'où il part. L'adresse est normalisée puis gardée sous forme d'empreinte (HMAC) : la preuve reste sans conserver la donnée.
 */
export const contactPermissions = pgTable(
  "contact_permissions",
  {
    id: id(),
    companyId: companyId(),
    channel: text("channel").notNull(), // email | sms | whatsapp
    addressHash: text("address_hash").notNull(),
    status: text("status").notNull(), // granted | stopped
    source: text("source").notNull(), // ex. « A écrit en premier », « Réponse STOP », « Devis signé le 12/01 »
    recordedBy: uuid("recorded_by"),
    recordedAt: ts("recorded_at").notNull().defaultNow(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("contact_permissions_uq").on(t.companyId, t.channel, t.addressHash)],
);
