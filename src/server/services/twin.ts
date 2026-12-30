import "server-only";
import { z } from "zod";
import { and, asc, desc, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";
import { connectDevices, connectReadings, documents, drawingVersions, installedEquipment, siteDefects, siteDrawings, siteEvents, siteZones, sites, suppliers, tasks, users, zoneMaterials, zoneProgress } from "../db/schema";
import { accessibleSiteIds, assertSiteAccess, can, requirePerm, type Ctx } from "../permissions";
import type { Tx } from "../db";
import { record } from "../events/record";
import { AppError, notFound } from "../lib/errors";
import { withItems } from "@/lib/furniture";
import { planChanges } from "@/lib/drawing-diff";
import { allRooms, storeys } from "@/lib/levels";
import { HEALTH, metricLabel, metricText } from "@/lib/connect";
import { dateFr, qtyFr } from "@/lib/format";
import { levelRank, zoneIn, type TwinZone } from "@/lib/twin";
import { mutate, parse, read, today, zDate, zId, zOptText, zText } from "./_base";
import { listConnected } from "./connect";
import { IFC_MIME, readDocumentFile, visibleDocumentScope } from "./documents";

/**
 * Jumeau numérique : rassemble par zone ce que les autres modules enregistrent. Il ne recopie rien :
 * une tâche terminée ou une réserve levée se voit ici parce que la zone la lit, pas parce qu'elle est synchronisée.
 */
function guard(ctx: Ctx, perm: "sites.read" | "sites.write" | "tasks.write" | "documents.write" = "sites.read") {
  if (ctx.role === "client" || ctx.role === "subcontractor") throw notFound("Chantier");
  requirePerm(ctx, perm);
  requirePerm(ctx, "documents.read");
}
export const canTwin = (ctx: Ctx) => ctx.role !== "client" && ctx.role !== "subcontractor" && can(ctx, "sites.read") && can(ctx, "documents.read");

const iso = (d: Date) => d.toISOString();
/** Une date seule vaut pour la journée entière, à midi. */
const dayAt = (d: string | null, fallback: Date) => (d ? `${d}T12:00:00.000Z` : iso(fallback));

export async function findZone(tx: Tx, zoneId: string, siteId?: string) {
  const [z] = await tx.select().from(siteZones).where(and(eq(siteZones.id, zoneId), siteId ? eq(siteZones.siteId, siteId) : undefined, isNull(siteZones.deletedAt)));
  if (!z) throw notFound("Zone");
  return z;
}

export async function twinView(ctx: Ctx, siteId: string) {
  guard(ctx);
  const devices = can(ctx, "devices.read") ? await listConnected(ctx, { siteId }) : [];
  return read(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "sites.read", siteId);
    await assertSiteAccess(tx, ctx, "documents.read", siteId);
    const [site] = await tx.select({ id: sites.id, name: sites.name, progress: sites.progress, status: sites.status, startDate: sites.startDate, buildingId: sites.buildingId, createdAt: sites.createdAt }).from(sites).where(and(eq(sites.id, siteId), isNull(sites.deletedAt)));
    if (!site) throw notFound("Chantier");
    const seesTasks = can(ctx, "tasks.read") && (await assertSiteAccess(tx, ctx, "tasks.read", siteId).then(() => true, () => false));
    const zones = await tx.select().from(siteZones).where(and(eq(siteZones.siteId, siteId), isNull(siteZones.deletedAt))).orderBy(asc(siteZones.name));
    const levels = (await tx.select({ id: siteDrawings.id, name: siteDrawings.name, data: siteDrawings.data, version: siteDrawings.version, updatedAt: siteDrawings.updatedAt }).from(siteDrawings).where(and(eq(siteDrawings.siteId, siteId), isNull(siteDrawings.deletedAt))).orderBy(asc(siteDrawings.createdAt)).limit(20))
      .map((l) => ({ ...l, data: withItems(l.data), level: l.data.origin?.level ?? l.name }))
      .filter((l) => allRooms(l.data).length)
      .sort((a, b) => levelRank(a.level) - levelRank(b.level));
    const work = seesTasks ? await tx.select().from(tasks).where(and(eq(tasks.siteId, siteId), isNull(tasks.deletedAt))).orderBy(asc(tasks.dueDate)).limit(1000) : [];
    const photos = await tx.select({ id: documents.id, name: documents.name, zoneId: documents.zoneId, takenAt: documents.takenAt, createdAt: documents.createdAt, description: documents.description }).from(documents).where(and(eq(documents.siteId, siteId), eq(documents.kind, "photo"), isNull(documents.annotatedFromId), await visibleDocumentScope(tx, ctx))).orderBy(desc(documents.createdAt)).limit(1000);
    const defects = await tx.select().from(siteDefects).where(and(eq(siteDefects.siteId, siteId), sql`${siteDefects.status} <> 'dismissed'`)).orderBy(asc(siteDefects.severity)).limit(1000);
    const equipment = await tx.select().from(installedEquipment).where(eq(installedEquipment.siteId, siteId)).orderBy(asc(installedEquipment.name));
    const materials = await tx.select({ m: zoneMaterials, supplier: suppliers.name }).from(zoneMaterials).leftJoin(suppliers, eq(suppliers.id, zoneMaterials.supplierId)).where(eq(zoneMaterials.siteId, siteId)).orderBy(asc(zoneMaterials.label)).limit(1000);
    const measures = await tx.select({ r: connectReadings, by: users.name }).from(connectReadings).leftJoin(users, eq(users.id, connectReadings.createdBy)).where(and(eq(connectReadings.siteId, siteId), eq(connectReadings.kind, "measure"))).orderBy(desc(connectReadings.at)).limit(300);
    const events = await tx.select().from(siteEvents).where(eq(siteEvents.siteId, siteId)).orderBy(desc(siteEvents.createdAt)).limit(300);
    const said = await tx.select({ p: zoneProgress, by: users.name }).from(zoneProgress).leftJoin(users, eq(users.id, zoneProgress.createdBy)).where(eq(zoneProgress.siteId, siteId)).orderBy(asc(zoneProgress.createdAt)).limit(2000);
    const models = await tx.select({ id: documents.id, name: documents.name }).from(documents).where(and(eq(documents.siteId, siteId), eq(documents.mimeType, IFC_MIME), isNull(documents.replacedAt), await visibleDocumentScope(tx, ctx))).limit(20);
    const versions = levels.length ? await tx.select({ id: drawingVersions.id, drawingId: drawingVersions.drawingId, version: drawingVersions.version, data: drawingVersions.data, createdAt: drawingVersions.createdAt, by: users.name }).from(drawingVersions).leftJoin(users, eq(users.id, drawingVersions.savedBy)).where(inArray(drawingVersions.drawingId, levels.map((l) => l.id))).orderBy(desc(drawingVersions.version)).limit(60) : [];

    const device = (d: (typeof devices)[number]) => ({ id: d.id, name: d.name, category: d.category, health: d.health, label: HEALTH[d.health].label, tone: HEALTH[d.health].tone, values: Object.entries(d.lastValues).slice(0, 4).map(([k, v]) => `${metricLabel(k)} : ${metricText(k, v)}`), seenAt: d.lastSeenAt ? iso(d.lastSeenAt) : null });
    const twin: TwinZone[] = zones.map((zone) => {
      const here = <T extends { zoneId: string | null }>(l: T[]) => l.filter((x) => x.zoneId === zone.id);
      return {
        id: zone.id, name: zone.name, expected: zone.expected, drawingId: zone.drawingId, roomId: zone.roomId, at: iso(zone.createdAt),
        tasks: here(work).map((t) => ({ id: t.id, title: t.title, status: t.status, hours: t.estimatedHours, startDate: t.startDate, dueDate: t.dueDate, at: iso(t.startDate && `${t.startDate}T00:00:00Z` < iso(t.createdAt) ? new Date(`${t.startDate}T00:00:00Z`) : t.createdAt), doneAt: t.completedAt ? iso(t.completedAt) : ["done", "validated"].includes(t.status) ? iso(t.updatedAt) : null })),
        photos: here(photos).map((p) => ({ id: p.id, name: p.name, at: iso(p.takenAt ?? p.createdAt), description: p.description })),
        defects: here(defects).map((d) => ({ id: d.id, title: d.title, status: d.status, severity: d.severity, at: iso(d.createdAt), fixedAt: d.fixedAt ? iso(d.fixedAt) : null, verifiedAt: d.verifiedAt ? iso(d.verifiedAt) : null, photoId: d.documentId })),
        equipment: here(equipment).map((e) => ({ id: e.id, name: e.name, detail: [e.brand, e.model, e.serial && `n° ${e.serial}`, e.installedOn && `posé le ${dateFr(e.installedOn)}`].filter(Boolean).join(", "), at: dayAt(e.installedOn, e.createdAt) })),
        materials: materials.filter((x) => x.m.zoneId === zone.id).map(({ m, supplier }) => ({ id: m.id, label: m.label, detail: [m.brand, m.reference && `réf. ${m.reference}`, m.quantity != null && `${qtyFr(m.quantity)} ${m.unit ?? ""}`.trim(), supplier].filter(Boolean).join(", "), at: dayAt(m.placedOn, m.createdAt), documentId: m.documentId })),
        devices: here(devices).map(device),
        measures: measures.filter((x) => x.r.zoneId === zone.id).map(({ r, by }) => ({ id: r.id, label: r.label, meters: r.values.distance, at: iso(r.at), by })),
        events: here(events).map((e) => ({ id: e.id, kind: e.kind, title: e.title, status: e.status, at: iso(e.createdAt), resolvedAt: e.resolvedAt ? iso(e.resolvedAt) : null })),
        progress: said.filter((x) => x.p.zoneId === zone.id).map(({ p, by }) => ({ value: p.progress, at: iso(p.createdAt), by, note: p.note })),
      };
    });

    // Ce qui n'est dans aucune zone, avec une proposition quand le nom de la zone est écrit dedans. Une personne valide.
    const known = new Set(zones.map((zone) => zone.id));
    const out = (x: { zoneId: string | null }) => !x.zoneId || !known.has(x.zoneId);
    const loose = [
      ...work.filter((t) => out(t) && t.status !== "cancelled").map((t) => ({ kind: "task" as const, id: t.id, label: t.title, text: `${t.title} ${t.description ?? ""}` })),
      ...defects.filter(out).map((d) => ({ kind: "defect" as const, id: d.id, label: d.title, text: `${d.location ?? ""} ${d.title}` })),
      ...equipment.filter(out).map((e) => ({ kind: "equipment" as const, id: e.id, label: e.name, text: `${e.place ?? ""} ${e.name}` })),
      ...devices.filter(out).map((d) => ({ kind: "device" as const, id: d.id, label: d.name, text: d.name })),
      ...measures.filter((x) => out(x.r)).map(({ r }) => ({ kind: "measure" as const, id: r.id, label: `${r.label ?? "Cote"} : ${r.values.distance?.toLocaleString("fr-FR")} m`, text: r.label ?? "" })),
      ...events.filter((e) => out(e) && e.kind !== "report").map((e) => ({ kind: "event" as const, id: e.id, label: e.title, text: `${e.title} ${e.body ?? ""}` })),
      ...photos.filter(out).map((p) => ({ kind: "photo" as const, id: p.id, label: p.description || p.name, text: `${p.description ?? ""} ${p.name}` })),
    ].map(({ text, ...x }) => ({ ...x, zoneId: zoneIn(text, zones)?.id ?? null }));

    const changes = levels.flatMap((l) => {
      const own = versions.filter((v) => v.drawingId === l.id);
      // Chaque version gardée est l'état d'avant : on la compare à celle qui l'a remplacée.
      return own.map((v, i) => ({ id: v.id, drawing: l.name, at: iso(v.createdAt), by: v.by, changes: planChanges(v.data, i === 0 ? l.data : own[i - 1].data) })).filter((c) => c.changes.length);
    }).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 20);
    const linked = new Set(zones.map((zone) => `${zone.drawingId}:${zone.roomId}`));
    return {
      site: { id: site.id, name: site.name, progress: site.progress, status: site.status, buildingId: site.buildingId },
      from: iso(site.startDate && `${site.startDate}T00:00:00Z` < iso(site.createdAt) ? new Date(`${site.startDate}T00:00:00Z`) : site.createdAt),
      now: iso(new Date()),
      zones: twin, loose, changes, models,
      levels: levels.flatMap((l) => { const floors = storeys(l.data).filter((f) => f.data.rooms.length); return floors.map((f) => ({ id: l.id, key: `${l.id}:${f.index}`, plan: l.name, name: floors.length > 1 ? `${l.name} · ${f.name}` : l.name, data: f.data, free: f.data.rooms.filter((r) => !linked.has(`${l.id}:${r.id}`)).length })); }),
    };
  });
}
export type TwinView = Awaited<ReturnType<typeof twinView>>;

