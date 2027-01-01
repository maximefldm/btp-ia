import { boolean, date, doublePrecision, index, integer, jsonb, pgTable, text, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { companyId, createdAt, deletedAt, id, ts, updatedAt } from "./_common";
import { sql } from "drizzle-orm";
import { clients, sites } from "./core";
import { inboxMessages } from "./integrations";
import { calls, siteDrawings } from "./operations";
import type { Permission } from "@/server/permissions/catalog";
import type { ComparisonPoint } from "@/lib/quality";
import type { EvidenceKind, EvidenceNature } from "@/lib/evidence";
import type { CaptureAction, CapturePoint } from "@/lib/capture";
import type { NoteAction, NoteLine, NotePoint, NoteStatus } from "@/lib/call-notes";
import type { DrawingData } from "@/lib/drawing";
import type { RiskCertainty, RiskDatum } from "@/lib/risks";
import type { SourcingNeed, SourcingResult, SourcingWeights } from "@/lib/sourcing";

// ---------- Contrôle qualité par photos ----------

/** Endroit suivi d'un chantier (« Salle de bains, mur nord ») : ses photos se comparent dans le temps. */
export const siteZones = pgTable(
  "site_zones",
  {
    id: id(),
    companyId: companyId(),
    siteId: uuid("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    expected: text("expected"), // ce qui est demandé à cet endroit : consigne comparée aux photos
    // Pièce du plan dessiné : l'endroit devient une zone du jumeau numérique
    drawingId: uuid("drawing_id"),
    roomId: text("room_id"),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (t) => [index("site_zones_site_idx").on(t.siteId), index("site_zones_company_idx").on(t.companyId), uniqueIndex("site_zones_room_uq").on(t.drawingId, t.roomId).where(sql`${t.deletedAt} is null`)],
);

/** Avancement déclaré d'une zone. Chaque déclaration est gardée : c'est ce qui permet de revoir l'état à une date. */
export const zoneProgress = pgTable(
  "zone_progress",
  {
    id: id(),
    companyId: companyId(),
    siteId: uuid("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
    zoneId: uuid("zone_id").notNull().references(() => siteZones.id, { onDelete: "cascade" }),
    progress: integer("progress").notNull(), // 0 à 100
    note: text("note"),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
  },
  (t) => [index("zone_progress_zone_idx").on(t.zoneId, t.createdAt), index("zone_progress_site_idx").on(t.siteId), index("zone_progress_company_idx").on(t.companyId)],
);

/** Matériau posé dans une zone : ce qu'il faudra retrouver pour réparer ou rénover. */
export const zoneMaterials = pgTable(
  "zone_materials",
  {
    id: id(),
    companyId: companyId(),
    siteId: uuid("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
    zoneId: uuid("zone_id").references(() => siteZones.id, { onDelete: "set null" }),
    label: text("label").notNull(),
    brand: text("brand"),
    reference: text("reference"), // référence, teinte, numéro de bain
    quantity: doublePrecision("quantity"),
    unit: text("unit"),
    supplierId: uuid("supplier_id"),
    placedOn: date("placed_on"),
    documentId: uuid("document_id"), // fiche technique ou photo de l'étiquette
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("zone_materials_site_idx").on(t.siteId), index("zone_materials_zone_idx").on(t.zoneId), index("zone_materials_company_idx").on(t.companyId)],
);

/** Plan dessiné tel qu'il était avant une modification. */
export const drawingVersions = pgTable(
  "drawing_versions",
  {
    id: id(),
    companyId: companyId(),
    drawingId: uuid("drawing_id").notNull().references(() => siteDrawings.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    name: text("name").notNull(),
    data: jsonb("data").$type<DrawingData>().notNull(),
    savedBy: uuid("saved_by"), // auteur de la modification qui a remplacé cette version
    createdAt: createdAt(),
  },
  (t) => [index("drawing_versions_drawing_idx").on(t.drawingId, t.version), index("drawing_versions_company_idx").on(t.companyId)],
);

/** Comparaison de photos d'un même endroit, ou d'une photo avec une consigne ou un document. Toujours à vérifier par une personne. */
export const photoComparisons = pgTable(
  "photo_comparisons",
  {
    id: id(),
    companyId: companyId(),
    siteId: uuid("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
    zoneId: uuid("zone_id").references(() => siteZones.id, { onDelete: "set null" }),
    kind: text("kind").$type<"time" | "reference">().notNull(),
    photoIds: jsonb("photo_ids").$type<string[]>().notNull(), // de la plus ancienne à la plus récente
    referenceId: uuid("reference_id"), // document comparé
    instruction: text("instruction"), // consigne comparée
    summary: text("summary").notNull(),
    unsure: text("unsure"), // ce que les photos ne permettent pas de dire
    points: jsonb("points").$type<ComparisonPoint[]>().notNull().default([]),
    model: text("model"),
    reviewedBy: uuid("reviewed_by"),
    reviewedAt: ts("reviewed_at"),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
  },
  (t) => [index("photo_comparisons_site_idx").on(t.siteId, t.createdAt), index("photo_comparisons_zone_idx").on(t.zoneId), index("photo_comparisons_company_idx").on(t.companyId)],
);

// ---------- Fournisseurs ----------

/** Avis de l'équipe sur une livraison : qualité des produits et du service. */
export const supplierReviews = pgTable(
  "supplier_reviews",
  {
    id: id(),
    companyId: companyId(),
    supplierId: uuid("supplier_id").notNull(),
    purchaseOrderId: uuid("purchase_order_id"),
    quality: integer("quality").notNull(), // 1 à 5
    service: integer("service"), // 1 à 5
    comment: text("comment"),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
  },
  (t) => [index("supplier_reviews_supplier_idx").on(t.companyId, t.supplierId), uniqueIndex("supplier_reviews_order_uq").on(t.purchaseOrderId, t.createdBy)],
);

/** Comparaison gardée : le besoin, les données utilisées ce jour-là, la recommandation et le choix de la personne. */
export const supplierComparisons = pgTable(
  "supplier_comparisons",
  {
    id: id(),
    companyId: companyId(),
    siteId: uuid("site_id").references(() => sites.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    neededOn: date("needed_on"),
    needs: jsonb("needs").$type<SourcingNeed[]>().notNull(),
    weights: jsonb("weights").$type<SourcingWeights>().notNull(),
    result: jsonb("result").$type<SourcingResult>().notNull(),
    recommendedId: uuid("recommended_id"),
    chosenId: uuid("chosen_id"),
    chosenWhy: text("chosen_why"),
    chosenBy: uuid("chosen_by"),
    chosenAt: ts("chosen_at"),
    purchaseOrderId: uuid("purchase_order_id"),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
  },
  (t) => [index("supplier_comparisons_company_idx").on(t.companyId, t.createdAt), index("supplier_comparisons_site_idx").on(t.siteId)],
);

// ---------- Matériaux et déchets ----------

/** Matériau en trop sur un chantier ou au dépôt, réutilisable ailleurs. */
export const materialSurplus = pgTable(
  "material_surplus",
  {
    id: id(),
    companyId: companyId(),
    siteId: uuid("site_id").references(() => sites.id, { onDelete: "set null" }), // vide : au dépôt
    stockItemId: uuid("stock_item_id"),
    label: text("label").notNull(),
    unit: text("unit").notNull().default("u"),
    quantity: doublePrecision("quantity").notNull(),
    remaining: doublePrecision("remaining").notNull(),
    unitCostCents: integer("unit_cost_cents"),
    condition: text("condition").$type<"new" | "opened" | "used">().notNull().default("new"),
    place: text("place"),
    documentId: uuid("document_id"),
    status: text("status").$type<"available" | "gone">().notNull().default("available"),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("material_surplus_company_idx").on(t.companyId, t.status), index("material_surplus_site_idx").on(t.siteId)],
);

/** Sortie d'un surplus : transfert à un autre chantier, retour au dépôt, reprise par le fournisseur, don ou déchet. */
export const surplusMoves = pgTable(
  "surplus_moves",
  {
    id: id(),
    companyId: companyId(),
    surplusId: uuid("surplus_id").notNull().references(() => materialSurplus.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"transfer" | "depot" | "returned" | "given" | "waste">().notNull(),
    toSiteId: uuid("to_site_id").references(() => sites.id, { onDelete: "set null" }),
    quantity: doublePrecision("quantity").notNull(),
    savedCents: integer("saved_cents"), // achat évité, au coût d'achat enregistré
    status: text("status").$type<"proposed" | "done" | "refused">().notNull().default("done"),
    note: text("note"),
    createdBy: uuid("created_by"),
    decidedBy: uuid("decided_by"),
    decidedAt: ts("decided_at"),
    createdAt: createdAt(),
  },
  (t) => [index("surplus_moves_surplus_idx").on(t.surplusId), index("surplus_moves_company_idx").on(t.companyId, t.createdAt), index("surplus_moves_site_idx").on(t.toSiteId)],
);

/** Déchets évacués d'un chantier, avec leur destination et leur bordereau. */
export const wasteRecords = pgTable(
  "waste_records",
  {
    id: id(),
    companyId: companyId(),
    siteId: uuid("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
    category: text("category").notNull(), // lib/materials : WASTE_CATEGORIES
    quantity: doublePrecision("quantity").notNull(),
    unit: text("unit").$type<"kg" | "t" | "m3">().notNull(),
    outcome: text("outcome").$type<"reused" | "recycled" | "recovered" | "landfill" | "unknown">().notNull().default("unknown"),
    destination: text("destination"), // déchèterie, centre de tri
    costCents: integer("cost_cents"),
    removedOn: date("removed_on").notNull(),
    documentId: uuid("document_id"), // bon ou bordereau de dépôt
    note: text("note"),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
  },
  (t) => [index("waste_records_site_idx").on(t.siteId, t.removedOn), index("waste_records_company_idx").on(t.companyId, t.removedOn)],
);

// ---------- Fin de chantier ----------

/** Équipement posé chez le client : référence, notice, garantie du fabricant, entretien. */
export const installedEquipment = pgTable(
  "installed_equipment",
  {
    id: id(),
    companyId: companyId(),
    siteId: uuid("site_id").references(() => sites.id, { onDelete: "cascade" }), // vide : déjà là avant les travaux
    buildingId: uuid("building_id"), // renseigné seulement sans chantier ; sinon le bâtiment est celui du chantier
    zoneId: uuid("zone_id").references(() => siteZones.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    brand: text("brand"),
    model: text("model"),
    serial: text("serial"),
    place: text("place"),
    supplierId: uuid("supplier_id"),
    installedOn: date("installed_on"),
    warrantyMonths: integer("warranty_months"), // garantie du fabricant
    maintenance: text("maintenance"),
    careMonths: integer("care_months"), // entretien à faire tous les X mois
    lastCareOn: date("last_care_on"),
    noticeId: uuid("notice_id"), // notice ou fiche technique
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("installed_equipment_site_idx").on(t.siteId), index("installed_equipment_building_idx").on(t.buildingId), index("installed_equipment_company_idx").on(t.companyId)],
);

/** Dossier de fin de chantier : assemblé tout seul, complété et remis par une personne. */
export const siteHandovers = pgTable(
  "site_handovers",
  {
    id: id(),
    companyId: companyId(),
    siteId: uuid("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
    status: text("status").$type<"draft" | "delivered">().notNull().default("draft"),
    receptionOn: date("reception_on"), // date de réception des travaux : départ des garanties légales
    receptionReserves: boolean("reception_reserves").notNull().default(false),
    intro: text("intro"),
    excluded: jsonb("excluded").$type<string[]>().notNull().default([]), // documents retirés du dossier
    notNeeded: jsonb("not_needed").$type<string[]>().notNull().default([]), // rubriques sans objet
    documentIds: jsonb("document_ids").$type<string[]>().notNull().default([]), // figés à la remise
    tokenHash: text("token_hash"),
    expiresAt: ts("expires_at"),
    openedAt: ts("opened_at"),
    deliveredAt: ts("delivered_at"),
    deliveredBy: uuid("delivered_by"),
    recipientName: text("recipient_name"),
    recipientEmail: text("recipient_email"),
    pdfId: uuid("pdf_id"),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("site_handovers_site_uq").on(t.siteId), uniqueIndex("site_handovers_token_uq").on(t.tokenHash), index("site_handovers_company_idx").on(t.companyId)],
);

// ---------- Litiges et preuves ----------

export const disputes = pgTable(
  "disputes",
  {
    id: id(),
    companyId: companyId(),
    number: text("number").notNull(),
    siteId: uuid("site_id").references(() => sites.id, { onDelete: "set null" }),
    clientId: uuid("client_id").references(() => clients.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    subject: text("subject"), // ce qui est contesté, avec les mots de l'entreprise
    fromDate: date("from_date"),
    toDate: date("to_date"),
    status: text("status").$type<"open" | "closed">().notNull().default("open"),
    summary: text("summary"),
    summaryAt: ts("summary_at"),
    summaryBy: text("summary_by").$type<"ai" | "user">(),
    outcome: text("outcome"),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("disputes_number_uq").on(t.companyId, t.number), index("disputes_site_idx").on(t.siteId)],
);

/** Élément versé au dossier : copie figée du contenu et empreinte, pour voir si l'original a changé depuis. */
export const disputeItems = pgTable(
  "dispute_items",
  {
    id: id(),
    companyId: companyId(),
    disputeId: uuid("dispute_id").notNull().references(() => disputes.id, { onDelete: "cascade" }),
    kind: text("kind").$type<EvidenceKind>().notNull(),
    nature: text("nature").$type<EvidenceNature>().notNull(), // fact : enregistré dans l'application ; interpretation : lecture d'une personne ou de l'IA
    at: ts("at").notNull(),
    title: text("title").notNull(),
    excerpt: text("excerpt"),
    note: text("note"),
    entityType: text("entity_type"),
    entityId: uuid("entity_id"),
    href: text("href"),
    author: text("author"),
    hash: text("hash").notNull(), // SHA-256 du contenu versé
    addedBy: uuid("added_by"),
    addedAt: createdAt(),
  },
  (t) => [index("dispute_items_dispute_idx").on(t.disputeId, t.at), index("dispute_items_company_idx").on(t.companyId), uniqueIndex("dispute_items_source_uq").on(t.disputeId, t.entityType, t.entityId)],
);

// ---------- Risques à venir ----------

/** Risque calculé par des règles écrites. « probable » : projection ; « confirmed » : l'événement a eu lieu. */
export const risks = pgTable(
  "risks",
  {
    id: id(),
    companyId: companyId(),
    siteId: uuid("site_id").references(() => sites.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    rule: text("rule").notNull(), // lib/risks : RISK_RULES
    certainty: text("certainty").$type<RiskCertainty>().notNull(),
    level: integer("level").notNull(), // 1 élevé, 2 moyen, 3 faible
    title: text("title").notNull(),
    explanation: text("explanation").notNull(),
    data: jsonb("data").$type<RiskDatum[]>().notNull().default([]),
    proposal: text("proposal"),
    expectedOn: date("expected_on"),
    need: text("need").$type<Permission>(),
    status: text("status").$type<"open" | "accepted" | "dismissed" | "gone">().notNull().default("open"),
    decidedBy: uuid("decided_by"),
    decidedAt: ts("decided_at"),
    decisionNote: text("decision_note"),
    taskId: uuid("task_id"),
    firstSeenAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("risks_key_uq").on(t.companyId, t.key), index("risks_open_idx").on(t.companyId, t.status, t.level), index("risks_site_idx").on(t.siteId)],
);

// ---------- Vigie réglementaire ----------

/**
 * Texte officiel : commun à toutes les entreprises (company_id vide) ou ajouté par l'une d'elles, visible d'elle seule.
 * Toujours une source officielle et une date. Le résumé explique, il ne remplace pas le texte.
 */
export const regulations = pgTable(
  "regulations",
  {
    id: id(),
    companyId: uuid("company_id"),
    key: text("key").notNull(),
    kind: text("kind").$type<"obligation" | "change" | "aid" | "news">().notNull(),
    title: text("title").notNull(),
    summary: text("summary").notNull(),
    action: text("action"), // ce qu'il y a à vérifier dans l'entreprise
    reference: text("reference"), // « Code de l'environnement, art. L541-21-2-3 »
    sourceName: text("source_name").notNull(),
    sourceUrl: text("source_url").notNull(),
    publishedOn: date("published_on"),
    effectiveOn: date("effective_on"),
    checkedOn: date("checked_on").notNull(), // jour où la source a été lue
    importance: integer("importance").notNull().default(2), // 1 important, 2 utile, 3 pour information
    topics: jsonb("topics").$type<string[]>().notNull().default([]), // lib/watch : TOPICS
    trades: jsonb("trades").$type<string[]>().notNull().default([]), // vide : toutes les activités
    origin: text("origin").$type<"curated" | "feed" | "company">().notNull(),
    active: boolean("active").notNull().default(true),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [unique("regulations_key_uq").on(t.companyId, t.key).nullsNotDistinct(), index("regulations_date_idx").on(t.publishedOn)],
);

/** Ce que l'entreprise fait d'un texte : lu, à traiter, traité, pas concernée. */
export const regulationFollows = pgTable(
  "regulation_follows",
  {
    id: id(),
    companyId: companyId(),
    regulationId: uuid("regulation_id").notNull().references(() => regulations.id, { onDelete: "cascade" }),
    status: text("status").$type<"todo" | "done" | "not_concerned">().notNull(),
    note: text("note"),
    responsibleId: uuid("responsible_id"),
    taskId: uuid("task_id"),
    decidedBy: uuid("decided_by"),
    decidedAt: ts("decided_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("regulation_follows_uq").on(t.companyId, t.regulationId), index("regulation_follows_reg_idx").on(t.regulationId)],
);

// ---------- Passeport numérique du bâtiment ----------

/** Bâtiment suivi dans la durée : il regroupe tous les chantiers faits à cette adresse. */
export const buildings = pgTable(
  "buildings",
  {
    id: id(),
    companyId: companyId(),
    clientId: uuid("client_id").references(() => clients.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    kind: text("kind").notNull().default("house"), // lib/passport BUILDING_KINDS
    address: text("address"),
    postalCode: text("postal_code"),
    city: text("city"),
    builtYear: integer("built_year"),
    surfaceM2: doublePrecision("surface_m2"),
    cadastralRef: text("cadastral_ref"),
    notes: text("notes"),
    // Lien de consultation remis au propriétaire : un an, révocable
    tokenHash: text("token_hash"),
    expiresAt: ts("expires_at"),
    sharedWith: text("shared_with"),
    sharedAt: ts("shared_at"),
    sharedBy: uuid("shared_by"),
    openedAt: ts("opened_at"),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (t) => [index("buildings_company_idx").on(t.companyId, t.createdAt), index("buildings_client_idx").on(t.clientId), uniqueIndex("buildings_token_uq").on(t.tokenHash)],
);

/** Vie du bâtiment en dehors des chantiers : intervention, entretien, diagnostic, panne, modification. */
export const buildingEvents = pgTable(
  "building_events",
  {
    id: id(),
    companyId: companyId(),
    buildingId: uuid("building_id").notNull().references(() => buildings.id, { onDelete: "cascade" }),
    equipmentId: uuid("equipment_id").references(() => installedEquipment.id, { onDelete: "set null" }),
    kind: text("kind").notNull(), // lib/passport EVENT_KINDS
    title: text("title").notNull(),
    detail: text("detail"),
    happenedOn: date("happened_on").notNull(),
    doneBy: text("done_by"),
    nextOn: date("next_on"), // prochaine échéance (diagnostic à refaire, visite suivante)
    documentId: uuid("document_id"),
    shared: boolean("shared").notNull().default(true), // visible dans le passeport remis
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
  },
  (t) => [index("building_events_building_idx").on(t.buildingId, t.happenedOn), index("building_events_company_idx").on(t.companyId, t.nextOn)],
);

// ---------- Montrer et dire ----------

/** Ce qu'une personne a montré, dit ou enregistré sur un chantier, et ce que l'IA en a compris. */
export const siteCaptures = pgTable(
  "site_captures",
  {
    id: id(),
    companyId: companyId(),
    siteId: uuid("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
    zoneId: uuid("zone_id").references(() => siteZones.id, { onDelete: "set null" }),
    kind: text("kind").$type<"field" | "meeting">().notNull().default("field"),
    text: text("text"), // écrit ou transcrit ; le son n'est jamais gardé
    documentIds: jsonb("document_ids").$type<string[]>().notNull().default([]),
    expected: integer("expected").notNull().default(0), // fichiers et enregistrements annoncés par le téléphone
    status: text("status").$type<"saved" | "running" | "done" | "failed">().notNull().default("saved"),
    startedAt: ts("started_at"),
    summary: text("summary"),
    points: jsonb("points").$type<CapturePoint[]>().notNull().default([]),
    actions: jsonb("actions").$type<CaptureAction[]>().notNull().default([]),
    unsure: text("unsure"),
    error: text("error"),
    consent: boolean("consent").notNull().default(false), // réunion : les participants étaient prévenus
    model: text("model"),
    reportId: uuid("report_id"), // compte rendu rangé dans les documents
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("site_captures_site_idx").on(t.siteId, t.createdAt), index("site_captures_company_idx").on(t.companyId, t.createdAt)],
);

/**
 * Appel écrit. Rien n'est transcrit sans l'accord des deux personnes, et le son n'est jamais gardé.
 * Un appel pris par l'agent vocal n'a que le brief : son texte reste dans le message reçu.
 * Le texte part avec la durée « Transcriptions d'appels », le brief avec l'historique de l'appel (un an).
 */
export const callNotes = pgTable(
  "call_notes",
  {
    id: id(),
    companyId: companyId(),
    callId: uuid("call_id").references(() => calls.id, { onDelete: "cascade" }),
    inboxMessageId: uuid("inbox_message_id").references(() => inboxMessages.id, { onDelete: "cascade" }),
    status: text("status").$type<NoteStatus>().notNull().default("asked"),
    askedBy: uuid("asked_by"), // membre qui a proposé d'écrire l'appel
    refusedBy: uuid("refused_by"),
    agreedAt: ts("agreed_at"),
    lines: jsonb("lines").$type<NoteLine[]>().notNull().default([]),
    startedAt: ts("started_at"),
    tries: integer("tries").notNull().default(0),
    summary: text("summary"),
    points: jsonb("points").$type<NotePoint[]>().notNull().default([]),
    actions: jsonb("actions").$type<NoteAction[]>().notNull().default([]),
    unsure: text("unsure"),
    error: text("error"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("call_notes_call_uq").on(t.callId),
    uniqueIndex("call_notes_inbox_uq").on(t.inboxMessageId),
    index("call_notes_company_idx").on(t.companyId, t.createdAt),
    index("call_notes_open_idx").on(t.createdAt).where(sql`status in ('asked', 'refused', 'on', 'stopped', 'briefing')`),
  ],
);
