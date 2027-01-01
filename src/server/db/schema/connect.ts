import { boolean, date, doublePrecision, index, integer, jsonb, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import type { DeviceOptions, DeviceRule } from "@/lib/connect";
import { bytes, companyId, createdAt, deletedAt, id, ts, updatedAt } from "./_common";
import { sites, workers } from "./core";
import { documents, stockItems } from "./operations";

// ---------- BTP IA Connect : appareils, relevés, commandes ----------

/** Où BTP IA achète chaque produit, et à quel prix. Table globale, lue et écrite par la plateforme seule : jamais par une entreprise. */
export const connectOffers = pgTable("connect_offers", {
  productKey: text("product_key").primaryKey(),
  seller: text("seller").notNull(),
  url: text("url").notNull(),
  priceCents: integer("price_cents"),
  vat: text("vat"), // ttc | ht | vide = à confirmer
  availability: text("availability").notNull(),
  partner: boolean("partner").notNull().default(false), // plus utilisé depuis la revente (D-044)
  resaleOk: boolean("resale_ok").notNull().default(false), // le fournisseur accepte la revente
  marginBp: integer("margin_bp"), // vide = marge générale
  hidden: boolean("hidden").notNull().default(false),
  checkedOn: date("checked_on").notNull(),
  updatedAt: updatedAt(),
});

/** Réglages de la vente : une seule ligne, lue et écrite par la plateforme seule. */
export const connectSettings = pgTable("connect_settings", {
  id: text("id").primaryKey(), // main = appareils, website = option site web (D-056), support = adresse de contact (D-068)
  marginBp: integer("margin_bp").notNull().default(1500),
  salesOpen: boolean("sales_open").notNull().default(false),
  sellerName: text("seller_name"),
  sellerSiret: text("seller_siret"),
  sellerVat: text("seller_vat"),
  termsUrl: text("terms_url"),
  taxRateId: text("tax_rate_id"), // taux de TVA créé chez Stripe
  contactEmail: text("contact_email"), // ligne « support » : adresse publique de l'équipe BTP IA
  updatedAt: updatedAt(),
});

/**
 * Une vente payée : ce qu'elle nous coûte, et chez qui. Lue et écrite par la plateforme seule.
 * Sans clé étrangère : la trace comptable reste si l'entreprise cliente ferme son compte.
 */
export const connectSales = pgTable(
  "connect_sales",
  {
    checkoutId: text("checkout_id").primaryKey(), // paiement Stripe
    orderId: uuid("order_id").notNull(),
    buyer: text("buyer").notNull(),
    productKey: text("product_key").notNull(),
    productName: text("product_name").notNull(),
    quantity: integer("quantity").notNull(),
    soldHtCents: integer("sold_ht_cents").notNull(),
    paidTtcCents: integer("paid_ttc_cents").notNull(),
    paymentIntent: text("payment_intent"),
    seller: text("seller"),
    expectedHtCents: integer("expected_ht_cents"), // achat prévu au moment du paiement
    boughtHtCents: integer("bought_ht_cents"), // achat réel
    supplierRef: text("supplier_ref"),
    refundDue: boolean("refund_due").notNull().default(false), // payé deux fois, ou après annulation
    paidAt: ts("paid_at").notNull().defaultNow(),
    boughtAt: ts("bought_at"),
    refundedAt: ts("refunded_at"),
  },
  (t) => [index("connect_sales_order_idx").on(t.orderId), index("connect_sales_paid_idx").on(t.paidAt)],
);

/** Photo envoyée par l'administration, avec l'accord du fabricant ou du vendeur. Remplace l'image du catalogue. */
export const connectPhotos = pgTable("connect_photos", {
  productKey: text("product_key").primaryKey(),
  data: bytes("data").notNull(),
  credit: text("credit"),
  updatedAt: updatedAt(),
});

export const connectOrders = pgTable(
  "connect_orders",
  {
    id: id(),
    companyId: companyId(),
    productKey: text("product_key").notNull(),
    productName: text("product_name").notNull(),
    quantity: integer("quantity").notNull().default(1),
    siteId: uuid("site_id").references(() => sites.id, { onDelete: "set null" }),
    reason: text("reason"),
    status: text("status").notNull().default("requested"), // waiting | requested | approved | paid | ordered | received | refused | cancelled | refunded
    seller: text("seller"), // plus rempli depuis la revente (D-044)
    /** Prix de vente à l'unité, figé au moment du paiement. */
    unitHtCents: integer("unit_ht_cents"),
    checkoutId: text("checkout_id"), // paiement en cours chez Stripe
    deliveryAddress: text("delivery_address"),
    deliveryPhone: text("delivery_phone"),
    tracking: text("tracking"),
    paidAt: ts("paid_at"),
    paidHtCents: integer("paid_ht_cents"),
    expenseId: uuid("expense_id"),
    requestedBy: uuid("requested_by").notNull(),
    decidedBy: uuid("decided_by"),
    orderedAt: ts("ordered_at"),
    receivedAt: ts("received_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("connect_orders_company_idx").on(t.companyId, t.createdAt), index("connect_orders_product_idx").on(t.productKey, t.status)],
);

export interface DeviceState {
  /** Mesures hors limites en ce moment. */
  raised?: string[];
  /** Chantier vu lors des dernières positions, et nombre de fois de suite. */
  place?: { siteId: string; n: number };
  /** Dernier déplacement déjà proposé, pour ne pas le proposer deux fois. */
  proposed?: string;
  lastPhotoAt?: string;
  /** Dernier relevé gardé : les envois rapprochés mettent l'état à jour sans remplir l'historique. */
  lastRowAt?: string;
  lastAlarm?: { label: string; at: string };
}

export const connectDevices = pgTable(
  "connect_devices",
  {
    id: id(),
    companyId: companyId(),
    name: text("name").notNull(),
    category: text("category").notNull(), // lib/connect DEVICE_CATEGORIES
    productKey: text("product_key"),
    serial: text("serial"),
    status: text("status").notNull().default("active"), // pending (vu par une passerelle, à identifier) | active | paused
    // Liaison : clé propre à l'appareil, ou identifiant connu de la passerelle qui le relaie
    tokenHash: text("token_hash"),
    tokenAt: ts("token_at"),
    hubId: uuid("hub_id"),
    externalId: text("external_id"),
    // Rattachements
    siteId: uuid("site_id").references(() => sites.id, { onDelete: "set null" }),
    zoneId: uuid("zone_id"), // zone du chantier (site_zones)
    workerId: uuid("worker_id").references(() => workers.id, { onDelete: "set null" }),
    stockItemId: uuid("stock_item_id").references(() => stockItems.id, { onDelete: "set null" }),
    orderId: uuid("order_id"),
    rules: jsonb("rules").$type<DeviceRule[]>().notNull().default([]),
    options: jsonb("options").$type<DeviceOptions>().notNull().default({}),
    // Dernier état connu
    state: jsonb("state").$type<DeviceState>().notNull().default({}),
    lastSeenAt: ts("last_seen_at"),
    lastValues: jsonb("last_values").$type<Record<string, number>>().notNull().default({}),
    battery: integer("battery"),
    latitude: doublePrecision("latitude"),
    longitude: doublePrecision("longitude"),
    positionAt: ts("position_at"),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (t) => [
    index("connect_devices_company_idx").on(t.companyId, t.status),
    index("connect_devices_site_idx").on(t.siteId),
    uniqueIndex("connect_devices_token_uq").on(t.tokenHash),
    uniqueIndex("connect_devices_external_uq").on(t.companyId, t.hubId, t.externalId),
  ],
);

export const connectReadings = pgTable(
  "connect_readings",
  {
    id: id(),
    companyId: companyId(),
    deviceId: uuid("device_id").references(() => connectDevices.id, { onDelete: "cascade" }), // vide : cote prise au télémètre avec le téléphone
    siteId: uuid("site_id").references(() => sites.id, { onDelete: "set null" }),
    zoneId: uuid("zone_id"), // zone du chantier : cote prise dans une pièce
    kind: text("kind").notNull(), // data | position | image | alarm | measure
    at: ts("at").notNull(),
    label: text("label"),
    values: jsonb("values").$type<Record<string, number>>().notNull().default({}),
    latitude: doublePrecision("latitude"),
    longitude: doublePrecision("longitude"),
    documentId: uuid("document_id").references(() => documents.id, { onDelete: "set null" }),
    key: text("key"), // anti-doublon : un message renvoyé après une coupure n'est pas compté deux fois
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
  },
  (t) => [
    index("connect_readings_device_idx").on(t.deviceId, t.at),
    index("connect_readings_site_idx").on(t.siteId, t.kind, t.at),
    uniqueIndex("connect_readings_key_uq").on(t.companyId, t.key),
  ],
);