/** Une zone par pièce du plan. Une zone du même nom pas encore reliée est reprise au lieu d'en créer une deuxième. */
export async function zonesFromDrawing(ctx: Ctx, input: { drawingId: string }) {
  guard(ctx, "documents.write");
  const id = parse(zId, input.drawingId);
  return mutate(ctx, async (tx) => {
    const [d] = await tx.select().from(siteDrawings).where(and(eq(siteDrawings.id, id), isNull(siteDrawings.deletedAt))).for("update");
    if (!d) throw notFound("Plan");
    if (!d.siteId) throw new AppError("Rattachez d'abord ce plan à un chantier", "invalid");
    await assertSiteAccess(tx, ctx, "documents.write", d.siteId);
    const zones = await tx.select().from(siteZones).where(and(eq(siteZones.siteId, d.siteId), isNull(siteZones.deletedAt)));
    let made = 0;
    const rooms = storeys(d.data).flatMap((l) => l.data.rooms.map((r) => ({ id: r.id, name: r.name, level: l.name })));
    for (const room of rooms) {
      // « Dégagement » ou « WC » à deux étages : le niveau départage les zones.
      const twice = rooms.some((r) => r !== room && r.name.trim().toLowerCase() === room.name.trim().toLowerCase());
      if (zones.some((x) => x.drawingId === d.id && x.roomId === room.id)) continue;
      const name = (twice ? `${room.name} (${room.level})` : room.name).slice(0, 120), same = zones.find((x) => !x.roomId && x.name.trim().toLowerCase() === name.trim().toLowerCase());
      if (same) {
        await tx.update(siteZones).set({ drawingId: d.id, roomId: room.id }).where(eq(siteZones.id, same.id));
        same.roomId = room.id;
      } else await tx.insert(siteZones).values({ companyId: ctx.companyId, siteId: d.siteId, name, drawingId: d.id, roomId: room.id, createdBy: ctx.userId });
      made++;
    }
    if (made) await record(tx, ctx, { type: "twin.zones_linked", entityType: "site", entityId: d.siteId, payload: { drawingId: d.id, name: d.name, count: made } });
    return made;
  });
}

