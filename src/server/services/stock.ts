import "server-only";
import { z } from "zod";
import { dateFr, euros } from "@/lib/format";
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import type { Tx } from "../db";
import { companies, expenses, purchaseOrderLines, purchaseOrders, sites, stockItems, stockMovements, suppliers } from "../db/schema";
import { accessibleSiteIds, assertSiteAccess, can, requirePerm, siteFilter, type Ctx } from "../permissions";
import { record } from "../events/record";
import { AppError, forbidden, notFound } from "../lib/errors";
import { sendEmail } from "../integrations/email";
import { assertRefs, mutate, nextNumber, parse, read, today, zDate, zEmail, zId, zOptText, zText } from "./_base";

const zQty = z.number().positive().max(1_000_000);

// ---------- Fournisseurs ----------

export const supplierInput = z.object({
  name: zText(200),
  contactName: zOptText(200),
  email: zEmail,
  phone: zOptText(40),
  address: zOptText(300),
  website: zOptText(200),
  preferred: z.boolean().default(false),
  deliveryDays: z.number().int().min(0).max(365).nullish(),
  transportCents: z.number().int().min(0).max(10_000_000).nullish(),
  freeShippingCents: z.number().int().min(0).max(100_000_000).nullish(),
  minOrderCents: z.number().int().min(0).max(100_000_000).nullish(),
  paymentDays: z.number().int().min(0).max(365).nullish(),
  terms: zOptText(1000),
  notes: zOptText(2000),
});

export async function listSuppliers(ctx: Ctx, q?: string) {
  requirePerm(ctx, "stock.read");
  return read(ctx, (tx) =>
    tx
      .select()
      .from(suppliers)
      .where(and(isNull(suppliers.deletedAt), q ? ilike(suppliers.name, `%${q.trim()}%`) : undefined))
      .orderBy(desc(suppliers.preferred), asc(suppliers.name))
      .limit(300),
  );
}

export async function upsertSupplier(ctx: Ctx, input: z.input<typeof supplierInput>, id?: string) {
  requirePerm(ctx, "purchasing.order");
  const d = parse(supplierInput, input);
  return mutate(ctx, async (tx) => {
    const [s] = id
      ? await tx.update(suppliers).set({ ...d, updatedAt: new Date() }).where(eq(suppliers.id, id)).returning()
      : await tx.insert(suppliers).values({ ...d, companyId: ctx.companyId }).returning();
    if (!s) throw notFound("Fournisseur");
    await record(tx, ctx, { type: id ? "supplier.updated" : "supplier.created", entityType: "supplier", entityId: s.id, payload: { name: s.name } });
    return s;
  });
}

// ---------- Articles et équipements ----------

export const stockItemInput = z.object({
  kind: z.enum(["consumable", "equipment"]).default("consumable"),
  name: zText(200),
  sku: zOptText(60),
  unit: z.string().trim().min(1).max(20).default("u"),
  minQuantity: z.number().min(0).max(1_000_000).nullish(),
  location: zOptText(120),
  supplierId: zId.nullish(),
  unitCostCents: z.number().int().min(0).max(100_000_000).nullish(),
  condition: zOptText(120),
});

/** Prix d'achat : direction et personnes qui passent les commandes. Les équipes voient les quantités, pas les montants. */
export const seesPurchasePrices = (ctx: Ctx) => can(ctx, "finance.read") || can(ctx, "purchasing.order");

export async function listStock(ctx: Ctx, opts: { q?: string; kind?: string; low?: boolean } = {}) {
  requirePerm(ctx, "stock.read");
  const q = opts.q?.trim();
  return read(ctx, async (tx) => {
    const rows = await tx
      .select({ item: stockItems, supplierName: suppliers.name, siteName: sites.name })
      .from(stockItems)
      .leftJoin(suppliers, eq(suppliers.id, stockItems.supplierId))
      .leftJoin(sites, eq(sites.id, stockItems.currentSiteId))
      .where(
        and(
          isNull(stockItems.deletedAt),
          opts.kind ? eq(stockItems.kind, opts.kind) : undefined,
          q ? or(ilike(stockItems.name, `%${q}%`), ilike(stockItems.sku, `%${q}%`), ilike(stockItems.location, `%${q}%`)) : undefined,
          opts.low ? sql`${stockItems.minQuantity} is not null and ${stockItems.quantity} < ${stockItems.minQuantity}` : undefined,
        ),
      )
      .orderBy(asc(stockItems.name))
      .limit(1000);
    const showCost = seesPurchasePrices(ctx);
    return rows.map((r) => ({ ...r, item: showCost ? r.item : { ...r.item, unitCostCents: null }, low: r.item.minQuantity != null && r.item.quantity < r.item.minQuantity }));
  });
}

