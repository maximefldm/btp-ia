import { boolean, index, integer, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import type { LiveEvent } from "../../lib/realtime";
import { createdAt, id, ts, updatedAt } from "./_common";

/** Formules commerciales (administration SaaS). Tables hors RLS, accès plateforme uniquement. */
export const plans = pgTable("plans", {
  id: id(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  priceMonthlyCents: integer("price_monthly_cents").notNull().default(0),
  modules: jsonb("modules").$type<string[]>().notNull().default([]), // vide = tous
  maxUsers: integer("max_users"),
  maxStorageMb: integer("max_storage_mb"),
  maxAiTokensMonthly: integer("max_ai_tokens_monthly"),
  maxWhatsappMonthly: integer("max_whatsapp_monthly"), // vide = plafond par défaut (lib/limits)
  maxVoiceMinutes: integer("max_voice_minutes"), // voix naturelle de l'assistant, par mois ; vide = plafond par défaut
  features: jsonb("features").$type<Record<string, boolean>>().notNull().default({}),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const subscriptions = pgTable("subscriptions", {
  id: id(),
  companyId: uuid("company_id").notNull().unique(),
  planId: uuid("plan_id").notNull(),
  status: text("status").notNull().default("trialing"), // trialing | active | past_due | cancelled
  currentPeriodEnd: ts("current_period_end"),
  // Paiement en ligne (Stripe) : identifiants côté prestataire, jamais de données de carte ici.
  providerCustomerId: text("provider_customer_id"),
  providerSubscriptionId: text("provider_subscription_id"),
  cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Événements reçus du prestataire de paiement : traitement unique (idempotence) et trace. */
export const billingEvents = pgTable("billing_events", {
  id: id(),
  providerEventId: text("provider_event_id").notNull().unique(),
  type: text("type").notNull(),
  companyId: uuid("company_id"),
  createdAt: createdAt(),
});

export const supportTickets = pgTable(
  "support_tickets",
  {
    id: id(),
    companyId: uuid("company_id"),
    userId: uuid("user_id"),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    status: text("status").notNull().default("open"), // open | answered | closed
    priority: integer("priority").notNull().default(2),
    kind: text("kind").notNull().default("question"), // question | problem | idea
    /** Page et appareil d'où part la demande, relevés à l'envoi. */
    context: text("context"),
    /** Photo ou capture jointe. */
    fileKey: text("file_key"),
    fileMime: text("file_mime"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("support_tickets_company_idx").on(t.companyId, t.createdAt)],
);

/** Échanges sur un ticket : client (entreprise) ou équipe BTP IA. */
export const supportTicketMessages = pgTable(
  "support_ticket_messages",
  {
    id: id(),
    ticketId: uuid("ticket_id").notNull().references(() => supportTickets.id, { onDelete: "cascade" }),
    authorUserId: uuid("author_user_id").notNull(),
    fromPlatform: boolean("from_platform").notNull().default(false),
    body: text("body").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("support_ticket_messages_ticket_idx").on(t.ticketId, t.createdAt)],
);

/**
 * Accès exceptionnel d'un admin plateforme aux données d'une entreprise : demandé par l'admin,
 * accordé par le patron, limité dans le temps, révocable, chaque consultation journalisée.
 */
export const supportAccessGrants = pgTable(
  "support_access_grants",
  {
    id: id(),
    companyId: uuid("company_id").notNull(),
    adminUserId: uuid("admin_user_id").notNull(),
    ticketId: uuid("ticket_id"),
    grantedByUserId: uuid("granted_by_user_id"), // patron de l'entreprise, à l'acceptation
    reason: text("reason").notNull(),
    durationHours: integer("duration_hours").notNull().default(24),
    approvedAt: ts("approved_at"),
    refusedAt: ts("refused_at"),
    expiresAt: ts("expires_at"),
    revokedAt: ts("revoked_at"),
    createdAt: createdAt(),
  },
  (t) => [index("support_access_company_idx").on(t.companyId, t.createdAt)],
);

/** Limiteur de débit partagé entre instances. Clé = empreinte SHA-256 (aucune donnée personnelle en clair). */
export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  resetAt: ts("reset_at").notNull(),
});

/** Événements du temps réel (identifiants seulement), relus par chaque instance puis effacés après quelques minutes. */
export const liveEvents = pgTable("live_events", {
  id: id(),
  payload: jsonb("payload").$type<LiveEvent>().notNull(),
  createdAt: createdAt(),
}, (t) => [index("live_events_created_idx").on(t.createdAt)]);

/** Conditions et contrat de données acceptés par une entreprise : une ligne par acceptation, jamais modifiée. */
export const termsAcceptances = pgTable(
  "terms_acceptances",
  {
    id: id(),
    companyId: uuid("company_id").notNull(),
    userId: uuid("user_id").notNull(),
    signer: text("signer").notNull(), // nom et email au moment de l'accord
    version: text("version").notNull(),
    textSha256: text("text_sha256").notNull(), // empreinte du texte exact affiché
    context: text("context").notNull(), // signup | company | subscription | website
    ip: text("ip"),
    createdAt: createdAt(),
  },
  (t) => [index("terms_acceptances_company_idx").on(t.companyId, t.createdAt)],
);