/** Texte STEP : \X2\00E9\X0\ pour les accents, '' pour une apostrophe. */
const stepText = (s: string) => s.replace(/\\X2\\([0-9A-F]+)\\X0\\/gi, (_, h: string) => (h.match(/.{4}/g) ?? []).map((c) => String.fromCharCode(parseInt(c, 16))).join("")).replace(/\\X\\([0-9A-F]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16))).replace(/\\S\\(.)/g, (_, c: string) => String.fromCharCode(c.charCodeAt(0) + 128)).replace(/''/g, "'").trim();
/** Pièces (IfcSpace) d'une maquette : numéro et nom long. */
export function ifcSpaces(text: string): string[] {
  const out = new Set<string>();
  for (const line of text.matchAll(/IFCSPACE\s*\(((?:'(?:[^']|'')*'|[^'()]|\((?:[^()]*)\))*)\)\s*;/gi)) {
    const args = [...line[1].matchAll(/'((?:[^']|'')*)'|\([^()]*\)|[^,]+/g)].map((a) => (a[1] !== undefined ? stepText(a[1]) : null));
    // GlobalId, OwnerHistory, Name, Description, ObjectType, ObjectPlacement, Representation, LongName
    const name = [args[7], args[2]].filter(Boolean).join(" ").trim();
    if (name) out.add(name.slice(0, 120));
  }
  return [...out].slice(0, 200);
}
export async function zonesFromIfc(ctx: Ctx, input: { documentId: string }) {
  guard(ctx, "documents.write");
  const { doc, bytes } = await readDocumentFile(ctx, parse(zId, input.documentId));
  if (doc.mimeType !== IFC_MIME || !doc.siteId) throw new AppError("Choisissez une maquette IFC de ce chantier", "invalid");
  const names = ifcSpaces(Buffer.from(bytes).toString("latin1"));
  if (!names.length) throw new AppError("Cette maquette ne contient pas de pièces (IfcSpace). Demandez un export avec les espaces, ou créez les zones à la main", "invalid");
  return mutate(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "documents.write", doc.siteId!);
    const known = new Set((await tx.select({ n: sql<string>`lower(${siteZones.name})` }).from(siteZones).where(and(eq(siteZones.siteId, doc.siteId!), isNull(siteZones.deletedAt)))).map((r) => r.n));
    const fresh = names.filter((n) => !known.has(n.toLowerCase()));
    if (fresh.length) {
      await tx.insert(siteZones).values(fresh.map((name) => ({ companyId: ctx.companyId, siteId: doc.siteId!, name, createdBy: ctx.userId })));
      await record(tx, ctx, { type: "twin.zones_linked", entityType: "site", entityId: doc.siteId!, payload: { documentId: doc.id, name: doc.name, count: fresh.length } });
    }
    return fresh.length;
  });
}