export async function getStockItem(ctx: Ctx, id: string) {
  requirePerm(ctx, "stock.read");
  return read(ctx, async (tx) => {
    const [row] = await tx.select({ item: stockItems, supplierName: suppliers.name, siteName: sites.name }).from(stockItems).leftJoin(suppliers, eq(suppliers.id, stockItems.supplierId)).leftJoin(sites, eq(sites.id, stockItems.currentSiteId)).where(and(eq(stockItems.id, id), isNull(stockItems.deletedAt)));
    if (!row) throw notFound("Article");
    const moves = await tx
      .select({ m: stockMovements, siteName: sites.name })
      .from(stockMovements)
      .leftJoin(sites, eq(sites.id, stockMovements.siteId))
      .where(eq(stockMovements.stockItemId, id))
      .orderBy(desc(stockMovements.createdAt))
      .limit(100);
    // Chantiers qui peuvent en rendre au dépôt, dans la limite de ce que la personne gère.
    const onSites = row.item.kind === "consumable" && can(ctx, "stock.write") ? (await itemOnSites(tx, row.item, await accessibleSiteIds(tx, ctx, "stock.write"))).map(({ siteId, siteName, quantity }) => ({ siteId, siteName, quantity })) : [];
    const prices = seesPurchasePrices(ctx);
    return { ...row, item: prices ? row.item : { ...row.item, unitCostCents: null }, moves: prices ? moves : moves.map((x) => ({ ...x, m: { ...x.m, costCents: null } })), onSites };
  });
}

/** Retrouve un équipement par son code QR (scan sur téléphone). */
export async function findByQr(ctx: Ctx, code: string) {
  requirePerm(ctx, "stock.read");
  const c = code.trim().toUpperCase().slice(0, 40);
  if (!/^[A-Z0-9-]{3,40}$/.test(c)) return null;
  return read(ctx, async (tx) => {
    const [row] = await tx.select({ id: stockItems.id }).from(stockItems).where(and(eq(stockItems.qrCode, c), isNull(stockItems.deletedAt)));
    return row?.id ?? null;
  });
}

/** Contenu encodé dans l'étiquette QR : une adresse qui ouvre la fiche, même avec l'appareil photo du téléphone. */
export function qrTarget(code: string) {
  return `${(process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "")}/q/${encodeURIComponent(code)}`;
}

export async function upsertStockItem(ctx: Ctx, input: z.input<typeof stockItemInput> & { quantity?: number }, id?: string) {
  requirePerm(ctx, "stock.write");
  if (grantScope(ctx, "stock.write") !== "all") throw forbidden("Seul un responsable crée ou modifie les articles");
  const d = parse(stockItemInput, input);
  const initial = id ? 0 : Math.max(0, input.quantity ?? 0);
  return mutate(ctx, async (tx) => {
    await assertRefs(tx, suppliers, [d.supplierId], "Fournisseur");
    const qr = d.kind === "equipment" && !id ? `EQ-${crypto.randomUUID().slice(0, 8).toUpperCase()}` : undefined;
    const [s] = id
      ? await tx.update(stockItems).set({ ...d, updatedAt: new Date(), version: sql`${stockItems.version} + 1` }).where(eq(stockItems.id, id)).returning()
      : await tx.insert(stockItems).values({ ...d, companyId: ctx.companyId, quantity: initial, qrCode: qr }).returning();
    if (!s) throw notFound("Article");
    if (initial > 0) await tx.insert(stockMovements).values({ companyId: ctx.companyId, stockItemId: s.id, delta: initial, reason: "in", note: "Stock initial", createdBy: ctx.userId });
    await record(tx, ctx, { type: id ? "stock.item_updated" : "stock.item_created", entityType: "stock_item", entityId: s.id, payload: { name: s.name } });
    return s;
  });
}

