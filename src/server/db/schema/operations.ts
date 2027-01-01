import { sql } from "drizzle-orm";
import { boolean, date, doublePrecision, index, integer, jsonb, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { companyId, createdAt, deletedAt, id, ts, updatedAt, version } from "./_common";
import { clients, sites, tasks } from "./core";
import type { AutoSendKind } from "@/lib/auto-send";
import type { LandResult } from "@/lib/land";
import type { MessageAttachment, MessagePlace } from "@/lib/messages";
import type { DrawingData } from "@/lib/drawing";
import type { RenderKind, RenderStop } from "@/lib/renders";

// ---------- Fournisseurs, matériel, stocks, commandes ----------

export const suppliers = pgTable(
  "suppliers",
  {
    id: id(),
    companyId: companyId(),
    name: text("name").notNull(),
    contactName: text("contact_name"),
    email: text("email"),
    phone: text("phone"),
    address: text("address"),
    website: text("website"),
    preferred: boolean("preferred").notNull().default(false),
    deliveryDays: integer("delivery_days"),
    // Conditions commerciales : elles entrent dans le coût total d'une commande
    transportCents: integer("transport_cents"), // livraison sur chantier, HT
    freeShippingCents: integer("free_shipping_cents"), // franco : livraison offerte dès ce montant HT
    minOrderCents: integer("min_order_cents"),
    paymentDays: integer("payment_days"),
    terms: text("terms"),
    notes: text("notes"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (t) => [index("suppliers_company_idx").on(t.companyId)],
);

/** Articles de stock (consommables) et équipements réutilisables (QR code). */
export const stockItems = pgTable(
  "stock_items",
  {
    id: id(),
    companyId: companyId(),
    kind: text("kind").notNull().default("consumable"), // consumable | equipment
    name: text("name").notNull(),
    sku: text("sku"),
    unit: text("unit").notNull().default("u"),
    quantity: doublePrecision("quantity").notNull().default(0),
    minQuantity: doublePrecision("min_quantity"),
    location: text("location"),
    supplierId: uuid("supplier_id"),
    unitCostCents: integer("unit_cost_cents"),
    priceItemId: uuid("price_item_id"),
    // Équipement : chantier/intervenant actuel, code QR
    qrCode: text("qr_code"),
    currentSiteId: uuid("current_site_id"),
    condition: text("condition"),
    version: version(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (t) => [index("stock_items_company_idx").on(t.companyId), uniqueIndex("stock_items_qr_uq").on(t.companyId, t.qrCode)],
);

export const stockMovements = pgTable(
  "stock_movements",
  {
    id: id(),
    companyId: companyId(),
    stockItemId: uuid("stock_item_id").notNull().references(() => stockItems.id, { onDelete: "cascade" }),
    siteId: uuid("site_id"),
    delta: doublePrecision("delta").notNull(),
    reason: text("reason").notNull(), // in | out | adjustment | delivery | transfer
    note: text("note"),
    costCents: integer("cost_cents"), // coût compté au chantier (négatif pour un retour) ; vide avant la migration 0028
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
  },
  (t) => [index("stock_movements_item_idx").on(t.stockItemId, t.createdAt)],
);

export const purchaseOrders = pgTable(
  "purchase_orders",
  {
    id: id(),
    companyId: companyId(),
    number: text("number").notNull(),
    supplierId: uuid("supplier_id").notNull().references(() => suppliers.id),
    siteId: uuid("site_id").references(() => sites.id),
    // draft | requested | approved | ordered | partially_delivered | delivered | closed (reste abandonné) | cancelled
    status: text("status").notNull().default("draft"),
    expectedDate: date("expected_date"),
    deliveredAt: ts("delivered_at"),
    totalHtCents: integer("total_ht_cents").notNull().default(0),
    notes: text("notes"),
    requestedBy: uuid("requested_by"),
    approvedBy: uuid("approved_by"),
    /** Partie seule sous le plafond fixé par le patron (lib/auto-send). */
    automatic: boolean("automatic").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("purchase_orders_number_uq").on(t.companyId, t.number), index("purchase_orders_site_idx").on(t.siteId)],
);

export const purchaseOrderLines = pgTable("purchase_order_lines", {
  id: id(),
  companyId: companyId(),
  purchaseOrderId: uuid("purchase_order_id").notNull().references(() => purchaseOrders.id, { onDelete: "cascade" }),
  stockItemId: uuid("stock_item_id"),
  label: text("label").notNull(),
  unit: text("unit").notNull().default("u"),
  quantity: doublePrecision("quantity").notNull(),
  receivedQuantity: doublePrecision("received_quantity").notNull().default(0),
  unitPriceCents: integer("unit_price_cents").notNull().default(0),
});

// ---------- Documents et photos ----------

export const folders = pgTable(
  "folders",
  {
    id: id(),
    companyId: companyId(),
    siteId: uuid("site_id").references(() => sites.id, { onDelete: "cascade" }),
    parentId: uuid("parent_id"),
    name: text("name").notNull(),
    system: boolean("system").notNull().default(false), // dossiers créés automatiquement
    createdAt: createdAt(),
  },
  (t) => [index("folders_site_idx").on(t.siteId)],
);

export const documents = pgTable(
  "documents",
  {
    id: id(),
    companyId: companyId(),
    siteId: uuid("site_id").references(() => sites.id, { onDelete: "set null" }),
    folderId: uuid("folder_id"),
    clientId: uuid("client_id").references(() => clients.id, { onDelete: "set null" }), // rangé sur la fiche d'un client
    taskId: uuid("task_id").references(() => tasks.id, { onDelete: "set null" }), // pièce jointe d'une tâche
    taskProof: boolean("task_proof").notNull().default(false), // preuve de réalisation de la tâche
    // Versions : même groupe, une seule sans replaced_at (la version en cours)
    versionGroupId: uuid("version_group_id"),
    versionNo: integer("version_no").notNull().default(1),
    replacedAt: ts("replaced_at"),
    kind: text("kind").notNull().default("file"), // file | photo | video | plan | contract | report | quote_pdf | invoice_pdf | render (image créée par IA)
    name: text("name").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    storageKey: text("storage_key").notNull(),
    // Photo ou vidéo : version légère affichée à l'écran (ou image d'attente d'une vidéo), et miniature des grilles. Vides : tirées de l'original à la demande.
    previewKey: text("preview_key"),
    thumbKey: text("thumb_key"),
    width: integer("width"),
    height: integer("height"),
    durationS: integer("duration_s"),
    originalPending: boolean("original_pending").notNull().default(false), // seule la version légère est arrivée, l'original suit
    // Version annotée d'une photo (l'originale est conservée sauf choix contraire)
    annotatedFromId: uuid("annotated_from_id"),
    annotations: jsonb("annotations").$type<unknown[]>(),
    description: text("description"),
    tags: jsonb("tags").$type<string[]>().notNull().default([]),
    // Contenu textuel (compte rendu, OCR) pour la recherche et l'IA
    textContent: text("text_content"),
    visibility: text("visibility").notNull().default("internal"), // internal | shared | client
    zoneId: uuid("zone_id"), // endroit suivi du chantier (site_zones)
    takenAt: ts("taken_at"), // date de prise de vue lue dans la photo ; vide si la photo ne la donne pas
    inspectedAt: ts("inspected_at"), // photo déjà contrôlée par l'IA (défauts visibles)
    uploadedBy: uuid("uploaded_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (t) => [index("documents_site_idx").on(t.siteId), index("documents_company_idx").on(t.companyId, t.createdAt), index("documents_client_idx").on(t.clientId), index("documents_zone_idx").on(t.zoneId), index("documents_task_idx").on(t.taskId), index("documents_version_idx").on(t.versionGroupId)],
);

/**
 * Défauts et réserves d'un chantier. Un défaut repéré par l'IA est une proposition (suggested) :
 * il ne devient une réserve qu'une fois confirmé par une personne.
 */
export const siteDefects = pgTable(
  "site_defects",
  {
    id: id(),
    companyId: companyId(),
    siteId: uuid("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
    documentId: uuid("document_id").references(() => documents.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    description: text("description"),
    location: text("location"), // ex. « Chambre 2, mur nord »
    severity: integer("severity").notNull().default(2), // 1 grave, 2 à reprendre, 3 mineur
    status: text("status").notNull().default("open"), // suggested | open | fixed | verified | dismissed
    source: text("source").notNull().default("manual"), // manual | ai
    kind: text("kind").notNull().default("defect"), // lib/quality : defect | anomaly | missing | finish | mismatch | check
    confidence: text("confidence"), // high | medium | low : ce que l'IA dit de sa propre lecture
    reason: text("reason"), // ce qui, sur la photo, fait dire cela
    referenceId: uuid("reference_id"), // document ou plan comparé
    zoneId: uuid("zone_id"),
    // Position sur la photo, de 0 à 1 depuis le coin haut gauche
    x: doublePrecision("x"),
    y: doublePrecision("y"),
    // Position sur un plan du chantier (page d'un PDF, coordonnées de 0 à 1)
    planId: uuid("plan_id").references(() => documents.id, { onDelete: "set null" }),
    planPage: integer("plan_page"),
    planX: doublePrecision("plan_x"),
    planY: doublePrecision("plan_y"),
    dueDate: date("due_date"),
    taskId: uuid("task_id"), // tâche de reprise : sa fin marque le défaut comme repris
    fixedAt: ts("fixed_at"),
    verifiedAt: ts("verified_at"),
    verifiedBy: uuid("verified_by"),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("site_defects_site_idx").on(t.siteId, t.status), index("site_defects_doc_idx").on(t.documentId), index("site_defects_task_idx").on(t.taskId), index("site_defects_plan_idx").on(t.planId)],
);

/** Plans dessinés dans l'application : pièces, ouvertures et réseaux (voir lib/drawing.ts). */
export const siteDrawings = pgTable(
  "site_drawings",
  {
    id: id(),
    companyId: companyId(),
    siteId: uuid("site_id").references(() => sites.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    data: jsonb("data").$type<DrawingData>().notNull(),
    version: version(),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (t) => [index("site_drawings_company_idx").on(t.companyId, t.createdAt), index("site_drawings_site_idx").on(t.siteId)],
);

/** Dossiers transmis à un bureau d'études ou un géomètre : lien personnel, limité dans le temps et révocable. */
export const expertRequests = pgTable(
  "expert_requests",
  {
    id: id(),
    companyId: companyId(),
    siteId: uuid("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(), // structure | soil | thermal | fluids | survey | other
    recipientName: text("recipient_name").notNull(),
    recipientEmail: text("recipient_email").notNull(),
    message: text("message").notNull(),
    documentIds: jsonb("document_ids").$type<string[]>().notNull().default([]),
    tokenHash: text("token_hash").notNull(),
    expiresAt: ts("expires_at").notNull(),
    status: text("status").notNull().default("prepared"), // prepared | sent | answered | revoked
    sentAt: ts("sent_at"),
    openedAt: ts("opened_at"),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("expert_requests_site_idx").on(t.siteId, t.createdAt), uniqueIndex("expert_requests_token_uq").on(t.tokenHash)],
);

/** Avancement estimé par l'IA d'après les photos. Ne change le chantier qu'une fois accepté par une personne. */
export const progressEstimates = pgTable(
  "progress_estimates",
  {
    id: id(),
    companyId: companyId(),
    siteId: uuid("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
    percent: integer("percent").notNull(),
    previousPercent: integer("previous_percent").notNull(),
    summary: text("summary").notNull(),
    doneTasks: jsonb("done_tasks").$type<{ taskId: string; title: string; reason: string }[]>().notNull().default([]),
    documentIds: jsonb("document_ids").$type<string[]>().notNull().default([]),
    status: text("status").notNull().default("suggested"), // suggested | applied | dismissed
    decidedBy: uuid("decided_by"),
    decidedAt: ts("decided_at"),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
  },
  (t) => [index("progress_estimates_site_idx").on(t.siteId, t.createdAt)],
);

/** Étude préliminaire d'un terrain : copie datée des données publiques (cadastre, urbanisme, risques, altitude). */
export const landStudies = pgTable(
  "land_studies",
  {
    id: id(),
    companyId: companyId(),
    siteId: uuid("site_id").references(() => sites.id, { onDelete: "set null" }),
    address: text("address").notNull(),
    latitude: doublePrecision("latitude").notNull(),
    longitude: doublePrecision("longitude").notNull(),
    inseeCode: text("insee_code").notNull(),
    result: jsonb("result").$type<LandResult>().notNull(),
    notes: text("notes"),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (t) => [index("land_studies_company_idx").on(t.companyId, t.createdAt), index("land_studies_site_idx").on(t.siteId)],
);

export const documentComments = pgTable("document_comments", {
  id: id(),
  companyId: companyId(),
  documentId: uuid("document_id").notNull().references(() => documents.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull(),
  body: text("body").notNull(),
  visibility: text("visibility").notNull().default("internal"), // internal (équipe) | shared (toutes les personnes qui voient le document)
  createdAt: createdAt(),
});

// ---------- Messagerie ----------

export const channels = pgTable(
  "channels",
  {
    id: id(),
    companyId: companyId(),
    // direct | group | site | internal | subcontractors | client
    kind: text("kind").notNull(),
    name: text("name"),
    siteId: uuid("site_id").references(() => sites.id, { onDelete: "cascade" }),
    createdBy: uuid("created_by"),
    archived: boolean("archived").notNull().default(false),
    // Règle d'accès choisie par un responsable : rôles admis (vide = règle normale du canal), et lecture seule pour les équipes
    audience: jsonb("audience").$type<string[]>().notNull().default([]),
    readOnly: boolean("read_only").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("channels_company_idx").on(t.companyId), index("channels_site_idx").on(t.siteId)],
);

export const channelMembers = pgTable(
  "channel_members",
  {
    id: id(),
    companyId: companyId(),
    channelId: uuid("channel_id").notNull().references(() => channels.id, { onDelete: "cascade" }),
    membershipId: uuid("membership_id").notNull(),
    lastReadAt: ts("last_read_at"),
    muted: boolean("muted").notNull().default(false),
  },
  (t) => [uniqueIndex("channel_members_uq").on(t.channelId, t.membershipId)],
);

export const messages = pgTable(
  "messages",
  {
    id: id(),
    companyId: companyId(),
    channelId: uuid("channel_id").notNull().references(() => channels.id, { onDelete: "cascade" }),
    authorMembershipId: uuid("author_membership_id"),
    authorKind: text("author_kind").notNull().default("user"), // user | ai | system
    body: text("body").notNull().default(""),
    attachments: jsonb("attachments").$type<MessageAttachment[]>().notNull().default([]),
    // Analyse IA (événement détecté, action proposée)
    aiAnalysis: jsonb("ai_analysis").$type<Record<string, unknown>>(),
    // Adresses détectées dans le texte, géocodées à l'envoi (ambiguës = à vérifier, pas de lien direct)
    places: jsonb("places").$type<MessagePlace[]>().notNull().default([]),
    clientMutationId: text("client_mutation_id"), // idempotence envoi hors ligne
    replyToId: uuid("reply_to_id"), // message cité, toujours dans la même conversation
    // Une réaction par personne : { identifiant du membre: emoji }
    reactions: jsonb("reactions").$type<Record<string, string>>().notNull().default({}),
    editedAt: ts("edited_at"),
    createdAt: createdAt(),
    deletedAt: deletedAt(),
  },
  (t) => [index("messages_channel_idx").on(t.channelId, t.createdAt), uniqueIndex("messages_cmid_uq").on(t.companyId, t.clientMutationId)],
);

/**
 * Opérations envoyées depuis le mobile hors ligne : l'identifiant client garantit qu'une opération
 * rejouée (réseau coupé pendant l'envoi) n'est exécutée qu'une fois. Le résultat est renvoyé à l'identique.
 */
export const syncMutations = pgTable(
  "sync_mutations",
  {
    id: id(),
    companyId: companyId(),
    userId: uuid("user_id").notNull(),
    clientMutationId: text("client_mutation_id").notNull(),
    kind: text("kind").notNull(),
    status: text("status").notNull(), // applied | rejected
    result: jsonb("result").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("sync_mutations_uq").on(t.companyId, t.clientMutationId)],
);

/** Images, visites 360° et films calculés par le serveur d'images. Les fichiers restent sur ce serveur ; `cost_micros` suit la dépense. */
export const renderJobs = pgTable(
  "render_jobs",
  {
    id: id(),
    companyId: companyId(),
    drawingId: uuid("drawing_id").notNull().references(() => siteDrawings.id, { onDelete: "cascade" }),
    kind: text("kind").$type<RenderKind>().notNull(),
    status: text("status").notNull().default("queued"), // queued | running | done | failed
    /** Pièces de la visite 360°, dans l'ordre des fichiers piece-0.jpg, piece-1.jpg… */
    stops: jsonb("stops").$type<RenderStop[]>().notNull().default([]),
    files: jsonb("files").$type<string[]>().notNull().default([]),
    seconds: integer("seconds").notNull().default(0),
    /** Estimation à la demande, puis coût réel. En millionièmes de dollar. */
    costMicros: integer("cost_micros").notNull(),
    tokenHash: text("token_hash"),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("render_jobs_drawing_idx").on(t.companyId, t.drawingId, t.createdAt), index("render_jobs_created_idx").on(t.createdAt), uniqueIndex("render_jobs_token_uq").on(t.tokenHash)],
);

/**
 * Appels entre membres d'une entreprise. La voix et l'image ne passent jamais par le serveur : cette table ne sert
 * qu'à faire sonner, à échanger les descriptions de connexion (effacées à la fin de l'appel) et à tenir l'historique.
 */
export const calls = pgTable(
  "calls",
  {
    id: id(),
    companyId: companyId(),
    callerMembershipId: uuid("caller_membership_id").notNull(),
    calleeMembershipId: uuid("callee_membership_id").notNull(),
    video: boolean("video").notNull().default(false),
    status: text("status").notNull().default("ringing"), // ringing | active | ended | missed | declined | busy
    /** Appareil qui appelle et appareil qui a décroché : les autres appareils de la personne s'arrêtent de sonner. */
    callerDevice: uuid("caller_device").notNull(),
    calleeDevice: uuid("callee_device"),
    /** Descriptions de connexion, numérotées : une coupure de réseau en fait échanger de nouvelles. */
    offerRev: integer("offer_rev").notNull().default(0),
    offerSdp: text("offer_sdp"),
    answerRev: integer("answer_rev").notNull().default(0),
    answerSdp: text("answer_sdp"),
    callerSeenAt: ts("caller_seen_at").notNull().defaultNow(),
    calleeSeenAt: ts("callee_seen_at"),
    createdAt: createdAt(),
    answeredAt: ts("answered_at"),
    endedAt: ts("ended_at"),
  },
  (t) => [
    index("calls_caller_idx").on(t.callerMembershipId, t.createdAt),
    index("calls_callee_idx").on(t.calleeMembershipId, t.createdAt),
    index("calls_live_idx").on(t.status, t.createdAt).where(sql`status in ('ringing', 'active')`),
  ],
);

/**
 * Messages partis sans qu'une personne appuie sur un bouton (lib/auto-send). La ligne est posée AVANT l'envoi, sous une clé unique :
 * un message coupé en route reste « sending » et n'est jamais envoyé deux fois.
 */
export const autoMessages = pgTable(
  "auto_messages",
  {
    id: id(),
    companyId: companyId(),
    kind: text("kind").$type<AutoSendKind>().notNull(),
    key: text("key").notNull(),
    channel: text("channel").$type<"email" | "sms">().notNull().default("email"),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id").notNull(),
    recipient: text("recipient").notNull(),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    status: text("status").$type<"sending" | "sent" | "failed">().notNull().default("sending"),
    error: text("error"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("auto_messages_key_uq").on(t.companyId, t.key), index("auto_messages_list_idx").on(t.companyId, t.createdAt), index("auto_messages_entity_idx").on(t.entityId, t.createdAt)],
);
