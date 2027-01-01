import type { Claim } from "@/lib/recovery";
import { sql } from "drizzle-orm";
import { boolean, date, doublePrecision, index, integer, jsonb, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { bytes, companyId, createdAt, deletedAt, id, ts, updatedAt, version } from "./_common";
import { clients, sites } from "./core";
import type { TakeoffItem } from "@/lib/takeoff";

/** Base de prix BTP : prestations, ouvrages, matériaux, main-d'œuvre. */
export const priceItems = pgTable(
  "price_items",
  {
    id: id(),
    companyId: companyId(),
    kind: text("kind").notNull().default("service"), // service | work | material | labor
    code: text("code"),
    label: text("label").notNull(),
    description: text("description"),
    unit: text("unit").notNull().default("u"), // u, m², ml, h, forfait...
    purchasePriceCents: integer("purchase_price_cents"),
    salePriceCents: integer("sale_price_cents").notNull(),
    vatRate: doublePrecision("vat_rate").notNull().default(20),
    estimatedMinutes: integer("estimated_minutes"),
    supplierId: uuid("supplier_id"),
    category: text("category"),
    // confirmed : prix vérifié | estimate : estimation
    priceStatus: text("price_status").notNull().default("confirmed"),
    active: integer("active").notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("price_items_company_idx").on(t.companyId, t.label)],
);

export const priceHistory = pgTable("price_history", {
  id: id(),
  companyId: companyId(),
  priceItemId: uuid("price_item_id").notNull().references(() => priceItems.id, { onDelete: "cascade" }),
  purchasePriceCents: integer("purchase_price_cents"),
  salePriceCents: integer("sale_price_cents").notNull(),
  changedBy: uuid("changed_by"),
  createdAt: createdAt(),
});

/** Séquences de numérotation côté serveur (devis, factures, avoirs), verrouillées en transaction. */
export const numberSequences = pgTable(
  "number_sequences",
  {
    id: id(),
    companyId: companyId(),
    kind: text("kind").notNull(), // quote | invoice | credit_note | site | purchase_order
    year: integer("year").notNull(),
    lastValue: integer("last_value").notNull().default(0),
  },
  (t) => [uniqueIndex("number_sequences_uq").on(t.companyId, t.kind, t.year)],
);

/** Mentions légales propres à un devis ou à une facture (lib/legal-mentions). */
export interface DocLegal {
  vatCase?: "housing" | "other"; // TVA à 10 ou 5,5 % : logement de plus de deux ans, ou autre cas
  vatReason?: string | null; // l'autre cas, écrit sur le document
  energy?: boolean; // travaux de rénovation énergétique
  subcontractors?: string | null; // nom, travaux, RGE
  schedule?: string | null; // début et durée des travaux
  wasteQuantity?: string | null;
  wasteCost?: string | null;
  category?: "services" | "goods" | "mixed"; // catégorie de l'opération
  serviceDate?: string | null; // jour de fin des travaux facturés
}

export const quotes = pgTable(
  "quotes",
  {
    id: id(),
    companyId: companyId(),
    number: text("number").notNull(),
    clientId: uuid("client_id").notNull().references(() => clients.id),
    siteId: uuid("site_id").references(() => sites.id),
    parentQuoteId: uuid("parent_quote_id"), // avenant
    variantGroupId: uuid("variant_group_id"), // variantes d'une même demande : une seule peut être acceptée
    variantLabel: text("variant_label"), // ex. « Économique », « Haut de gamme »
    title: text("title").notNull(),
    status: text("status").notNull().default("draft"), // draft | sent | accepted | refused | expired
    issueDate: date("issue_date"),
    validUntil: date("valid_until"),
    notes: text("notes"),
    reverseCharge: boolean("reverse_charge").notNull().default(false), // sous-traitance : TVA autoliquidée par le donneur d'ordre
    totalHtCents: integer("total_ht_cents").notNull().default(0),
    totalVatCents: integer("total_vat_cents").notNull().default(0),
    totalTtcCents: integer("total_ttc_cents").notNull().default(0),
    estimatedCostCents: integer("estimated_cost_cents").notNull().default(0),
    sentAt: ts("sent_at"),
    acceptedAt: ts("accepted_at"),
    refusedAt: ts("refused_at"),
    refusalReason: text("refusal_reason"),
    // Acceptation en ligne par le client (portail) : nom saisi, horodatage, contexte technique
    legal: jsonb("legal").$type<DocLegal>(),
    depositPercent: integer("deposit_percent"), // acompte demandé à la signature ; vide = aucun
    signingPlace: text("signing_place"), // home | remote | urgent : fixe la date du premier paiement d'un particulier ; vide = home
    depositAskedAt: ts("deposit_asked_at"), // le client a reçu le lien de l'acompte
    signedByName: text("signed_by_name"),
    signatureMeta: jsonb("signature_meta").$type<{ ip?: string | null; userAgent?: string | null; membershipId?: string; pdfSha256?: string; signatureId?: string }>(),
    createdBy: uuid("created_by"),
    version: version(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (t) => [uniqueIndex("quotes_number_uq").on(t.companyId, t.number), index("quotes_client_idx").on(t.clientId), index("quotes_site_idx").on(t.siteId), index("quotes_variant_idx").on(t.variantGroupId)],
);

/** Étape d'une signature, gardée telle quelle comme preuve. */
export interface SignEvent { at: string; type: "opened" | "code_sent" | "code_failed" | "code_ok" | "signed" | "copy_sent" | "withdrawn" | "ack_sent"; ip?: string | null; userAgent?: string | null; detail?: string }

/**
 * Signature en ligne d'un devis. Le PDF présenté est figé à l'ouverture du lien : c'est lui qui est signé, puis scellé.
 * Une seule signature en cours par devis ; les signatures terminées restent, même après une rétractation.
 */
export const quoteSignatures = pgTable(
  "quote_signatures",
  {
    id: id(),
    companyId: companyId(),
    quoteId: uuid("quote_id").notNull().references(() => quotes.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("open"), // open | signed | withdrawn
    quoteVersion: integer("quote_version").notNull(),
    consumer: boolean("consumer").notNull(), // particulier : droit de rétractation
    presentedPdf: bytes("presented_pdf").notNull(),
    presentedSha256: text("presented_sha256").notNull(),
    box: jsonb("box").$type<{ page: number; x: number; y: number; w: number; h: number }>().notNull(), // cadre « Bon pour accord »
    channel: text("channel"), // email | sms | account (connecté à son espace client)
    contact: text("contact"), // adresse ou numéro qui a reçu le code
    codeHash: text("code_hash"),
    codeExpiresAt: ts("code_expires_at"),
    codeTries: integer("code_tries").notNull().default(0),
    signerName: text("signer_name"),
    drawing: bytes("drawing"), // PNG ; vide = nom tapé au clavier
    earlyStart: boolean("early_start").notNull().default(false), // le particulier demande de commencer avant la fin du délai
    signedAt: ts("signed_at"),
    signedPdf: bytes("signed_pdf"),
    signedSha256: text("signed_sha256"),
    withdrawalUntil: date("withdrawal_until"),
    withdrawnAt: ts("withdrawn_at"),
    withdrawal: jsonb("withdrawal").$type<{ name: string; email: string }>(),
    events: jsonb("events").$type<SignEvent[]>().notNull().default([]),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("quote_signatures_quote_idx").on(t.quoteId), uniqueIndex("quote_signatures_open_uq").on(t.quoteId).where(sql`status = 'open'`)],
);

/** Clé du cachet qui verrouille les PDF signés (une pour la plateforme). Clé privée chiffrée, lisible par le système seul. */
export const sealKeys = pgTable("seal_keys", {
  id: integer("id").primaryKey().default(1),
  certificate: text("certificate").notNull(),
  privateKey: text("private_key").notNull(),
  createdAt: createdAt(),
});

export const quoteLines = pgTable("quote_lines", {
  id: id(),
  companyId: companyId(),
  quoteId: uuid("quote_id").notNull().references(() => quotes.id, { onDelete: "cascade" }),
  priceItemId: uuid("price_item_id"),
  position: integer("position").notNull().default(0),
  section: text("section"),
  kind: text("kind"), // labor | material | equipment | subcontracting ; vide = ouvrage complet
  label: text("label").notNull(),
  unit: text("unit").notNull().default("u"),
  quantity: doublePrecision("quantity").notNull().default(1),
  unitPriceCents: integer("unit_price_cents").notNull(),
  unitCostCents: integer("unit_cost_cents"),
  vatRate: doublePrecision("vat_rate").notNull().default(20),
  // confirmed | estimate | missing : transparence sur l'origine du prix
  priceStatus: text("price_status").notNull().default("confirmed"),
});

/** Modèles de devis : lignes prêtes à reprendre, avec les prix du jour de l'enregistrement. */
export const quoteTemplates = pgTable(
  "quote_templates",
  {
    id: id(),
    companyId: companyId(),
    name: text("name").notNull(),
    title: text("title"),
    notes: text("notes"),
    lines: jsonb("lines").$type<QuoteLineInput[]>().notNull().default([]),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (t) => [index("quote_templates_company_idx").on(t.companyId)],
);

/** Opportunités commerciales d'un client ou d'un prospect, du premier contact à la signature. */
export const opportunities = pgTable(
  "opportunities",
  {
    id: id(),
    companyId: companyId(),
    clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    stage: text("stage").notNull().default("qualify"), // qualify | visit | quote | negotiation | won | lost
    amountCents: integer("amount_cents"),
    probability: integer("probability").notNull().default(20),
    nextAction: text("next_action"),
    nextActionOn: date("next_action_on"),
    quoteId: uuid("quote_id"),
    lostReason: text("lost_reason"),
    closedAt: ts("closed_at"),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (t) => [index("opportunities_client_idx").on(t.clientId), index("opportunities_stage_idx").on(t.companyId, t.stage), index("opportunities_quote_idx").on(t.quoteId)],
);

/**
 * Factures. Une fois émises (status != draft), elles sont immuables :
 * un trigger SQL bloque toute modification des montants et lignes. Correction = avoir.
 */
export const invoices = pgTable(
  "invoices",
  {
    id: id(),
    companyId: companyId(),
    number: text("number"), // attribué à l'émission uniquement
    kind: text("kind").notNull().default("invoice"), // invoice | deposit | progress (situation) | final | credit_note
    clientId: uuid("client_id").notNull().references(() => clients.id),
    siteId: uuid("site_id").references(() => sites.id),
    quoteId: uuid("quote_id"),
    creditedInvoiceId: uuid("credited_invoice_id"),
    title: text("title").notNull(),
    status: text("status").notNull().default("draft"), // draft | issued | partially_paid | paid | cancelled
    issueDate: date("issue_date"),
    dueDate: date("due_date"),
    totalHtCents: integer("total_ht_cents").notNull().default(0),
    totalVatCents: integer("total_vat_cents").notNull().default(0),
    totalTtcCents: integer("total_ttc_cents").notNull().default(0),
    paidCents: integer("paid_cents").notNull().default(0),
    // Part annulée par des avoirs émis (positive sur la facture, négative sur l'avoir imputé).
    creditedCents: integer("credited_cents").notNull().default(0),
    notes: text("notes"),
    reverseCharge: boolean("reverse_charge").notNull().default(false),
    // Situation de travaux : avancement cumulé par ligne de devis et part facturée ici.
    progress: jsonb("progress").$type<ProgressDetail>(),
    // Retenue de garantie : comprise dans le TTC, mais pas exigible avant retention_due_date (vide = réception pas encore prononcée).
    retentionCents: integer("retention_cents").notNull().default(0),
    retentionDueDate: date("retention_due_date"),
    // Mentions propres à la facture ; vide = celles du devis. Figées à l'émission.
    legal: jsonb("legal").$type<DocLegal>(),
    maxTimes: integer("max_times"), // paiement en 1, 2 ou 3 fois ; vide = réglage de l'entreprise
    issuedAt: ts("issued_at"),
    remindersSent: integer("reminders_sent").notNull().default(0),
    // Relances suspendues : le client a répondu (email, WhatsApp, SMS, appel) ; reprise manuelle.
    remindersPausedAt: ts("reminders_paused_at"),
    lastReminderAt: ts("last_reminder_at"),
    createdBy: uuid("created_by"),
    version: version(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("invoices_number_uq").on(t.companyId, t.number), index("invoices_client_idx").on(t.clientId), index("invoices_site_idx").on(t.siteId)],
);

export interface ProgressDetail {
  number: number; // situation n°
  lines: { quoteLineId: string; percent: number; amountCents: number }[]; // % cumulé, HT facturé dans cette situation
  /** Acomptes repris dans cette situation, par taux de TVA (HT, positif). */
  deposits: { rate: number; amountCents: number }[];
  /** Repères imprimés sur la facture. */
  marketHtCents: number;
  doneHtCents: number; // travaux cumulés, cette situation comprise
}

/** Reste dû : TTC moins paiements et avoirs. */
export const invoiceDue = sql<number>`(${invoices.totalTtcCents} - ${invoices.paidCents} - ${invoices.creditedCents})::int`;
/** Exigible aujourd'hui : le reste dû, sans la retenue de garantie tant qu'elle n'est pas libérée. */
export const invoiceDueNow = sql<number>`greatest(${invoiceDue} - case when ${invoices.retentionDueDate} is null or ${invoices.retentionDueDate} > current_date then ${invoices.retentionCents} else 0 end, 0)::int`;
/** Date depuis laquelle ce reste est exigible : l'échéance, ou la libération quand il ne reste que la retenue. */
export const invoiceDueSince = sql<string>`case when ${invoices.retentionCents} > 0 and ${invoiceDue} <= ${invoices.retentionCents} then coalesce(${invoices.retentionDueDate}, ${invoices.dueDate}) else ${invoices.dueDate} end`;
/** Factures qui attendent un paiement (un avoir n'en attend pas). */
export const invoiceOpen = sql`${invoices.status} in ('issued','partially_paid') and ${invoices.kind} <> 'credit_note'`;
export const invoiceOverdue = sql`${invoiceOpen} and ${invoiceDueNow} > 0 and ${invoiceDueSince} < current_date`;

export const invoiceLines = pgTable("invoice_lines", {
  id: id(),
  companyId: companyId(),
  invoiceId: uuid("invoice_id").notNull().references(() => invoices.id, { onDelete: "cascade" }),
  position: integer("position").notNull().default(0),
  label: text("label").notNull(),
  unit: text("unit").notNull().default("u"),
  quantity: doublePrecision("quantity").notNull().default(1),
  unitPriceCents: integer("unit_price_cents").notNull(),
  vatRate: doublePrecision("vat_rate").notNull().default(20),
});

export const payments = pgTable(
  "payments",
  {
    id: id(),
    companyId: companyId(),
    invoiceId: uuid("invoice_id").notNull().references(() => invoices.id),
    amountCents: integer("amount_cents").notNull(),
    paidOn: date("paid_on").notNull(),
    method: text("method"), // virement, chèque, CB, espèces
    reference: text("reference"),
    createdBy: uuid("created_by"),
    // Rang et empreinte chaînée, calculés par la base (0048) : un paiement ne se modifie ni ne s'efface.
    seq: integer("seq").notNull().default(0),
    seal: text("seal").notNull().default(""),
    createdAt: createdAt(),
  },
  (t) => [index("payments_invoice_idx").on(t.invoiceId), uniqueIndex("payments_seq_uq").on(t.companyId, t.seq)],
);

/** Lettre telle qu'elle est partie : elle doit pouvoir être réimprimée à l'identique. */
export interface NoticeLetter { channel: "email" | "registered" | "hand"; date: string; signer: string; deadlineDays: number; since: string; claim: Claim; pro: boolean; extra: string | null; reminders: string[] }

/** Relances et mises en demeure d'une facture : preuve de ce qui a été envoyé, quand et comment. */
export const invoiceReminders = pgTable(
  "invoice_reminders",
  {
    id: id(),
    companyId: companyId(),
    invoiceId: uuid("invoice_id").notNull().references(() => invoices.id, { onDelete: "cascade" }),
    level: integer("level").notNull(), // 1 rappel | 2 relance ferme | 3 mise en demeure
    channel: text("channel").notNull(), // email | registered (recommandé) | hand (remise en main propre)
    recipient: text("recipient"),
    text: text("text"),
    letter: jsonb("letter").$type<NoticeLetter>(),
    trackingNumber: text("tracking_number"),
    deadlineOn: date("deadline_on"),
    sentOn: date("sent_on").notNull(),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
  },
  (t) => [index("invoice_reminders_invoice_idx").on(t.invoiceId, t.createdAt)],
);

export const expenses = pgTable(
  "expenses",
  {
    id: id(),
    companyId: companyId(),
    siteId: uuid("site_id").references(() => sites.id),
    supplierId: uuid("supplier_id"),
    purchaseOrderId: uuid("purchase_order_id"),
    category: text("category").notNull().default("material"), // material | subcontracting | equipment | fuel | other
    label: text("label").notNull(),
    amountHtCents: integer("amount_ht_cents").notNull(),
    vatCents: integer("vat_cents").notNull().default(0),
    spentOn: date("spent_on").notNull(),
    documentId: uuid("document_id"),
    notes: text("notes"),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("expenses_site_idx").on(t.siteId), index("expenses_company_idx").on(t.companyId, t.spentOn)],
);

/** Échéancier financier lié à un chantier (acomptes, situations). */
export const paymentSchedules = pgTable("payment_schedules", {
  id: id(),
  companyId: companyId(),
  siteId: uuid("site_id").references(() => sites.id, { onDelete: "cascade" }),
  quoteId: uuid("quote_id"),
  label: text("label").notNull(),
  percent: doublePrecision("percent"),
  amountCents: integer("amount_cents"),
  dueDate: date("due_date"),
  invoiceId: uuid("invoice_id"),
  createdAt: createdAt(),
});

export type QuoteLineInput = {
  label: string;
  unit?: string;
  quantity: number;
  unitPriceCents: number;
  unitCostCents?: number | null;
  vatRate?: number;
  section?: string | null;
  kind?: string | null;
  priceItemId?: string | null;
  priceStatus?: "confirmed" | "estimate" | "missing";
};

/** Tarifs fournisseurs importés : un relevé par ligne, l'historique est conservé. */
export const supplierPrices = pgTable(
  "supplier_prices",
  {
    id: id(),
    companyId: companyId(),
    supplierId: uuid("supplier_id").notNull(),
    priceItemId: uuid("price_item_id").references(() => priceItems.id, { onDelete: "set null" }),
    supplierRef: text("supplier_ref"),
    label: text("label").notNull(),
    unit: text("unit"),
    purchasePriceCents: integer("purchase_price_cents").notNull(),
    validFrom: date("valid_from").notNull(),
    availability: text("availability"), // in_stock | on_order | unavailable ; vide : pas dit
    availableQuantity: doublePrecision("available_quantity"),
    leadDays: integer("lead_days"), // délai pour cet article, sinon celui du fournisseur
    source: text("source").notNull().default("import"), // import | manual | catalog (catalogue relié)
    importedBy: uuid("imported_by"),
    createdAt: createdAt(),
  },
  (t) => [index("supplier_prices_item_idx").on(t.companyId, t.priceItemId, t.supplierId), index("supplier_prices_supplier_idx").on(t.companyId, t.supplierId)],
);

/** Lignes de relevé bancaire importées, à rapprocher des paiements clients et des dépenses. */
export const bankLines = pgTable(
  "bank_lines",
  {
    id: id(),
    companyId: companyId(),
    bookedOn: date("booked_on").notNull(),
    label: text("label").notNull(),
    amountCents: integer("amount_cents").notNull(), // crédit > 0, débit < 0
    importHash: text("import_hash").notNull(),
    status: text("status").notNull().default("unmatched"), // unmatched | matched | ignored
    paymentId: uuid("payment_id").references(() => payments.id, { onDelete: "set null" }),
    expenseId: uuid("expense_id").references(() => expenses.id, { onDelete: "set null" }),
    matchedBy: uuid("matched_by"),
    importedBy: uuid("imported_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("bank_lines_hash_uq").on(t.companyId, t.importHash), index("bank_lines_status_idx").on(t.companyId, t.status, t.bookedOn)],
);

/** Métrés : dimensions saisies ou lues sur un plan, quantités calculées par src/lib/takeoff.ts, puis reprises dans un devis. */
export const takeoffs = pgTable(
  "takeoffs",
  {
    id: id(),
    companyId: companyId(),
    siteId: uuid("site_id").references(() => sites.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    items: jsonb("items").$type<TakeoffItem[]>().notNull().default([]),
    notes: text("notes"),
    planId: uuid("plan_id"), // plan lu par l'IA pour préremplir ce métré
    quoteId: uuid("quote_id"), // dernier devis alimenté par ce métré
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (t) => [index("takeoffs_company_idx").on(t.companyId, t.createdAt)],
);

/** Encaissement en ligne d'une entreprise : son propre compte Stripe, son logo sur la page de paiement. Jamais de donnée bancaire du client. */
export const paymentSettings = pgTable("payment_settings", {
  id: id(),
  companyId: companyId().unique(),
  accountId: text("account_id").unique(),
  ready: boolean("ready").notNull().default(false), // le prestataire accepte les cartes pour ce compte
  enabled: boolean("enabled").notNull().default(true), // choix de l'entreprise
  maxCardCents: integer("max_card_cents"), // au-dessus, virement seulement
  maxTimes: integer("max_times").notNull().default(1), // paiement étalé par l'entreprise elle-même, sans crédit : 1 (non), 2 ou 3 fois
  klarna: boolean("klarna").notNull().default(false), // paiement en 3 fois par Klarna, si l'offre est ouverte
  logo: bytes("logo"), // WebP réduit, montré au client
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Paiements ouverts par les clients. L'argent va directement sur le compte de l'entreprise. */
export const onlinePayments = pgTable(
  "online_payments",
  {
    id: id(),
    companyId: companyId(),
    invoiceId: uuid("invoice_id").notNull().references(() => invoices.id),
    accountId: text("account_id").notNull(),
    checkoutId: text("checkout_id").notNull().unique(), // cs_… (page de paiement) ou pi_… (échéance débitée)
    planId: uuid("plan_id"), // paiement en plusieurs fois
    method: text("method").notNull().default("card"), // card | klarna
    paymentIntent: text("payment_intent"),
    amountCents: integer("amount_cents").notNull(),
    status: text("status").notNull().default("open"), // open | processing | paid | failed | expired
    excessCents: integer("excess_cents").notNull().default(0), // reçu alors que la facture était déjà réglée : à rendre
    refundedCents: integer("refunded_cents").notNull().default(0),
    dispute: text("dispute"), // open | won | lost
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("online_payments_invoice_idx").on(t.invoiceId, t.createdAt), index("online_payments_open_idx").on(t.createdAt).where(sql`status in ('open', 'processing')`)],
);

/**
 * Facture payée en 2 ou 3 fois, délai accordé par l'entreprise elle-même : ni frais, ni intérêts, ni prêteur.
 * Le premier paiement enregistre la carte chez Stripe, jamais ici.
 */
export const paymentPlans = pgTable(
  "payment_plans",
  {
    id: id(),
    companyId: companyId(),
    invoiceId: uuid("invoice_id").notNull().references(() => invoices.id),
    accountId: text("account_id").notNull(),
    status: text("status").notNull().default("open"), // open (pas encore payé) | active | done | stopped
    parts: jsonb("parts").$type<{ on: string; cents: number }[]>().notNull(), // la première est payée tout de suite
    next: integer("next").notNull().default(1), // échéance à débiter
    nextOn: date("next_on"), // jour du prochain essai
    tries: integer("tries").notNull().default(0),
    noticed: integer("noticed").notNull().default(0), // dernière échéance annoncée au client
    customerId: text("customer_id"),
    paymentMethodId: text("payment_method_id"),
    acceptedAt: ts("accepted_at").notNull().defaultNow(),
    acceptedIp: text("accepted_ip"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("payment_plans_invoice_idx").on(t.invoiceId, t.createdAt), uniqueIndex("payment_plans_active_uq").on(t.invoiceId).where(sql`status = 'active'`), index("payment_plans_due_idx").on(t.nextOn).where(sql`status = 'active'`)],
);