const grantScope = (ctx: Ctx, perm: "stock.write") => ctx.grants.get(perm)?.scope;

/** Quantités au millième : sans cela, 9,7 devient 9,700000000000001 et le dernier sac ne peut plus sortir. */
const round3 = (n: number) => Math.round(n * 1000) / 1000;
const addQty = (delta: number) => sql`round((${stockItems.quantity} + ${delta})::numeric, 3)::double precision`;

export const movementInput = z.object({
  stockItemId: zId,
  reason: z.enum(["in", "out", "return", "adjustment", "transfer"]).describe("return : matériel rendu au dépôt par un chantier (siteId obligatoire)"),
  quantity: z.number().min(-1_000_000).max(1_000_000),
  siteId: zId.nullish(),
  note: zOptText(500),
});

/** Quantités sorties vers des chantiers et pas encore rendues, avec leur coût restant. */
async function itemOnSites(tx: Tx, item: typeof stockItems.$inferSelect, siteIds: string[] | null) {
  const rows = await tx
    .select({ siteId: stockMovements.siteId, siteName: sites.name, reason: stockMovements.reason, delta: stockMovements.delta, costCents: stockMovements.costCents })
    .from(stockMovements)
    .innerJoin(sites, eq(sites.id, stockMovements.siteId))
    .where(and(eq(stockMovements.stockItemId, item.id), inArray(stockMovements.reason, ["out", "return"]), isNull(sites.deletedAt), siteFilter(stockMovements.siteId, siteIds)));
  const by = new Map<string, { siteId: string; siteName: string; quantity: number; costCents: number }>();
  for (const m of rows) {
    const x = by.get(m.siteId!) ?? { siteId: m.siteId!, siteName: m.siteName, quantity: 0, costCents: 0 };
    x.quantity = round3(x.quantity - m.delta);
    // Sorties d'avant l'enregistrement du coût : prix actuel de l'article.
    x.costCents += m.costCents ?? Math.round(-m.delta * (item.unitCostCents ?? 0));
    by.set(m.siteId!, x);
  }
  return [...by.values()].filter((x) => x.quantity > 0).map((x) => ({ ...x, costCents: Math.max(0, x.costCents) }));
}

/**
 * Mouvement de stock. Une sortie vers un chantier crée la dépense correspondante (coût réel du chantier).
 * Un retour au dépôt retire du chantier exactement le coût compté à la sortie.
 * Équipement : « transfer » change le chantier où il se trouve (siteId vide = retour au dépôt).
 */