/** Relie une zone à une pièce du plan, ou la détache (roomId vide). */
export async function linkRoom(ctx: Ctx, input: { zoneId: string; drawingId?: string | null; roomId?: string | null }) {
  guard(ctx, "documents.write");
  const d = parse(z.object({ zoneId: zId, drawingId: zId.nullish(), roomId: z.string().max(60).nullish() }), input);
  return mutate(ctx, async (tx) => {
    const zone = await findZone(tx, d.zoneId);
    await assertSiteAccess(tx, ctx, "documents.write", zone.siteId);
    const to = d.drawingId && d.roomId ? { drawingId: d.drawingId, roomId: d.roomId } : { drawingId: null, roomId: null };
    if (to.drawingId) {
      const [plan] = await tx.select({ siteId: siteDrawings.siteId, data: siteDrawings.data }).from(siteDrawings).where(and(eq(siteDrawings.id, to.drawingId), isNull(siteDrawings.deletedAt)));
      if (plan?.siteId !== zone.siteId || !allRooms(plan.data).some((r) => r.id === to.roomId)) throw notFound("Pièce");
      const [taken] = await tx.select({ name: siteZones.name }).from(siteZones).where(and(eq(siteZones.drawingId, to.drawingId), eq(siteZones.roomId, to.roomId!), notInArray(siteZones.id, [zone.id]), isNull(siteZones.deletedAt)));
      if (taken) throw new AppError(`Cette pièce est déjà la zone « ${taken.name} »`, "conflict");
    }
    await tx.update(siteZones).set(to).where(eq(siteZones.id, zone.id));
    await record(tx, ctx, { type: "zone.updated", entityType: "site", entityId: zone.siteId, payload: { zoneId: zone.id, name: zone.name, ...to } });
  });
}

