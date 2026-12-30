import { bigint, boolean, index, integer, jsonb, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { companyId, createdAt, id, ts, updatedAt } from "./_common";

/** Outbox d'événements métier : écrits dans la même transaction que la modification. */
export const domainEvents = pgTable(
  "domain_events",
  {
    id: id(),
    companyId: companyId(),
    type: text("type").notNull(), // ex. site.created, quote.accepted, absence.created
    entityType: text("entity_type"),
    entityId: uuid("entity_id"),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    actorUserId: uuid("actor_user_id"),
    actorKind: text("actor_kind").notNull().default("user"),
    // Automatisations déjà traversées pour arriver à cet événement : empêche une automatisation de se redéclencher elle-même.
    automationChain: uuid("automation_chain").array().notNull().default([]),
    processedAt: ts("processed_at"),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    createdAt: createdAt(),
  },
  (t) => [index("domain_events_pending_idx").on(t.processedAt, t.createdAt), index("domain_events_entity_idx").on(t.entityType, t.entityId)],
);

export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    companyId: companyId(),
    userId: uuid("user_id").notNull(),
    type: text("type").notNull(),
    title: text("title").notNull(),
    body: text("body"),
    link: text("link"),
    priority: integer("priority").notNull().default(2),
    readAt: ts("read_at"),
    /** Copie par email selon les préférences : pending → sent | skipped. */
    emailStatus: text("email_status"),
    emailedAt: ts("emailed_at"),
    pushStatus: text("push_status"), // pending | sent | skipped

    createdAt: createdAt(),
  },
  (t) => [index("notifications_user_idx").on(t.userId, t.readAt, t.createdAt), index("notifications_email_idx").on(t.emailStatus, t.createdAt), index("notifications_push_idx").on(t.pushStatus, t.createdAt)],
);

export const notificationPreferences = pgTable(
  "notification_preferences",
  {
    id: id(),
    companyId: companyId(),
    userId: uuid("user_id").notNull(),
    type: text("type").notNull(),
    inApp: boolean("in_app").notNull().default(true),
    email: boolean("email").notNull().default(false),
    push: boolean("push").notNull().default(true),
    quietFrom: integer("quiet_from"),
    quietTo: integer("quiet_to"),
  },
  (t) => [uniqueIndex("notification_prefs_uq").on(t.companyId, t.userId, t.type)],
);