export async function moveStock(ctx: Ctx, input: z.input<typeof movementInput>) {
  requirePerm(ctx, "stock.write");
  const d = parse(movementInput, input);
  return mutate(ctx, async (tx) => {
    if (d.siteId) await assertSiteAccess(tx, ctx, "stock.write", d.siteId);
    else if (grantScope(ctx, "stock.write") !== "all") throw forbidden("Précisez le chantier concerné");
    const [item] = await tx.select().from(stockItems).where(and(eq(stockItems.id, d.stockItemId), isNull(stockItems.deletedAt))).for("update");
    if (!item) throw notFound("Article");

    if (d.reason === "transfer") {
      if (item.kind !== "equipment") throw new AppError("Seuls les équipements se transfèrent ; pour un consommable, faites une sortie", "invalid");
      await tx.update(stockItems).set({ currentSiteId: d.siteId ?? null, updatedAt: new Date() }).where(eq(stockItems.id, item.id));
      await tx.insert(stockMovements).values({ companyId: ctx.companyId, stockItemId: item.id, siteId: d.siteId ?? null, delta: 0, reason: "transfer", note: d.note, createdBy: ctx.userId });
      await record(tx, ctx, { type: "stock.equipment_moved", entityType: "stock_item", entityId: item.id, payload: { name: item.name, siteId: d.siteId ?? null } });
      return { item: { ...item, currentSiteId: d.siteId ?? null } };
    }

    if (item.kind === "equipment" && d.reason === "return") throw new AppError("Un équipement revient au dépôt avec « Déplacer »", "invalid");
    if (d.reason !== "adjustment" && d.quantity <= 0) throw new AppError("Quantité positive attendue", "invalid");
    if (d.reason === "adjustment" && grantScope(ctx, "stock.write") !== "all") throw forbidden("Les ajustements d'inventaire sont réservés aux responsables");
    const delta = d.reason === "out" ? -d.quantity : d.quantity;
    if (round3(item.quantity + delta) < 0) throw new AppError(`Stock insuffisant : ${item.quantity} ${item.unit} disponible(s)`, "conflict");
    let refund = 0;
    if (d.reason === "return") {
      if (!d.siteId) throw new AppError("Indiquez le chantier qui rend le matériel", "invalid");
      const [on] = await itemOnSites(tx, item, [d.siteId]);
      if (!on || d.quantity > on.quantity) throw new AppError(`Ce chantier a reçu ${on ? on.quantity : 0} ${item.unit} du dépôt : il ne peut pas en rendre plus`, "conflict");
      // Tout est rendu : le coût restant part en entier, sans centime oublié.
      refund = d.quantity === on.quantity ? on.costCents : Math.round((on.costCents * d.quantity) / on.quantity);
    }
    const [updated] = await tx.update(stockItems).set({ quantity: addQty(delta), updatedAt: new Date() }).where(eq(stockItems.id, item.id)).returning();
    await tx.insert(stockMovements).values({ companyId: ctx.companyId, stockItemId: item.id, siteId: d.siteId ?? null, delta, reason: d.reason, costCents: d.reason === "return" ? -refund : d.reason === "out" && d.siteId ? Math.round(d.quantity * (item.unitCostCents ?? 0)) : null, note: d.note, createdBy: ctx.userId });
    if (refund > 0) {
      await tx.insert(expenses).values({ companyId: ctx.companyId, siteId: d.siteId, supplierId: item.supplierId, category: "material", label: `${item.name} rendu au dépôt × ${d.quantity} ${item.unit}`, amountHtCents: -refund, spentOn: today(), notes: "Retour au dépôt", createdBy: ctx.userId });
    }
    if (d.reason === "out" && d.siteId && item.unitCostCents) {
      await tx.insert(expenses).values({ companyId: ctx.companyId, siteId: d.siteId, supplierId: item.supplierId, category: "material", label: `${item.name} (stock) × ${d.quantity} ${item.unit}`, amountHtCents: Math.round(d.quantity * item.unitCostCents), spentOn: today(), notes: "Sortie de stock", createdBy: ctx.userId });
    }
    await record(tx, ctx, { type: "stock.moved", entityType: "stock_item", entityId: item.id, payload: { name: item.name, delta, reason: d.reason, siteId: d.siteId ?? null, quantity: updated.quantity } });
    return { item: updated };
  });
}

// ---------- Commandes fournisseurs ----------

export const PO_STATUS = ["draft", "requested", "approved", "ordered", "partially_delivered", "delivered", "closed", "cancelled"] as const;

export const poInput = z.object({
  supplierId: zId,
  siteId: zId.nullish(),
  expectedDate: zDate.nullish(),
  notes: zOptText(2000),
  lines: z
    .array(z.object({ stockItemId: zId.nullish(), label: zText(300), unit: z.string().trim().min(1).max(20).default("u"), quantity: zQty, unitPriceCents: z.number().int().min(0).max(100_000_000).default(0) }))
    .min(1)
    .max(200),
});

export async function poScope(tx: Tx, ctx: Ctx) {
  const ids = await accessibleSiteIds(tx, ctx, "stock.read");
  return ids === null ? undefined : siteFilter(purchaseOrders.siteId, ids);
}

