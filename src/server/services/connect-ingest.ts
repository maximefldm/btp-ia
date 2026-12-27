import "server-only";
import { and, count, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { withSystem, type Tx } from "../db";
import { connectDevices, connectReadings, memberships, sites, stockItems } from "../db/schema";
import { loadCtx, type Ctx } from "../permissions";
import { record } from "../events/record";
import { AppError } from "../lib/errors";
import { sha256 } from "../lib/crypto";
import { checkRules, inHours, metricLabel, metricText, placeOf, type DeviceMessage } from "@/lib/connect";
import { storeDocument } from "./documents";
import { moveStock } from "./stock";
import { mutate } from "./_base";

/**
 * Réception des appareils connectés. Règles tenues ici, quel que soit le format d'origine :
 * - un message n'écrit que dans l'entreprise de la clé, et seulement pour un appareil identifié et actif ;
 * - la position d'une personne n'est jamais gardée, sauf quand elle déclenche une alerte ;
 * - un matériel ne change de chantier qu'après deux positions précises et récentes, et par défaut une personne confirme ;
 * - BTP IA reçoit et prévient. Aucune commande n'est envoyée à un appareil.
 */
const MAX_CHILDREN = 200;
/** Un relevé gardé au plus toutes les 5 minutes, sauf s'il apporte une alerte, une mesure ou un retour à la normale. */
const ROW_MS = 5 * 60_000;
const FRESH_MS = 60 * 60_000;
const ALARM_MS = 2 * 60_000;
const DEFAULT_PHOTO_MIN = 60;

type Device = typeof connectDevices.$inferSelect;
export interface Received { accepted: number; ignored: number; pending: number }

/** Appareil relié à une clé et contexte d'écriture. null : clé inconnue, entreprise suspendue ou module coupé. */
export async function connectedBy(token: string): Promise<{ ctx: Ctx; device: Device } | null> {
  const found = await withSystem(async (tx) => {
    const [d] = await tx.select().from(connectDevices).where(and(eq(connectDevices.tokenHash, sha256(token)), isNull(connectDevices.deletedAt)));
    if (!d) return null;
    const [o] = await tx.select({ userId: memberships.userId }).from(memberships).where(and(eq(memberships.companyId, d.companyId), eq(memberships.role, "owner"), eq(memberships.status, "active"))).limit(1);
    return o ? { device: d, ownerId: o.userId } : null;
  });
  if (!found) return null;
  const ctx = await loadCtx(found.ownerId, found.device.companyId).catch(() => null);
  if (!ctx || ctx.disabledModules.has("connect")) return null;
  return { ctx: { ...ctx, actor: "system", agent: "connect" }, device: found.device };
}

export async function receive(ctx: Ctx, source: Device, messages: DeviceMessage[]): Promise<Received> {
  const out: Received = { accepted: 0, ignored: 0, pending: 0 };
  if (source.status !== "active") return { ...out, ignored: messages.length };
  const moves: { stockItemId: string; siteId: string }[] = [];
  // Du plus ancien au plus récent : un lot envoyé après une coupure se relit dans l'ordre.
  for (const m of [...messages].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    const move = await mutate(ctx, async (tx) => {
      const d = await targetOf(tx, ctx, source, m);
      if (!d) return void out.ignored++;
      if (d.status !== "active") return void (d.status === "pending" ? out.pending++ : out.ignored++);
      const r = await apply(tx, ctx, d, m, source);
      if (r.duplicate) out.ignored++;
      else out.accepted++;
      return r.move;
    });
    if (move) moves.push(move);
  }
  for (const x of moves) await moveStock(ctx, { ...x, reason: "transfer", quantity: 1, note: "Position reçue par BTP IA Connect" }).catch((e) => console.error("[connect] déplacement", e));
  return out;
}

/** L'appareil qui parle : celui de la clé, ou celui que sa passerelle relaie. Un inconnu est noté « à identifier », sans garder ses données. */
async function targetOf(tx: Tx, ctx: Ctx, source: Device, m: DeviceMessage): Promise<Device | null> {
  const now = new Date();
  if (source.category !== "hub") {
    const [d] = await tx.select().from(connectDevices).where(eq(connectDevices.id, source.id)).for("update");
    if (!d || d.deletedAt || d.status !== "active") return null;
    if (m.externalId && !d.externalId) await tx.update(connectDevices).set({ externalId: m.externalId }).where(eq(connectDevices.id, d.id));
    // La clé d'un appareil ne sert qu'à lui : les mesures de deux capteurs ne se mélangent pas.
    return m.externalId && d.externalId && d.externalId !== m.externalId ? null : d;
  }
  await tx.update(connectDevices).set({ lastSeenAt: now }).where(eq(connectDevices.id, source.id));
  if (!m.externalId || m.externalId === source.externalId) {
    const [d] = await tx.select().from(connectDevices).where(eq(connectDevices.id, source.id)).for("update");
    return d ? { ...d, lastSeenAt: source.lastSeenAt } : null;
  }
  const mine = and(eq(connectDevices.hubId, source.id), eq(connectDevices.externalId, m.externalId));
  const [known] = await tx.select().from(connectDevices).where(mine).for("update");
  if (known) {
    if (known.status === "pending") await tx.update(connectDevices).set({ lastSeenAt: now }).where(eq(connectDevices.id, known.id));
    return known;
  }
  const [n] = await tx.select({ n: count() }).from(connectDevices).where(eq(connectDevices.hubId, source.id));
  if (n.n >= MAX_CHILDREN) return null;
  const category = m.alarm ? "safety" : m.position || m.seen ? "tracker" : m.measure ? "measure" : "sensor";
  const [fresh] = await tx
    .insert(connectDevices)
    .values({ companyId: ctx.companyId, hubId: source.id, externalId: m.externalId, name: (m.name ?? m.externalId).slice(0, 80), category, status: "pending", siteId: source.siteId, lastSeenAt: now, createdBy: source.createdBy })
    .onConflictDoNothing()
    .returning();
  if (!fresh) return (await tx.select().from(connectDevices).where(mine))[0] ?? null;
  await record(tx, ctx, { type: "device.discovered", entityType: "connect_device", entityId: fresh.id, payload: { name: fresh.name, hub: source.name, siteId: source.siteId } });
  return fresh;
}

async function apply(tx: Tx, ctx: Ctx, d: Device, m: DeviceMessage, source: Device): Promise<{ duplicate?: boolean; move?: { stockItemId: string; siteId: string } }> {
  // Relevé plus ancien que le dernier connu (renvoi après coupure) : gardé dans l'historique, sans changer l'état du moment.
  const late = !!d.lastSeenAt && m.at.getTime() <= d.lastSeenAt.getTime();
  const state = { ...d.state };
  const person = !!d.workerId;
  const position = m.position && (m.alarm || (!person && d.options.informed && inHours(m.at, d.options.hours))) ? m.position : undefined;
  const checked = late ? { raised: state.raised ?? [], fresh: [], back: [] } : checkRules(d.rules, m.values, state.raised ?? []);

  const kind = m.alarm ? "alarm" : m.measure ? "measure" : Object.keys(m.values).length ? "data" : position ? "position" : null;
  const due = !state.lastRowAt || m.at.getTime() - new Date(state.lastRowAt).getTime() >= ROW_MS;
  if (kind && (late || due || kind === "alarm" || kind === "measure" || checked.fresh.length || checked.back.length)) {
    const key = `${d.id}:${sha256(m.id ?? JSON.stringify([m.at, m.values, m.position, m.alarm, m.measure])).slice(0, 32)}`;
    const [row] = await tx
      .insert(connectReadings)
      .values({ companyId: ctx.companyId, deviceId: d.id, siteId: d.siteId, kind, at: m.at, label: m.alarm ?? m.measure?.label ?? null, values: m.measure ? { ...m.values, distance: m.measure.meters } : m.values, latitude: position?.lat, longitude: position?.lon, key })
      .onConflictDoNothing()
      .returning({ id: connectReadings.id });
    if (!row) return { duplicate: true };
    if (!late) state.lastRowAt = m.at.toISOString();
  }

  const base = { name: d.name, siteId: d.siteId, category: d.category };
  if (m.alarm) {
    // Un appareil répète souvent son signal : une seule alerte par épisode.
    const again = state.lastAlarm?.label === m.alarm && Math.abs(m.at.getTime() - new Date(state.lastAlarm.at).getTime()) < ALARM_MS;
    if (!again) await record(tx, ctx, { type: "device.alarm", entityType: "connect_device", entityId: d.id, payload: { ...base, label: m.alarm, at: m.at.toISOString() } });
    state.lastAlarm = { label: m.alarm, at: m.at.toISOString() };
  }
  for (const f of checked.fresh) {
    await record(tx, ctx, { type: "device.threshold", entityType: "connect_device", entityId: d.id, payload: { ...base, metric: f.metric, label: metricLabel(f.metric), value: f.value, text: metricText(f.metric, f.value), limit: metricText(f.metric, f.limit), over: f.over, at: m.at.toISOString() } });
  }
  if (checked.back.length) await record(tx, ctx, { type: "device.back_to_normal", entityType: "connect_device", entityId: d.id, payload: { ...base, metrics: checked.back } });
  state.raised = checked.raised;

  let move: { stockItemId: string; siteId: string } | undefined;
  if (d.stockItemId && !late && Date.now() - m.at.getTime() < FRESH_MS) {
    const place = m.seen && source.id !== d.id ? source.siteId : position ? await siteAt(tx, ctx, position) : null;
    if (place) {
      state.place = { siteId: place, n: state.place?.siteId === place ? Math.min(state.place.n + 1, 99) : 1 };
      const [item] = await tx.select({ siteId: stockItems.currentSiteId }).from(stockItems).where(eq(stockItems.id, d.stockItemId));
      if (item && place === item.siteId) state.proposed = undefined;
      else if (item && state.place.n >= 2 && state.proposed !== place) {
        if (d.options.autoMove) move = { stockItemId: d.stockItemId, siteId: place };
        else {
          state.proposed = place;
          await record(tx, ctx, { type: "device.located", entityType: "connect_device", entityId: d.id, payload: { ...base, stockItemId: d.stockItemId, siteId: place, from: item.siteId } });
        }
      }
    }
  }

  await tx
    .update(connectDevices)
    .set({
      state,
      ...(late ? {} : { lastSeenAt: m.at, lastValues: { ...d.lastValues, ...m.values }, ...(m.battery !== undefined ? { battery: m.battery } : {}), ...(position ? { latitude: position.lat, longitude: position.lon, positionAt: m.at } : {}) }),
    })
    .where(eq(connectDevices.id, d.id));
  return { move };
}

async function siteAt(tx: Tx, ctx: Ctx, p: { lat: number; lon: number; accuracy?: number }) {
  const open = await tx.select({ id: sites.id, lat: sites.latitude, lon: sites.longitude }).from(sites).where(and(eq(sites.companyId, ctx.companyId), isNull(sites.deletedAt), isNotNull(sites.latitude), isNotNull(sites.longitude), inArray(sites.status, ["planned", "in_progress", "delayed", "paused"])));
  return placeOf(p, open as { id: string; lat: number; lon: number }[]);
}

/** Photo d'une caméra, rangée dans le chantier comme une photo prise au téléphone. Une seule gardée par intervalle. */
export async function receiveImage(ctx: Ctx, source: Device, bytes: Uint8Array) {
  if (source.category !== "camera") throw new AppError("Cette clé n'est pas celle d'une caméra", "invalid");
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8, png = bytes[0] === 0x89 && bytes[1] === 0x50;
  if (!jpeg && !png) throw new AppError("Image JPEG ou PNG attendue", "invalid");
  return mutate(ctx, async (tx) => {
    const [d] = await tx.select().from(connectDevices).where(eq(connectDevices.id, source.id)).for("update");
    const now = new Date();
    if (!d || d.deletedAt || d.status !== "active" || !d.options.informed || !inHours(now, d.options.hours)) return { accepted: 0, ignored: 1 };
    if (!d.siteId) throw new AppError("Rattachez d'abord la caméra à un chantier", "conflict");
    const wait = (d.options.photoEveryMin ?? DEFAULT_PHOTO_MIN) * 60_000;
    if (d.state.lastPhotoAt && now.getTime() - new Date(d.state.lastPhotoAt).getTime() < wait) {
      await tx.update(connectDevices).set({ lastSeenAt: now }).where(eq(connectDevices.id, d.id));
      return { accepted: 0, ignored: 1 };
    }
    const stamp = now.toLocaleString("sv-SE", { timeZone: "Europe/Paris" }).replace(" ", " à ").replace(/:/g, "h").slice(0, 18);
    const doc = await storeDocument(tx, ctx, { siteId: d.siteId, folderId: null, clientId: null, kind: "photo", visibility: "internal", description: `Caméra : ${d.name}` }, { name: `${d.name} ${stamp}.${jpeg ? "jpg" : "png"}`, bytes });
    await tx.insert(connectReadings).values({ companyId: ctx.companyId, deviceId: d.id, siteId: d.siteId, kind: "image", at: now, documentId: doc.id });
    await tx.update(connectDevices).set({ lastSeenAt: now, state: { ...d.state, lastPhotoAt: now.toISOString() } }).where(eq(connectDevices.id, d.id));
    return { accepted: 1, ignored: 0 };
  });
}
