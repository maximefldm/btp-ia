import { index, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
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
    source: text("source").notNull().default("manual"), // manual | import | referral | website | ai
    legalBasis: text("legal_basis").notNull().default("legitimate_interest"), // legitimate_interest (B2B) | consent
    status: text("status").notNull().default("new"), // new | contacted | replied | meeting | converted | refused | unsubscribed
    refusalReason: text("refusal_reason"),
    nextActionAt: ts("next_action_at"),
    lastContactAt: ts("last_contact_at"),
    clientId: uuid("client_id"),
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

export const prospectTouches = pgTable(
  "prospect_touches",
  {
    id: id(),
    companyId: companyId(),
    prospectId: uuid("prospect_id").notNull().references(() => prospects.id, { onDelete: "cascade" }),
    campaignId: uuid("campaign_id"),
    channel: text("channel").notNull(), // email | phone | linkedin | whatsapp | meeting | note
    direction: text("direction").notNull().default("out"), // out | in
    status: text("status").notNull().default("done"), // done | prepared | failed
    subject: text("subject"),
    body: text("body"),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
  },
  (t) => [index("prospect_touches_prospect_idx").on(t.prospectId, t.createdAt), index("prospect_touches_campaign_idx").on(t.campaignId)],
);