export async function listPurchaseOrders(ctx: Ctx, opts: { status?: string; siteId?: string } = {}) {
  requirePerm(ctx, "stock.read");
  const rows = await read(ctx, async (tx) =>
    tx
      .select({ po: purchaseOrders, supplierName: suppliers.name, siteName: sites.name })
      .from(purchaseOrders)
      .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
      .leftJoin(sites, eq(sites.id, purchaseOrders.siteId))
      .where(and(await poScope(tx, ctx), opts.status ? eq(purchaseOrders.status, opts.status) : undefined, opts.siteId ? eq(purchaseOrders.siteId, opts.siteId) : undefined))
      .orderBy(desc(purchaseOrders.createdAt))
      .limit(300),
  );
  const prices = seesPurchasePrices(ctx);
  return rows.map((r) => ({ ...r, po: { ...r.po, totalHtCents: prices ? r.po.totalHtCents : null } }));
}

export async function getPurchaseOrder(ctx: Ctx, id: string) {
  requirePerm(ctx, "stock.read");
  return read(ctx, async (tx) => {
    const [row] = await tx
      .select({ po: purchaseOrders, supplier: suppliers, siteName: sites.name })
      .from(purchaseOrders)
      .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
      .leftJoin(sites, eq(sites.id, purchaseOrders.siteId))
      .where(and(eq(purchaseOrders.id, id), await poScope(tx, ctx)));
    if (!row) throw notFound("Commande");
    const lines = await tx.select().from(purchaseOrderLines).where(eq(purchaseOrderLines.purchaseOrderId, id));
    const prices = seesPurchasePrices(ctx);
    const mySites = can(ctx, "sites.read") ? await accessibleSiteIds(tx, ctx, "sites.read") : [];
    return { ...row, canOpenSite: !!row.po.siteId && (mySites === null || mySites.includes(row.po.siteId)), po: { ...row.po, totalHtCents: prices ? row.po.totalHtCents : null }, lines: lines.map((l) => ({ ...l, unitPriceCents: prices ? l.unitPriceCents : null })) };
  });
}

/**
 * Demande de commande (ouvrier, chef) ou commande directe (responsable achats : statut « approved »).
 * `automatic` : commande faite sans personne. Contrôle des plafonds dans la même transaction ; il lève une erreur pour tout arrêter.
 */
export async function createPurchaseOrder(ctx: Ctx, input: z.input<typeof poInput>, automatic?: (tx: Tx, totalCents: number) => Promise<void>) {
  requirePerm(ctx, "purchasing.request");
  const d = parse(poInput, input);
  const direct = can(ctx, "purchasing.approve");
  return mutate(ctx, async (tx) => {
    if (d.siteId) await assertSiteAccess(tx, ctx, "purchasing.request", d.siteId);
    const [sup] = await tx.select({ id: suppliers.id }).from(suppliers).where(and(eq(suppliers.id, d.supplierId), isNull(suppliers.deletedAt)));
    if (!sup) throw notFound("Fournisseur");
    const itemIds = d.lines.map((l) => l.stockItemId).filter(Boolean) as string[];
    if (itemIds.length) {
      const found = await tx.select({ id: stockItems.id }).from(stockItems).where(inArray(stockItems.id, itemIds));
      if (found.length !== new Set(itemIds).size) throw new AppError("Article de stock inconnu", "invalid");
    }
    const total = d.lines.reduce((s, l) => s + Math.round(l.quantity * l.unitPriceCents), 0);
    await automatic?.(tx, total);
    const number = await nextNumber(tx, ctx.companyId, "purchase_order", "BC");
    const [po] = await tx
      .insert(purchaseOrders)
      .values({ companyId: ctx.companyId, number, supplierId: d.supplierId, siteId: d.siteId ?? null, expectedDate: d.expectedDate ?? null, notes: d.notes, status: direct ? "approved" : "requested", automatic: !!automatic, totalHtCents: total, requestedBy: ctx.userId, approvedBy: direct ? ctx.userId : null })
      .returning();
    await tx.insert(purchaseOrderLines).values(d.lines.map((l) => ({ ...l, stockItemId: l.stockItemId ?? null, companyId: ctx.companyId, purchaseOrderId: po.id })));
    await record(tx, ctx, { type: direct ? "purchase_order.approved" : "purchase_order.requested", entityType: "purchase_order", entityId: po.id, payload: { number, siteId: po.siteId, totalHtCents: total } });
    return po;
  });
}

