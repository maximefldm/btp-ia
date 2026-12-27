import "server-only";
import { z } from "zod";
import { and, count, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import type { Tx } from "../db";
import { alerts, connectDevices, connectOffers, connectOrders, connectPhotos, connectReadings, expenses, sites, stockItems, users, workers } from "../db/schema";
import { accessibleSiteIds, assertSiteAccess, can, grantOf, requirePerm, siteFilter, type Ctx } from "../permissions";
import { record } from "../events/record";
import { AppError, forbidden, notFound } from "../lib/errors";
import { randomToken, sha256 } from "../lib/crypto";
import { DEVICE_CATEGORY_KEYS, healthOf, LINKED_CATEGORIES, METRIC_KEYS, METRICS, type DeviceCategory, type DeviceOptions } from "@/lib/connect";
import { photoOf, PRODUCT_MAP, PRODUCTS, type Offer, type Product } from "@/lib/connect-catalog";
import { mutate, parse, read, today, zId, zOptText, zText } from "./_base";
import { moveStock } from "./stock";

/** Espace ouvert à qui suit les appareils, demande du matériel ou prend des mesures, si l'entreprise garde le module. */
export const canConnect = (ctx: Ctx) => ctx.role !== "client" && !ctx.disabledModules.has("connect") && (can(ctx, "devices.read") || can(ctx, "purchasing.request") || can(ctx, "documents.write"));
const need = (ctx: Ctx) => {
  if (!canConnect(ctx)) throw forbidden("BTP IA Connect n'est pas activé pour vous");
};

/* ---------- Catalogue ---------- */

type Row = typeof connectOffers.$inferSelect;
export type PhotoRow = { key: string; credit: string | null; at: Date };
export const photoColumns = { key: connectPhotos.productKey, credit: connectPhotos.credit, at: connectPhotos.updatedAt };
const withPhoto = (p: Product, ph?: PhotoRow): Product => ({ ...p, photo: ph ? { src: `/api/connect/photos/${p.key}?v=${ph.at.getTime()}`, credit: ph.credit, source: null } : photoOf(p.key) });
export const withOffer = (p: Product, o?: Row, ph?: PhotoRow): Product => withPhoto(o ? { ...p, offer: { seller: o.seller, url: o.url, priceCents: o.priceCents, vat: o.vat as Offer["vat"], availability: o.availability as Offer["availability"], checkedOn: o.checkedOn, partner: o.partner } } : p, ph);

/** Produits proposés, avec l'offre à jour. L'ordre est celui du catalogue : il ne dépend jamais d'une commission. */
export async function listProducts(ctx: Ctx) {
  const [offers, photos] = await read(ctx, async (tx) => [await tx.select().from(connectOffers), await tx.select(photoColumns).from(connectPhotos)] as const);
  const rows = new Map(offers.map((o) => [o.productKey, o])), pics = new Map(photos.map((r) => [r.key, r]));
  return PRODUCTS.filter((p) => !rows.get(p.key)?.hidden).map((p) => withOffer(p, rows.get(p.key), pics.get(p.key)));
}
/** Le produit, même retiré du catalogue : une commande passée doit rester lisible. */
export async function getProduct(ctx: Ctx, key: string) {
  const p = PRODUCT_MAP.get(key);
  if (!p) throw notFound("Produit");
  const [[o], [ph]] = await read(ctx, async (tx) => [await tx.select().from(connectOffers).where(eq(connectOffers.productKey, key)), await tx.select(photoColumns).from(connectPhotos).where(eq(connectPhotos.productKey, key))] as const);
  return { ...withOffer(p, o, ph), hidden: o?.hidden ?? false };
}
/** Rien à brancher ou pas encore en vente : on note l'intérêt, on ne commande pas. */
export const isWaiting = (p: Product) => p.link === "soon" || p.offer.availability === "preorder";

/* ---------- Commandes ---------- */

const orderInput = z.object({ productKey: zText(60), quantity: z.number().int().min(1).max(50), siteId: zId.nullish(), reason: zOptText(500) });

export async function requestOrder(ctx: Ctx, input: z.input<typeof orderInput>) {
  need(ctx);
  requirePerm(ctx, "purchasing.request");
  const d = parse(orderInput, input);
  const p = await getProduct(ctx, d.productKey);
  if (p.hidden) throw new AppError("Ce produit n'est plus proposé", "conflict");
  return mutate(ctx, async (tx) => {
    if (d.siteId) await assertSiteAccess(tx, ctx, "purchasing.request", d.siteId);
    const status = isWaiting(p) ? "waiting" : can(ctx, "purchasing.approve") ? "approved" : "requested";
    const [o] = await tx.insert(connectOrders).values({ companyId: ctx.companyId, productKey: p.key, productName: p.name, quantity: d.quantity, siteId: d.siteId ?? null, reason: d.reason, status, seller: p.offer.seller, requestedBy: ctx.userId, decidedBy: status === "approved" ? ctx.userId : null }).returning();
    await record(tx, ctx, { type: `connect.order_${status}`, entityType: "connect_order", entityId: o.id, payload: { name: p.name, quantity: o.quantity, siteId: o.siteId, by: ctx.userName } });
    return o;
  });
}

/** Une demande se voit par la personne qui l'a faite et par celles qui achètent. */
const orderScope = (ctx: Ctx) => (can(ctx, "purchasing.approve") || can(ctx, "purchasing.order") ? undefined : eq(connectOrders.requestedBy, ctx.userId));

export async function listOrders(ctx: Ctx) {
  requirePerm(ctx, "purchasing.request");
  return read(ctx, (tx) =>
    tx.select({ o: connectOrders, siteName: sites.name, by: users.name }).from(connectOrders).leftJoin(sites, eq(sites.id, connectOrders.siteId)).leftJoin(users, eq(users.id, connectOrders.requestedBy)).where(orderScope(ctx)).orderBy(desc(connectOrders.createdAt)).limit(200),
  );
}
export async function getOrder(ctx: Ctx, id: string) {
  requirePerm(ctx, "purchasing.request");
  const [r] = await read(ctx, (tx) =>
    tx.select({ o: connectOrders, siteName: sites.name, by: users.name }).from(connectOrders).leftJoin(sites, eq(sites.id, connectOrders.siteId)).leftJoin(users, eq(users.id, connectOrders.requestedBy)).where(and(eq(connectOrders.id, id), orderScope(ctx))),
  );
  if (!r) throw notFound("Commande");
  return r;
}

const step = z.object({ id: zId, to: z.enum(["approved", "refused", "ordered", "received", "cancelled"]), paidHtCents: z.number().int().min(0).max(100_000_000).nullish() });
const FROM: Record<string, string[]> = { approved: ["requested"], refused: ["requested"], ordered: ["approved"], received: ["ordered"], cancelled: ["waiting", "requested", "approved", "ordered"] };

/**
 * Avance une commande. BTP IA n'achète rien seul : la personne commande chez le vendeur, puis le confirme ici.
 * Reçue : un appareil par exemplaire entre dans l'inventaire, prêt à relier.
 */
export async function moveOrder(ctx: Ctx, input: z.input<typeof step>) {
  const d = parse(step, input);
  requirePerm(ctx, d.to === "approved" || d.to === "refused" ? "purchasing.approve" : d.to === "cancelled" ? "purchasing.request" : "purchasing.order");
  return mutate(ctx, async (tx) => {
    const [o] = await tx.select().from(connectOrders).where(and(eq(connectOrders.id, d.id), orderScope(ctx))).for("update");
    if (!o) throw notFound("Commande");
    if (!FROM[d.to].includes(o.status)) throw new AppError("Cette commande a déjà avancé : rechargez la page", "conflict");
    if (d.to === "cancelled" && o.status === "ordered") requirePerm(ctx, "purchasing.order");
    const set: Partial<typeof connectOrders.$inferInsert> = { status: d.to, updatedAt: new Date() };
    if (d.to === "approved" || d.to === "refused") set.decidedBy = ctx.userId;
    if (d.to === "ordered") {
      Object.assign(set, { orderedAt: new Date(), paidHtCents: d.paidHtCents ?? null });
      if (d.paidHtCents && can(ctx, "expenses.write")) {
        const [e] = await tx.insert(expenses).values({ companyId: ctx.companyId, siteId: o.siteId, category: "equipment", label: `${o.productName}${o.quantity > 1 ? ` × ${o.quantity}` : ""}`, amountHtCents: d.paidHtCents, spentOn: today(), notes: "BTP IA Connect", createdBy: ctx.userId }).returning();
        await record(tx, ctx, { type: "expense.created", entityType: "expense", entityId: e.id, payload: { siteId: e.siteId, amountHtCents: e.amountHtCents, label: e.label } });
        set.expenseId = e.id;
      }
    }
    if (d.to === "received") {
      set.receivedAt = new Date();
      const p = PRODUCT_MAP.get(o.productKey);
      await tx.insert(connectDevices).values(
        Array.from({ length: o.quantity }, (_, i) => ({ companyId: ctx.companyId, name: `${o.productName}${o.quantity > 1 ? ` n° ${i + 1}` : ""}`, category: p?.category ?? "sensor", productKey: o.productKey, siteId: o.siteId, orderId: o.id, createdBy: ctx.userId })),
      );
    }
    const [u] = await tx.update(connectOrders).set(set).where(eq(connectOrders.id, o.id)).returning();
    await record(tx, ctx, { type: `connect.order_${d.to}`, entityType: "connect_order", entityId: o.id, payload: { name: o.productName, quantity: o.quantity, siteId: o.siteId, requestedBy: o.requestedBy } });
    return u;
  });
}

/* ---------- Appareils ---------- */

const list = {
  d: connectDevices,
  siteName: sites.name,
  worker: sql<string | null>`nullif(trim(concat(${workers.firstName}, ' ', ${workers.lastName})), '')`,
  equipment: stockItems.name,
};
const withNames = (tx: Tx) =>
  tx.select(list).from(connectDevices).leftJoin(sites, eq(sites.id, connectDevices.siteId)).leftJoin(workers, eq(workers.id, connectDevices.workerId)).leftJoin(stockItems, eq(stockItems.id, connectDevices.stockItemId));

type Named = Awaited<ReturnType<typeof withNames>>[number];
/** L'empreinte de la clé ne sort jamais du service. */
const view = ({ d: { tokenHash, ...d }, ...r }: Named) => {
  const linked = !!tokenHash || !!d.hubId;
  return { ...d, ...r, linked, hasKey: !!tokenHash, category: d.category as DeviceCategory, health: healthOf({ status: d.status, category: d.category, linked, lastSeenAt: d.lastSeenAt, raised: d.state.raised ?? [], options: d.options }) };
};
export type DeviceView = ReturnType<typeof view>;

export async function listConnected(ctx: Ctx, opts: { siteId?: string } = {}) {
  requirePerm(ctx, "devices.read");
  const rows = await read(ctx, async (tx) =>
    withNames(tx)
      .where(and(isNull(connectDevices.deletedAt), siteFilter(connectDevices.siteId, await accessibleSiteIds(tx, ctx, "devices.read")), opts.siteId ? eq(connectDevices.siteId, opts.siteId) : undefined))
      .orderBy(connectDevices.name)
      .limit(500),
  );
  return rows.map(view);
}

async function find(tx: Tx, ctx: Ctx, id: string, perm: "devices.read" | "devices.write") {
  const [r] = await withNames(tx).where(and(eq(connectDevices.id, id), isNull(connectDevices.deletedAt), siteFilter(connectDevices.siteId, await accessibleSiteIds(tx, ctx, perm))));
  if (!r) throw notFound("Appareil");
  return r;
}

export async function getConnected(ctx: Ctx, id: string) {
  requirePerm(ctx, "devices.read");
  return read(ctx, async (tx) => {
    const r = await find(tx, ctx, id, "devices.read");
    const readings = await tx.select().from(connectReadings).where(eq(connectReadings.deviceId, id)).orderBy(desc(connectReadings.at)).limit(200);
    const children = r.d.category === "hub" ? (await withNames(tx).where(and(eq(connectDevices.hubId, id), isNull(connectDevices.deletedAt))).orderBy(connectDevices.name).limit(300)).map(view) : [];
    return { device: view(r), readings, children };
  });
}

/** Relevés d'une période, du plus ancien au plus récent (assistant). */
export async function deviceReadings(ctx: Ctx, id: string, hours = 48) {
  requirePerm(ctx, "devices.read");
  return read(ctx, async (tx) => {
    const r = await find(tx, ctx, id, "devices.read");
    const rows = await tx
      .select({ at: connectReadings.at, kind: connectReadings.kind, label: connectReadings.label, values: connectReadings.values, documentId: connectReadings.documentId })
      .from(connectReadings)
      .where(and(eq(connectReadings.deviceId, id), gte(connectReadings.at, new Date(Date.now() - hours * 3_600_000))))
      .orderBy(desc(connectReadings.at))
      .limit(300);
    return { device: view(r), readings: rows.reverse() };
  });
}

const rule = z.object({ metric: z.enum(METRIC_KEYS as [string, ...string[]]), min: z.number().min(-1e6).max(1e6).nullish(), max: z.number().min(-1e6).max(1e6).nullish() });
const deviceInput = z.object({
  name: zText(80),
  category: z.enum(DEVICE_CATEGORY_KEYS as [DeviceCategory, ...DeviceCategory[]]),
  productKey: z.string().max(60).nullish(),
  serial: zOptText(80),
  siteId: zId.nullish(),
  workerId: zId.nullish(),
  stockItemId: zId.nullish(),
  rules: z.array(rule).max(20).default([]),
  options: z
    .object({
      informed: z.boolean().optional(),
      hours: z.object({ from: z.number().int().min(0).max(23), to: z.number().int().min(1).max(24) }).nullish(),
      autoMove: z.boolean().optional(),
      photoEveryMin: z.number().int().min(5).max(1440).optional(),
      silentAfterH: z.number().int().min(0).max(720).optional(),
    })
    .default({}),
});
export type DeviceInput = z.input<typeof deviceInput>;

/** Une caméra, une position ou un appareil porté concerne des personnes : elles doivent en être prévenues avant. */
export const concernsPeople = (d: { category: string; workerId?: string | null; stockItemId?: string | null }) => d.category === "camera" || d.category === "tracker" || !!d.workerId || !!d.stockItemId;

export async function saveConnected(ctx: Ctx, input: DeviceInput, id?: string) {
  requirePerm(ctx, "devices.write");
  const d = parse(deviceInput, input);
  for (const r of d.rules) if (r.min != null && r.max != null && r.min >= r.max) throw new AppError(`${METRICS[r.metric].label} : le minimum doit être sous le maximum`, "invalid");
  if (d.options.hours && d.options.hours.from >= d.options.hours.to) throw new AppError("L'heure de fin doit suivre l'heure de début", "invalid");
  if (concernsPeople(d) && !d.options.informed) throw new AppError("Confirmez que les personnes concernées ont été prévenues", "invalid");
  if (d.workerId && d.stockItemId) throw new AppError("Un appareil suit un matériel ou est confié à une personne, pas les deux", "invalid");
  return mutate(ctx, async (tx) => {
    if (d.siteId) await assertSiteAccess(tx, ctx, "devices.write", d.siteId);
    else if (grantOf(ctx, "devices.write")?.scope !== "all") throw forbidden("Précisez le chantier de l'appareil");
    if (d.workerId && !(await tx.select({ id: workers.id }).from(workers).where(and(eq(workers.id, d.workerId), isNull(workers.deletedAt)))).length) throw notFound("Intervenant");
    if (d.stockItemId) {
      const [item] = await tx.select({ kind: stockItems.kind }).from(stockItems).where(and(eq(stockItems.id, d.stockItemId), isNull(stockItems.deletedAt)));
      if (item?.kind !== "equipment") throw new AppError("Choisissez un équipement du stock", "invalid");
    }
    const values = { ...d, productKey: d.productKey && PRODUCT_MAP.has(d.productKey) ? d.productKey : null, siteId: d.siteId ?? null, workerId: d.workerId ?? null, stockItemId: d.stockItemId ?? null, options: d.options as DeviceOptions };
    let row;
    if (id) {
      const { d: old } = await find(tx, ctx, id, "devices.write");
      // Un appareil vu par une passerelle devient actif quand on l'a identifié.
      const status = old.status === "pending" ? "active" : old.status;
      const kept = (old.state.raised ?? []).filter((m) => d.rules.some((r) => r.metric === m));
      [row] = await tx.update(connectDevices).set({ ...values, status, state: { ...old.state, raised: kept, place: undefined, proposed: undefined }, updatedAt: new Date() }).where(eq(connectDevices.id, id)).returning({ id: connectDevices.id });
      const gone = (old.state.raised ?? []).filter((m) => !kept.includes(m));
      if (gone.length) await record(tx, ctx, { type: "device.back_to_normal", entityType: "connect_device", entityId: id, payload: { name: d.name, metrics: gone, siteId: d.siteId ?? null } });
    } else [row] = await tx.insert(connectDevices).values({ ...values, companyId: ctx.companyId, createdBy: ctx.userId }).returning({ id: connectDevices.id });
    await record(tx, ctx, { type: id ? "device.updated" : "device.added", entityType: "connect_device", entityId: row.id, payload: { name: d.name, category: d.category, siteId: d.siteId ?? null, workerId: d.workerId ?? null, stockItemId: d.stockItemId ?? null, options: d.options, rules: d.rules } });
    return row.id;
  });
}

/** Clé de liaison, montrée une seule fois. En créer une nouvelle coupe l'ancienne. */
export async function newDeviceKey(ctx: Ctx, id: string) {
  requirePerm(ctx, "devices.write");
  const token = `btpc_${randomToken()}`;
  await mutate(ctx, async (tx) => {
    const { d } = await find(tx, ctx, id, "devices.write");
    if (!LINKED_CATEGORIES.includes(d.category as DeviceCategory)) throw new AppError("Cet appareil s'utilise avec le téléphone : il n'a pas besoin de clé", "invalid");
    if (d.hubId) throw new AppError("Cet appareil passe par sa passerelle : la clé est celle de la passerelle", "invalid");
    await tx.update(connectDevices).set({ tokenHash: sha256(token), tokenAt: new Date(), externalId: null, updatedAt: new Date() }).where(eq(connectDevices.id, id));
    await record(tx, ctx, { type: "device.key_created", entityType: "connect_device", entityId: id, payload: { name: d.name, siteId: d.siteId } });
  });
  return token;
}

export async function setConnectedStatus(ctx: Ctx, id: string, to: "active" | "paused" | "removed") {
  requirePerm(ctx, "devices.write");
  await mutate(ctx, async (tx) => {
    const { d } = await find(tx, ctx, id, "devices.write");
    const quiet = { state: {}, updatedAt: new Date() };
    if (to === "removed") {
      await tx.update(connectDevices).set({ ...quiet, tokenHash: null, externalId: null, status: "paused", deletedAt: new Date() }).where(eq(connectDevices.id, id));
      // Une passerelle retirée ne relaie plus rien : ses appareils restent à l'inventaire, sans liaison.
      await tx.update(connectDevices).set({ hubId: null, externalId: null }).where(eq(connectDevices.hubId, id));
    } else {
      if (to === "active" && concernsPeople(d) && !d.options.informed) throw new AppError("Complétez d'abord la fiche de l'appareil", "invalid");
      await tx.update(connectDevices).set({ ...quiet, status: to }).where(eq(connectDevices.id, id));
    }
    await record(tx, ctx, { type: to === "active" ? "device.resumed" : `device.${to}`, entityType: "connect_device", entityId: id, payload: { name: d.name, siteId: d.siteId } });
  });
}

/** Confirme le déplacement proposé d'après la position. Les droits sont ceux d'un déplacement fait à la main. */
export async function confirmMove(ctx: Ctx, id: string) {
  const target = await read(ctx, async (tx) => {
    const { d } = await find(tx, ctx, id, "devices.read");
    if (!d.stockItemId || !d.state.proposed) throw new AppError("Ce déplacement n'est plus d'actualité", "conflict");
    return { stockItemId: d.stockItemId, siteId: d.state.proposed };
  });
  await moveStock(ctx, { ...target, reason: "transfer", quantity: 1, note: "Position confirmée par BTP IA Connect" });
}

/* ---------- Mesures prises au télémètre ---------- */

const measureInput = z.array(z.object({ id: z.uuid(), at: z.coerce.date(), siteId: zId, label: zOptText(120), meters: z.number().positive().max(100_000), by: z.enum(["laser", "hand"]) })).min(1).max(200);

/** Mesures du téléphone, parfois envoyées plus tard. `id` évite les doublons ; une mesure refusée est rendue avec sa raison. */
export async function saveMeasures(ctx: Ctx, input: unknown) {
  need(ctx);
  requirePerm(ctx, "documents.write");
  const rows = parse(measureInput, input);
  return mutate(ctx, async (tx) => {
    const ids = await accessibleSiteIds(tx, ctx, "documents.write");
    const known = new Set((await tx.select({ id: sites.id }).from(sites).where(and(eq(sites.companyId, ctx.companyId), isNull(sites.deletedAt), inArray(sites.id, rows.map((r) => r.siteId)), siteFilter(sites.id, ids)))).map((s) => s.id));
    const ok = rows.filter((r) => known.has(r.siteId));
    if (ok.length) {
      const saved = await tx
        .insert(connectReadings)
        .values(ok.map((r) => ({ companyId: ctx.companyId, siteId: r.siteId, kind: "measure", at: new Date(Math.min(r.at.getTime(), Date.now())), label: r.label, values: { distance: Math.round(r.meters * 10_000) / 10_000 }, key: `m:${ctx.userId}:${r.id}`, createdBy: ctx.userId })))
        .onConflictDoNothing()
        .returning({ siteId: connectReadings.siteId });
      for (const siteId of new Set(saved.map((s) => s.siteId!))) await record(tx, ctx, { type: "site.measures_added", entityType: "site", entityId: siteId, payload: { siteId, count: saved.filter((s) => s.siteId === siteId).length } });
    }
    return { saved: ok.map((r) => r.id), refused: rows.filter((r) => !known.has(r.siteId)).map((r) => r.id) };
  });
}

export async function siteMeasures(ctx: Ctx, siteId: string, max = 50) {
  requirePerm(ctx, "documents.read");
  return read(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "documents.read", siteId);
    return tx
      .select({ id: connectReadings.id, at: connectReadings.at, label: connectReadings.label, values: connectReadings.values, by: sql<string | null>`coalesce(${users.name}, ${connectDevices.name})` })
      .from(connectReadings)
      .leftJoin(users, eq(users.id, connectReadings.createdBy))
      .leftJoin(connectDevices, eq(connectDevices.id, connectReadings.deviceId))
      .where(and(eq(connectReadings.siteId, siteId), eq(connectReadings.kind, "measure")))
      .orderBy(desc(connectReadings.at))
      .limit(max);
  });
}

