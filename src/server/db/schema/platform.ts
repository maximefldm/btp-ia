import { boolean, integer, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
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
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const supportTickets = pgTable("support_tickets", {
  id: id(),
  companyId: uuid("company_id"),
  userId: uuid("user_id"),
  subject: text("subject").notNull(),
  body: text("body").notNull(),
  status: text("status").notNull().default("open"),
  priority: integer("priority").notNull().default(2),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Accès exceptionnel d'un admin plateforme aux données d'une entreprise : autorisé, limité, journalisé. */
export const supportAccessGrants = pgTable("support_access_grants", {
  id: id(),
  companyId: uuid("company_id").notNull(),
  adminUserId: uuid("admin_user_id").notNull(),
  grantedByUserId: uuid("granted_by_user_id").notNull(), // patron de l'entreprise
  reason: text("reason").notNull(),
  expiresAt: ts("expires_at").notNull(),
  revokedAt: ts("revoked_at"),
  createdAt: createdAt(),
});