const TRANSITIONS: Record<string, { from: string[]; perm: "purchasing.approve" | "purchasing.order" }> = {
  approved: { from: ["requested"], perm: "purchasing.approve" },
  ordered: { from: ["approved"], perm: "purchasing.order" },
  cancelled: { from: ["draft", "requested", "approved", "ordered"], perm: "purchasing.approve" },
  // Le reste n'arrivera jamais : on garde ce qui est reçu. Réversible si le fournisseur livre finalement.
  closed: { from: ["partially_delivered"], perm: "purchasing.approve" },
  partially_delivered: { from: ["closed"], perm: "purchasing.approve" },
};

export async function setPurchaseOrderStatus(ctx: Ctx, id: string, status: "approved" | "ordered" | "cancelled" | "closed" | "partially_delivered") {
  const t = TRANSITIONS[status];
  if (!t) throw new AppError("Action inconnue", "invalid");
  requirePerm(ctx, t.perm);
  return mutate(ctx, async (tx) => {
    const [po] = await tx.select().from(purchaseOrders).where(and(eq(purchaseOrders.id, id), await poScope(tx, ctx))).for("update");
    if (!po) throw notFound("Commande");
    if (!t.from.includes(po.status)) throw new AppError(`Impossible depuis le statut actuel (${po.status})`, "conflict");
    const [out] = await tx
      .update(purchaseOrders)
      .set({ status, updatedAt: new Date(), ...(status === "approved" ? { approvedBy: ctx.userId } : {}) })
      .where(eq(purchaseOrders.id, id))
      .returning();
    await record(tx, ctx, { type: status === "partially_delivered" ? "purchase_order.reopened" : `purchase_order.${status}`, entityType: "purchase_order", entityId: id, payload: { number: po.number, siteId: po.siteId } });
    return out;
  });
}

