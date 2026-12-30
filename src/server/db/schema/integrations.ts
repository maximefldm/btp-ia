import { boolean, index, integer, jsonb, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { companyId, createdAt, id, ts, updatedAt } from "./_common";
import { clients } from "./core";
import { invoices } from "./finance";

// ---------- Branchements par entreprise (WhatsApp, email, téléphone, e-facture) ----------

/**
 * Compte externe connecté par une entreprise cliente : SA boîte mail, SON WhatsApp Business, SON numéro.
 * Les jetons et mots de passe sont chiffrés (AES-256-GCM, lib/crypto) dans `secrets` et ne quittent jamais le serveur.
 * `externalId` sert au routage des webhooks entrants (numéro WhatsApp, numéro de téléphone, adresse email).
 */
export const companyConnections = pgTable(
  "company_connections",
  {
    id: id(),
    companyId: companyId(),
    // gmail | outlook | imap | whatsapp | phone | einvoice | meta_ads | google_ads | google_business | meta_social | linkedin | leboncoin | lead_emails
    provider: text("provider").notNull(),
    // connected | pending (WhatsApp, liaison en cours) | error | disconnected
    status: text("status").notNull().default("connected"),
    label: text("label"),
    externalId: text("external_id"),
    config: jsonb("config").$type<Record<string, unknown>>().notNull().default({}),
    secrets: text("secrets"),
    syncCursor: text("sync_cursor"),
    lastSyncAt: ts("last_sync_at"),
    lastError: text("last_error"),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("company_connections_provider_uq").on(t.companyId, t.provider), index("company_connections_ext_idx").on(t.provider, t.externalId)],
);

/** Boîte de réception unifiée : emails, WhatsApp, SMS et appels reçus (et réponses envoyées). */
export const inboxMessages = pgTable(
  "inbox_messages",
  {
    id: id(),
    companyId: companyId(),
    connectionId: uuid("connection_id").references(() => companyConnections.id, { onDelete: "set null" }),
    // email | whatsapp | sms | call
    channel: text("channel").notNull(),
    direction: text("direction").notNull().default("in"), // in | out
    externalId: text("external_id"),
    threadKey: text("thread_key"),
    fromAddr: text("from_addr"),
    fromName: text("from_name"),
    toAddr: text("to_addr"),
    subject: text("subject"),
    body: text("body").notNull().default(""),
    clientId: uuid("client_id").references(() => clients.id, { onDelete: "set null" }),
    status: text("status").notNull().default("new"), // new | read | archived
    meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}),
    aiAnalysis: jsonb("ai_analysis").$type<Record<string, unknown>>(),
    receivedAt: ts("received_at").notNull().defaultNow(),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("inbox_messages_ext_uq").on(t.companyId, t.channel, t.externalId),
    index("inbox_messages_list_idx").on(t.companyId, t.status, t.receivedAt),
    index("inbox_messages_thread_idx").on(t.companyId, t.threadKey),
  ],
);

/**
 * Avis de la fiche Google de l'entreprise. Copie de travail seulement : Google interdit de garder le contenu plus de 30 jours,
 * donc chaque ligne est relue chez Google (`fetchedAt`) ou effacée. Aucune moyenne calculée ici, on affiche celle de Google.
 */
export const googleReviews = pgTable(
  "google_reviews",
  {
    id: id(),
    companyId: companyId(),
    location: text("location").notNull(), // accounts/…/locations/…
    reviewId: text("review_id").notNull(),
    author: text("author"), // vide : avis anonyme
    rating: integer("rating").notNull(),
    comment: text("comment"),
    url: text("url"),
    postedAt: ts("posted_at").notNull(),
    // Réponse visible chez Google
    reply: text("reply"),
    replyAt: ts("reply_at"),
    replyState: text("reply_state"), // pending | approved | rejected
    edited: boolean("edited").notNull().default(false), // avis modifié après la réponse
    // Réponse préparée dans BTP IA
    draft: text("draft"),
    draftTries: integer("draft_tries").notNull().default(0),
    attention: text("attention"), // pourquoi une personne doit relire
    status: text("status").notNull().default("new"), // new | sending | answered | dismissed
    auto: boolean("auto").notNull().default(false), // réponse partie sans clic
    lastError: text("last_error"),
    fetchedAt: ts("fetched_at").notNull().defaultNow(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("google_reviews_ext_uq").on(t.companyId, t.reviewId), index("google_reviews_list_idx").on(t.companyId, t.status, t.postedAt)],
);

/** Dépôts de factures électroniques auprès de la plateforme agréée de l'entreprise. */
export const einvoiceSubmissions = pgTable(
  "einvoice_submissions",
  {
    id: id(),
    companyId: companyId(),
    invoiceId: uuid("invoice_id").notNull().references(() => invoices.id, { onDelete: "cascade" }),
    connectionId: uuid("connection_id").references(() => companyConnections.id, { onDelete: "set null" }),
    externalId: text("external_id"),
    // submitted | delivered | accepted | refused | paid | error
    status: text("status").notNull().default("submitted"),
    lastError: text("last_error"),
    history: jsonb("history").$type<{ at: string; status: string; detail?: string }[]>().notNull().default([]),
    submittedBy: uuid("submitted_by"),
    lastCheckedAt: ts("last_checked_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("einvoice_submissions_invoice_uq").on(t.invoiceId), index("einvoice_submissions_status_idx").on(t.companyId, t.status)],
);
