import { boolean, date, index, integer, jsonb, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { companyId, createdAt, id, ts, updatedAt } from "./_common";
import { sites } from "./core";
import type { Permission } from "@/server/permissions/catalog";
import type { ExtraEstimate, FindingEvidence } from "@/lib/findings";

/**
 * Points relevés sur un chantier : incohérences entre documents et travaux qui semblent hors devis.
 * « certain » : deux données enregistrées se contredisent. « suspicion » : à vérifier par une personne.
 * Ce que l'IA lit dans un document est toujours une suspicion, jamais une erreur avérée.
 */
export const siteFindings = pgTable(
  "site_findings",
  {
    id: id(),
    companyId: companyId(),
    siteId: uuid("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"incoherence" | "extra_work">().notNull(),
    rule: text("rule").notNull(), // règle qui l'a trouvé, ou « ai »
    key: text("key").notNull(), // un même problème n'est relevé qu'une fois
    certainty: text("certainty").$type<"certain" | "suspicion">().notNull(),
    severity: integer("severity").notNull().default(2), // 1 grave, 2 à régler, 3 mineur
    title: text("title").notNull(),
    explanation: text("explanation").notNull(),
    proposal: text("proposal"),
    evidence: jsonb("evidence").$type<FindingEvidence[]>().notNull().default([]),
    estimate: jsonb("estimate").$type<ExtraEstimate>(), // travaux supplémentaires : coût et temps
    need: text("need").$type<Permission>(), // droit exigé pour le voir (montants, commandes…)
    source: text("source").$type<"rule" | "ai" | "manual">().notNull().default("rule"),
    status: text("status").$type<"open" | "confirmed" | "dismissed" | "resolved">().notNull().default("open"),
    // Vide avec un statut « resolved » : la cause a disparu d'elle-même.
    decidedBy: uuid("decided_by"),
    decidedAt: ts("decided_at"),
    decisionNote: text("decision_note"),
    taskId: uuid("task_id"),
    quoteId: uuid("quote_id"), // avenant ou devis complémentaire préparé
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("site_findings_key_uq").on(t.companyId, t.key), index("site_findings_site_idx").on(t.siteId, t.kind, t.status), index("site_findings_quote_idx").on(t.quoteId)],
);

/** Relevé quotidien d'un chantier : permet de voir si un écart se creuse ou se réduit. */
export const siteSnapshots = pgTable(
  "site_snapshots",
  {
    id: id(),
    companyId: companyId(),
    siteId: uuid("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    progress: integer("progress").notNull(),
    expectedProgress: integer("expected_progress"),
    lateDays: integer("late_days").notNull().default(0),
    minutes: integer("minutes").notNull().default(0), // pointées depuis le début
    spentCents: integer("spent_cents").notNull().default(0),
  },
  (t) => [uniqueIndex("site_snapshots_day_uq").on(t.siteId, t.day), index("site_snapshots_company_idx").on(t.companyId)],
);

/** Mémoire de l'entreprise : ce qui a marché, ce qui a coûté, et la solution trouvée. Propre à chaque entreprise. */
export const lessons = pgTable(
  "lessons",
  {
    id: id(),
    companyId: companyId(),
    siteId: uuid("site_id").references(() => sites.id, { onDelete: "set null" }),
    kind: text("kind").$type<"problem" | "method" | "supplier" | "material" | "client">().notNull().default("problem"),
    title: text("title").notNull(),
    problem: text("problem"),
    solution: text("solution").notNull(),
    workType: text("work_type"),
    source: jsonb("source").$type<{ type: "manual" | "site_event" | "finding"; id?: string }>().notNull(),
    active: boolean("active").notNull().default(true),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("lessons_company_idx").on(t.companyId, t.createdAt), index("lessons_site_idx").on(t.siteId)],
);