/** Envoi du bon de commande au fournisseur par email (si un fournisseur d'email est configuré), puis statut « commandé ». */
export async function sendPurchaseOrder(ctx: Ctx, id: string) {
  requirePerm(ctx, "purchasing.order");
  const { po, supplier, siteName, lines } = await getPurchaseOrder(ctx, id);
  if (po.status !== "approved") throw new AppError("Seule une commande validée peut être envoyée", "conflict");
  if (!supplier.email) throw new AppError("Ce fournisseur n'a pas d'adresse email", "invalid");
  const [place] = await read(ctx, (tx) => po.siteId
    ? tx.select({ address: sites.address, postalCode: sites.postalCode, city: sites.city }).from(sites).where(eq(sites.id, po.siteId))
    : tx.select({ address: companies.address, postalCode: sql<null>`null`, city: sql<null>`null` }).from(companies).where(eq(companies.id, ctx.companyId)));
  const where = [place?.address, [place?.postalCode, place?.city].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  const text = [
    `Bonjour${supplier.contactName ? ` ${supplier.contactName}` : ""},`,
    "",
    `Merci de bien vouloir nous livrer la commande ${po.number}${siteName ? ` pour le chantier « ${siteName} »` : ""}${po.expectedDate ? `, pour le ${dateFr(po.expectedDate)}` : ""} :`,
    ...lines.map((l) => `- ${l.quantity} ${l.unit} ${l.label}`),
    where ? `\nAdresse de livraison : ${where}` : "",
    po.notes ? `\n${po.notes}` : "",
    // Personne n'a relu les prix : le fournisseur doit parler avant de livrer plus cher.
    po.automatic ? `\nMontant attendu d'après vos derniers prix : ${euros(po.totalHtCents)} HT. Si vos prix ont augmenté, prévenez-nous avant de livrer.` : "",
    "",
    `Cordialement,\n${ctx.userName}\n${ctx.companyName}`,
  ].join("\n");
  const r = await sendEmail({ to: supplier.email, subject: `Commande ${po.number} - ${ctx.companyName}`, text, companyId: ctx.companyId });
  if (!r.sent) throw new AppError("Email non envoyé : aucun service d'envoi n'est configuré. Transmettez la commande au fournisseur puis marquez-la « commandée ».", "invalid");
  return setPurchaseOrderStatus(ctx, id, "ordered");
}

/** Nouvelle date annoncée par le fournisseur : l'alerte de retard et les relances repartent de cette date. */
export async function setExpectedDate(ctx: Ctx, id: string, date: string) {
  requirePerm(ctx, "purchasing.order");
  const expectedDate = parse(zDate, date);
  await mutate(ctx, async (tx) => {
    const [po] = await tx.select().from(purchaseOrders).where(and(eq(purchaseOrders.id, parse(zId, id)), await poScope(tx, ctx))).for("update");
    if (!po) throw notFound("Commande");
    if (!["requested", "approved", "ordered", "partially_delivered"].includes(po.status)) throw new AppError("Cette commande n'attend plus de livraison", "conflict");
    await tx.update(purchaseOrders).set({ expectedDate, updatedAt: new Date() }).where(eq(purchaseOrders.id, po.id));
    await record(tx, ctx, { type: "purchase_order.rescheduled", entityType: "purchase_order", entityId: po.id, payload: { number: po.number, siteId: po.siteId, from: po.expectedDate, to: expectedDate } });
  });
}

/** Réception (partielle ou totale). Les lignes liées au stock l'alimentent ; les autres deviennent des dépenses du chantier. */
export async function receivePurchaseOrder(ctx: Ctx, id: string, input: unknown) {
  requirePerm(ctx, "stock.write");
  const d = parse(z.object({ lines: z.array(z.object({ lineId: zId, quantity: z.number().min(0).max(1_000_000) })).min(1) }), input);
  return mutate(ctx, async (tx) => {
    const [po] = await tx.select().from(purchaseOrders).where(and(eq(purchaseOrders.id, id), await poScope(tx, ctx))).for("update");
    if (!po) throw notFound("Commande");
    if (!["ordered", "partially_delivered", "approved"].includes(po.status)) throw new AppError("Cette commande ne peut pas être réceptionnée", "conflict");
    if (po.siteId) await assertSiteAccess(tx, ctx, "stock.write", po.siteId);
    const lines = await tx.select().from(purchaseOrderLines).where(eq(purchaseOrderLines.purchaseOrderId, id));
    let expenseCents = 0;
    for (const r of d.lines) {
      if (!r.quantity) continue;
      const l = lines.find((x) => x.id === r.lineId);
      if (!l) throw new AppError("Ligne inconnue", "invalid");
      if (l.receivedQuantity + r.quantity > l.quantity * 1.1) throw new AppError(`« ${l.label} » : quantité reçue supérieure à la commande`, "invalid");
      await tx.update(purchaseOrderLines).set({ receivedQuantity: round3(l.receivedQuantity + r.quantity) }).where(eq(purchaseOrderLines.id, l.id));
      l.receivedQuantity = round3(l.receivedQuantity + r.quantity);
      if (l.stockItemId) {
        await tx.update(stockItems).set({ quantity: addQty(r.quantity), ...(l.unitPriceCents ? { unitCostCents: l.unitPriceCents } : {}), updatedAt: new Date() }).where(eq(stockItems.id, l.stockItemId));
        await tx.insert(stockMovements).values({ companyId: ctx.companyId, stockItemId: l.stockItemId, delta: r.quantity, reason: "delivery", note: `Commande ${po.number}`, createdBy: ctx.userId });
      } else if (po.siteId) {
        expenseCents += Math.round(r.quantity * l.unitPriceCents);
      }
    }
    if (expenseCents > 0) {
      await tx.insert(expenses).values({ companyId: ctx.companyId, siteId: po.siteId, supplierId: po.supplierId, purchaseOrderId: po.id, category: "material", label: `Livraison commande ${po.number}`, amountHtCents: expenseCents, spentOn: today(), createdBy: ctx.userId });
    }
    const complete = lines.every((l) => l.receivedQuantity >= l.quantity);
    const status = complete ? "delivered" : "partially_delivered";
    const [out] = await tx.update(purchaseOrders).set({ status, deliveredAt: complete ? new Date() : null, updatedAt: new Date() }).where(eq(purchaseOrders.id, id)).returning();
    await record(tx, ctx, { type: complete ? "purchase_order.delivered" : "purchase_order.partially_delivered", entityType: "purchase_order", entityId: id, payload: { number: po.number, siteId: po.siteId } });
    return out;
  });
}
