import { boolean, index, integer, jsonb, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { companyId, createdAt, id, ts, updatedAt } from "./_common";
import { sites } from "./core";

/** Publication de l'entreprise pour ses propres réseaux (Facebook, Instagram, LinkedIn), à une heure choisie. */
export const socialPosts = pgTable(
  "social_posts",
  {
    id: id(),
    companyId: companyId(),
    siteId: uuid("site_id").references(() => sites.id, { onDelete: "set null" }),
    body: text("body").notNull().default(""),
    photoIds: jsonb("photo_ids").$type<string[]>().notNull().default([]), // documents, dans l'ordre d'affichage
    photosAllowed: boolean("photos_allowed").notNull().default(false), // accord des clients et personnes visibles, confirmé
    // draft | scheduled | done
    status: text("status").notNull().default("draft"),
    scheduledAt: ts("scheduled_at"),
    createdBy: uuid("created_by"),
    approvedBy: uuid("approved_by"), // qui a programmé
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("social_posts_list_idx").on(t.companyId, t.status, t.scheduledAt)],
);

/** Un réseau visé par une publication, et ce qu'il en est advenu. */
export const socialTargets = pgTable(
  "social_targets",
  {
    id: id(),
    companyId: companyId(),
    postId: uuid("post_id").notNull().references(() => socialPosts.id, { onDelete: "cascade" }),
    network: text("network").notNull(), // facebook | instagram | linkedin
    body: text("body"), // texte propre à ce réseau ; vide : celui de la publication
    auto: boolean("auto").notNull().default(false), // part seule ; sinon la personne est prévenue à l'heure et publie elle-même
    accountId: text("account_id"), // page visée au moment de la programmation
    accountName: text("account_name"),
    // waiting | sending (préparation, sans risque de doublon) | posting (dernière étape) | published | todo | failed | check | skipped
    status: text("status").notNull().default("waiting"),
    tries: integer("tries").notNull().default(0),
    retryAt: ts("retry_at"),
    externalId: text("external_id"),
    url: text("url"),
    lastError: text("last_error"),
    publishedAt: ts("published_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("social_targets_network_uq").on(t.postId, t.network), index("social_targets_status_idx").on(t.companyId, t.status)],
);