/** Alertes proactives, dédupliquées par clé (un problème = une alerte vivante). */
export const alerts = pgTable(
  "alerts",
  {
    id: id(),
    companyId: companyId(),
    key: text("key").notNull(), // ex. invoice_overdue:<id>
    type: text("type").notNull(),
    severity: integer("severity").notNull().default(2), // 1 urgent, 2 important, 3 info
    title: text("title").notNull(),
    body: text("body"),
    siteId: uuid("site_id"),
    entityType: text("entity_type"),
    entityId: uuid("entity_id"),
    suggestion: jsonb("suggestion").$type<{ text: string; tool?: string; input?: Record<string, unknown> }>(),
    status: text("status").notNull().default("open"), // open | acknowledged | resolved | dismissed
    occurrences: integer("occurrences").notNull().default(1),
    lastSeenAt: ts("last_seen_at").notNull().defaultNow(),
    resolvedAt: ts("resolved_at"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("alerts_key_uq").on(t.companyId, t.key), index("alerts_status_idx").on(t.companyId, t.status, t.severity)],
);

export const aiConversations = pgTable(
  "ai_conversations",
  {
    id: id(),
    companyId: companyId(),
    userId: uuid("user_id").notNull(),
    title: text("title"),
    siteId: uuid("site_id"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("ai_conversations_user_idx").on(t.companyId, t.userId, t.updatedAt)],
);

export const aiMessages = pgTable(
  "ai_messages",
  {
    id: id(),
    companyId: companyId(),
    conversationId: uuid("conversation_id").notNull().references(() => aiConversations.id, { onDelete: "cascade" }),
    role: text("role").notNull(), // user | assistant | tool
    content: text("content").notNull().default(""),
    // Appels d'outils effectués et leurs résultats réels
    toolCalls: jsonb("tool_calls").$type<{ id: string; name: string; input: unknown; result?: unknown; status: string }[]>(),
    agent: text("agent"),
    tokensIn: integer("tokens_in"),
    tokensOut: integer("tokens_out"),
    createdAt: createdAt(),
  },
  (t) => [index("ai_messages_conv_idx").on(t.conversationId, t.createdAt)],
);

/** Actions préparées par l'IA en attente de validation (niveau d'autonomie 2). */
export const aiPendingActions = pgTable(
  "ai_pending_actions",
  {
    id: id(),
    companyId: companyId(),
    userId: uuid("user_id").notNull(),
    conversationId: uuid("conversation_id"),
    agent: text("agent"),
    tool: text("tool").notNull(),
    input: jsonb("input").$type<Record<string, unknown>>().notNull(),
    summary: text("summary").notNull(),
    status: text("status").notNull().default("pending"), // pending | approved | rejected | executed | failed | expired
    result: jsonb("result").$type<unknown>(),
    decidedAt: ts("decided_at"),
    createdAt: createdAt(),
  },
  (t) => [index("ai_pending_user_idx").on(t.companyId, t.userId, t.status)],
);

/** Mémoire de l'entreprise : préférences, règles, habitudes, consultable et supprimable. */
export const aiMemories = pgTable(
  "ai_memories",
  {
    id: id(),
    companyId: companyId(),
    // site | owner_preference | company_rule | observed_habit | one_off
    scope: text("scope").notNull(),
    siteId: uuid("site_id"),
    userId: uuid("user_id"),
    key: text("key").notNull(),
    content: text("content").notNull(),
    confidence: integer("confidence").notNull().default(50), // 0..100
    active: boolean("active").notNull().default(true),
    source: jsonb("source").$type<{ type: string; id?: string }>(),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("ai_memories_company_idx").on(t.companyId, t.scope)],
);

export type AutomationStep =
  | { type: "action"; tool: string; input: Record<string, unknown>; requiresApproval?: boolean }
  | { type: "notify"; roles?: string[]; userIds?: string[]; title: string; body?: string }
  | { type: "delay"; minutes: number }
  | { type: "condition"; field: string; op: "eq" | "neq" | "gt" | "lt" | "exists"; value?: unknown; stopIfFalse?: boolean };

export interface AutomationActionLog { step: number; tool: string; at: string; result: Record<string, unknown>; undoneAt?: string; undoneBy?: string }

/** Moteur d'automatisations événementiel. */
export const automations = pgTable(
  "automations",
  {
    id: id(),
    companyId: companyId(),
    name: text("name").notNull(),
    description: text("description"),
    trigger: text("trigger").notNull(), // type d'événement ou "schedule"
    schedule: text("schedule"), // cron simplifié pour trigger=schedule
    conditions: jsonb("conditions").$type<AutomationStep[]>().notNull().default([]),
    steps: jsonb("steps").$type<AutomationStep[]>().notNull().default([]),
    enabled: boolean("enabled").notNull().default(true),
    system: boolean("system").notNull().default(false),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("automations_trigger_idx").on(t.companyId, t.trigger, t.enabled)],
);

/** Exécutions : unique (automation, événement) => idempotence. */
export const automationRuns = pgTable(
  "automation_runs",
  {
    id: id(),
    companyId: companyId(),
    automationId: uuid("automation_id").notNull().references(() => automations.id, { onDelete: "cascade" }),
    eventId: uuid("event_id"),
    idempotencyKey: text("idempotency_key").notNull(),
    status: text("status").notNull().default("running"), // running | waiting | waiting_approval | completed | failed | cancelled
    currentStep: integer("current_step").notNull().default(0),
    resumeAt: ts("resume_at"),
    log: jsonb("log").$type<{ at: string; step: number; message: string; ok: boolean }[]>().notNull().default([]),
    // Ce que chaque action a renvoyé : sert aux étapes suivantes ({{result.…}}) et au bouton « Défaire ».
    actions: jsonb("actions").$type<AutomationActionLog[]>().notNull().default([]),
    error: text("error"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("automation_runs_idem_uq").on(t.automationId, t.idempotencyKey), index("automation_runs_resume_idx").on(t.status, t.resumeAt)],
);

/** Tâches programmées des agents (brief quotidien, surveillance...). */
export const scheduledJobs = pgTable(
  "scheduled_jobs",
  {
    id: id(),
    companyId: companyId(),
    kind: text("kind").notNull(), // daily_brief | monitor | invoice_reminders
    hour: integer("hour"), // heure locale d'exécution
    enabled: boolean("enabled").notNull().default(true),
    lastRunAt: ts("last_run_at"),
    nextRunAt: ts("next_run_at"),
    lockedUntil: ts("locked_until"),
    config: jsonb("config").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("scheduled_jobs_uq").on(t.companyId, t.kind)],
);

export const dailyBriefs = pgTable(
  "daily_briefs",
  {
    id: id(),
    companyId: companyId(),
    day: text("day").notNull(), // YYYY-MM-DD
    content: jsonb("content").$type<Record<string, unknown>>().notNull(),
    summary: text("summary"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("daily_briefs_uq").on(t.companyId, t.day)],
);

export const aiUsage = pgTable(
  "ai_usage",
  {
    id: id(),
    companyId: companyId(),
    userId: uuid("user_id"),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    tokensIn: integer("tokens_in").notNull().default(0),
    tokensOut: integer("tokens_out").notNull().default(0),
    // Coût estimé en millionièmes de dollar (cache compris) : sert au plafond de dépense.
    costMicros: bigint("cost_micros", { mode: "number" }).notNull().default(0),
    // Durée parlée par la voix naturelle : sert aux minutes comprises dans la formule.
    voiceSeconds: integer("voice_seconds").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index("ai_usage_company_idx").on(t.companyId, t.createdAt), index("ai_usage_created_idx").on(t.createdAt)],
);

/**
 * Exécutions des agents spécialisés (arrière-plan ou délégation depuis le chat).
 * Une seule exécution « running » par entité : évite que deux agents agissent en même temps sur le même chantier.
 */
export const agentRuns = pgTable(
  "agent_runs",
  {
    id: id(),
    companyId: companyId(),
    agent: text("agent").notNull(),
    trigger: text("trigger").notNull(), // alert:<type> | delegation | event:<type>
    triggerKey: text("trigger_key"), // ex. clé d'alerte, pour ne pas relancer la même analyse
    entityType: text("entity_type"),
    entityId: uuid("entity_id"),
    chainId: uuid("chain_id"), // exécutions enchaînées par l'orchestrateur
    actingUserId: uuid("acting_user_id").notNull(), // utilisateur représenté (mêmes permissions)
    status: text("status").notNull().default("running"), // running | done | error | skipped
    instructions: text("instructions").notNull(),
    output: text("output"),
    actions: jsonb("actions").$type<{ name: string; status: string; summary?: string }[]>().notNull().default([]),
    tokensIn: integer("tokens_in").notNull().default(0),
    tokensOut: integer("tokens_out").notNull().default(0),
    error: text("error"),
    createdAt: createdAt(),
    finishedAt: ts("finished_at"),
  },
  (t) => [
    index("agent_runs_company_idx").on(t.companyId, t.createdAt),
    index("agent_runs_trigger_idx").on(t.companyId, t.triggerKey),
  ],
);

/** Scénarios de simulation enregistrés (aide à la décision), comparables entre eux. */
export const simulations = pgTable(
  "simulations",
  {
    id: id(),
    companyId: companyId(),
    userId: uuid("user_id").notNull(),
    name: text("name").notNull(),
    kind: text("kind").notNull(), // hire | new_site | equipment | presign | finance
    inputs: jsonb("inputs").$type<Record<string, unknown>>().notNull(),
    result: jsonb("result").$type<Record<string, unknown>>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("simulations_company_idx").on(t.companyId, t.createdAt)],
);

/**
 * Appareils qui parlent à l'assistant sans ouvrir l'application (raccourci du téléphone, puce, casque…).
 * Un jeton par appareil, affiché une seule fois ; seule son empreinte est gardée. Mêmes droits que la personne.
 */
export const assistantDevices = pgTable(
  "assistant_devices",
  {
    id: id(),
    companyId: companyId(),
    userId: uuid("user_id").notNull(),
    name: text("name").notNull(),
    tokenHash: text("token_hash").notNull(),
    // Conversation en cours, reprise si la personne reparle dans les minutes qui suivent.
    conversationId: uuid("conversation_id").references(() => aiConversations.id, { onDelete: "set null" }),
    lastUsedAt: ts("last_used_at"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("assistant_devices_token_uq").on(t.tokenHash), index("assistant_devices_user_idx").on(t.companyId, t.userId)],
);

/** Abonnements Web Push (un par appareil et navigateur). */
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: id(),
    companyId: companyId(),
    userId: uuid("user_id").notNull(),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    userAgent: text("user_agent"),
    createdAt: createdAt(),
    lastUsedAt: ts("last_used_at"),
  },
  (t) => [uniqueIndex("push_subscriptions_endpoint_uq").on(t.endpoint), index("push_subscriptions_user_idx").on(t.companyId, t.userId)],
);