export async function deleteMeasure(ctx: Ctx, id: string) {
  requirePerm(ctx, "documents.write");
  await mutate(ctx, async (tx) => {
    const [m] = await tx.select().from(connectReadings).where(and(eq(connectReadings.id, id), eq(connectReadings.kind, "measure")));
    if (!m) throw notFound("Mesure");
    // Chacun retire les siennes ; les autres demandent le droit de supprimer.
    if (m.createdBy !== ctx.userId) requirePerm(ctx, "documents.delete");
    if (m.siteId) await assertSiteAccess(tx, ctx, "documents.write", m.siteId);
    await tx.delete(connectReadings).where(eq(connectReadings.id, id));
    await record(tx, ctx, { type: "site.measure_removed", entityType: "site", entityId: m.siteId ?? undefined, payload: { siteId: m.siteId, label: m.label, meters: m.values.distance } });
  });
}

/* ---------- Centre de contrôle ---------- */

const DEVICE_ALERTS = ["device_threshold", "device_alarm", "device_moved", "device_silent", "device_battery"];

export async function controlCenter(ctx: Ctx) {
  requirePerm(ctx, "devices.read");
  const devices = await listConnected(ctx);
  const ids = devices.map((d) => d.id);
  const since = new Date(Date.now() - 24 * 3_600_000);
  return read(ctx, async (tx) => {
    const open = ids.length ? await tx.select().from(alerts).where(and(eq(alerts.status, "open"), inArray(alerts.type, DEVICE_ALERTS), inArray(alerts.entityId, ids))).orderBy(alerts.severity, desc(alerts.lastSeenAt)).limit(50) : [];
    const [day] = ids.length ? await tx.select({ n: count(), photos: sql<number>`count(*) filter (where ${connectReadings.kind} = 'image')::int` }).from(connectReadings).where(and(inArray(connectReadings.deviceId, ids), gte(connectReadings.at, since))) : [{ n: 0, photos: 0 }];
    const last = ids.length
      ? await tx.select({ r: connectReadings, device: connectDevices.name }).from(connectReadings).innerJoin(connectDevices, eq(connectDevices.id, connectReadings.deviceId)).where(and(inArray(connectReadings.deviceId, ids), gte(connectReadings.at, since))).orderBy(desc(connectReadings.at)).limit(12)
      : [];
    return { devices, alerts: open, day, last };
  });
}