const progressInput = z.object({ zoneId: zId, progress: z.number().int().min(0).max(100), note: zOptText(1000) });
/** Avancement déclaré par une personne du chantier. Rien n'est écrasé : chaque déclaration est une ligne. */
export async function declareProgress(ctx: Ctx, input: z.input<typeof progressInput>) {
  guard(ctx, "tasks.write");
  const d = parse(progressInput, input);
  return mutate(ctx, async (tx) => {
    const zone = await findZone(tx, d.zoneId);
    await assertSiteAccess(tx, ctx, "tasks.write", zone.siteId);
    const [row] = await tx.insert(zoneProgress).values({ companyId: ctx.companyId, siteId: zone.siteId, zoneId: zone.id, progress: d.progress, note: d.note, createdBy: ctx.userId }).returning();
    await record(tx, ctx, { type: "zone.progress_declared", entityType: "site", entityId: zone.siteId, payload: { zoneId: zone.id, name: zone.name, progress: d.progress } });
    return { ...row, zone: zone.name, url: `/sites/${zone.siteId}/jumeau?zone=${zone.id}` };
  });
}

export const LINK_KINDS = ["task", "defect", "equipment", "device", "measure", "event", "photo"] as const;
export type LinkKind = (typeof LINK_KINDS)[number];
const RIGHT = { task: "tasks.write", defect: "documents.write", equipment: "sites.write", device: "devices.write", measure: "documents.write", event: "documents.write", photo: "documents.write" } as const;
export const linkRight = (ctx: Ctx, kind: LinkKind) => can(ctx, RIGHT[kind]);
const linkInput = z.object({ siteId: zId, zoneId: zId.nullable(), items: z.array(z.object({ kind: z.enum(LINK_KINDS), id: zId })).min(1, "Choisissez au moins un élément").max(200) });

/** Range des éléments du chantier dans une zone, ou les en retire (zoneId vide). */
export async function linkToZone(ctx: Ctx, input: z.input<typeof linkInput>) {
  guard(ctx);
  const d = parse(linkInput, input);
  for (const k of new Set(d.items.map((i) => i.kind))) requirePerm(ctx, RIGHT[k]);
  return mutate(ctx, async (tx) => {
    for (const k of new Set(d.items.map((i) => i.kind))) await assertSiteAccess(tx, ctx, RIGHT[k], d.siteId);
    const zone = d.zoneId ? await findZone(tx, d.zoneId, d.siteId) : null;
    const set = { zoneId: zone?.id ?? null };
    const of = (k: LinkKind) => [...new Set(d.items.filter((i) => i.kind === k).map((i) => i.id))];
    let n = 0;
    // Le chantier fait partie de chaque condition : un identifiant d'ailleurs ne touche aucune ligne.
    const put = async (k: LinkKind, run: (ids: string[]) => Promise<{ id: string }[]>) => {
      const ids = of(k);
      if (!ids.length) return;
      const rows = await run(ids);
      if (rows.length !== ids.length) throw notFound("Élément");
      n += rows.length;
    };
    await put("task", (ids) => tx.update(tasks).set({ ...set, version: sql`${tasks.version} + 1` }).where(and(inArray(tasks.id, ids), eq(tasks.siteId, d.siteId), isNull(tasks.deletedAt))).returning({ id: tasks.id }));
    await put("defect", (ids) => tx.update(siteDefects).set(set).where(and(inArray(siteDefects.id, ids), eq(siteDefects.siteId, d.siteId))).returning({ id: siteDefects.id }));
    await put("equipment", (ids) => tx.update(installedEquipment).set(set).where(and(inArray(installedEquipment.id, ids), eq(installedEquipment.siteId, d.siteId))).returning({ id: installedEquipment.id }));
    await put("device", (ids) => tx.update(connectDevices).set(set).where(and(inArray(connectDevices.id, ids), eq(connectDevices.siteId, d.siteId), isNull(connectDevices.deletedAt))).returning({ id: connectDevices.id }));
    await put("measure", (ids) => tx.update(connectReadings).set(set).where(and(inArray(connectReadings.id, ids), eq(connectReadings.siteId, d.siteId), eq(connectReadings.kind, "measure"))).returning({ id: connectReadings.id }));
    await put("event", (ids) => tx.update(siteEvents).set(set).where(and(inArray(siteEvents.id, ids), eq(siteEvents.siteId, d.siteId))).returning({ id: siteEvents.id }));
    const scope = await visibleDocumentScope(tx, ctx);
    await put("photo", (ids) => tx.update(documents).set(set).where(and(inArray(documents.id, ids), eq(documents.siteId, d.siteId), eq(documents.kind, "photo"), scope)).returning({ id: documents.id }));
    await record(tx, ctx, { type: zone ? "zone.items_linked" : "zone.items_unlinked", entityType: "site", entityId: d.siteId, payload: { zoneId: zone?.id ?? null, name: zone?.name, items: d.items } });
    return { count: n, zone: zone?.name ?? null };
  });
}

export const materialInput = z.object({ siteId: zId, zoneId: zId.nullish(), label: zText(200), brand: zOptText(120), reference: zOptText(200), quantity: z.number().positive().max(1_000_000).nullish(), unit: zOptText(20), supplierId: zId.nullish(), placedOn: zDate.nullish(), documentId: zId.nullish() });
/** Matériau posé : ce qu'il faudra retrouver dans dix ans (marque, référence, teinte). */
export async function saveMaterial(ctx: Ctx, input: z.input<typeof materialInput>) {
  guard(ctx, "documents.write");
  const d = parse(materialInput, input);
  if (d.placedOn && d.placedOn > today()) throw new AppError("La date de pose ne peut pas être dans le futur", "invalid");
  return mutate(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "documents.write", d.siteId);
    if (d.zoneId) await findZone(tx, d.zoneId, d.siteId);
    if (d.supplierId && !(await tx.select({ id: suppliers.id }).from(suppliers).where(eq(suppliers.id, d.supplierId))).length) throw notFound("Fournisseur");
    if (d.documentId && !(await tx.select({ id: documents.id }).from(documents).where(and(eq(documents.id, d.documentId), eq(documents.siteId, d.siteId), await visibleDocumentScope(tx, ctx)))).length) throw notFound("Document");
    const [row] = await tx.insert(zoneMaterials).values({ ...d, companyId: ctx.companyId, createdBy: ctx.userId }).returning();
    await record(tx, ctx, { type: "material.placed", entityType: "site", entityId: d.siteId, payload: { materialId: row.id, label: row.label, zoneId: row.zoneId } });
    return row;
  });
}
export async function deleteMaterial(ctx: Ctx, id: string) {
  guard(ctx, "documents.write");
  return mutate(ctx, async (tx) => {
    const [m] = await tx.select().from(zoneMaterials).where(eq(zoneMaterials.id, parse(zId, id)));
    if (!m) throw notFound("Matériau");
    await assertSiteAccess(tx, ctx, m.createdBy === ctx.userId ? "documents.write" : "sites.write", m.siteId);
    if (m.createdBy !== ctx.userId) requirePerm(ctx, "sites.write");
    await tx.delete(zoneMaterials).where(eq(zoneMaterials.id, m.id));
    await record(tx, ctx, { type: "material.removed", entityType: "site", entityId: m.siteId, payload: { label: m.label } });
  });
}

/** Zones d'un chantier pour une liste de choix. */
export async function zoneChoices(ctx: Ctx, siteIds?: string[]) {
  guard(ctx);
  return read(ctx, async (tx) => {
    const reach = await accessibleSiteIds(tx, ctx, "sites.read");
    const ids = reach === null ? siteIds : siteIds ? siteIds.filter((x) => reach.includes(x)) : reach;
    if (ids && !ids.length) return [];
    return tx.select({ id: siteZones.id, siteId: siteZones.siteId, name: siteZones.name }).from(siteZones).where(and(isNull(siteZones.deletedAt), ids ? inArray(siteZones.siteId, ids) : undefined)).orderBy(asc(siteZones.name)).limit(1000);
  });
}
