import "server-only";
import { z } from "zod";
import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { drawingVersions, siteDrawings, sites } from "../db/schema";
import { planChanges } from "@/lib/drawing-diff";
import { COVERS, LIMITS, NETWORKS, ROOFS, cm, placeRoom, roomQuantities, routeNetwork, EMPTY_DRAWING, EXAMPLE_HOUSE, type CoverKind, type DrawingData, type NetworkKind, type RoofKind } from "@/lib/drawing";
import { FLOORS, ITEMS, STYLES, WALLS, addItem, makeRoom, refurnish, resizeItems, withItems, type FloorKind, type ItemKind, type StyleKind, type WallKind } from "@/lib/furniture";
import { addBasement, addFloor, allRooms, houseIssues, levelCount, levelData, putLevel, rankOf, removeLevel, renameLevel, storeys, tidy } from "@/lib/levels";
import { houseTakeoff, roofQuantities } from "@/lib/roof";
import { readScan, scanToDrawing } from "@/lib/scan";
import { accessibleSiteIds, assertSiteAccess, requirePerm, type Ctx } from "../permissions";
import { record } from "../events/record";
import { AppError, notFound } from "../lib/errors";
import type { Tx } from "../db";
import { saveTakeoff } from "./takeoffs";
import { uploadDocument } from "./documents";
import { mutate, parse, read, zId, zText } from "./_base";

/** Plans dessinés dans l'application : mêmes droits que les documents du chantier. */
const zM = (min: number, max: number) => z.number().min(min).max(max).transform(cm);
const pos = zM(-LIMITS.size, LIMITS.size);
const key = z.string().trim().min(1).max(60);
const levelShape = {
  height: zM(1, 20),
  rooms: z.array(z.object({ id: key, name: zText(80), x: pos, y: pos, w: zM(0.3, 100), d: zM(0.3, 100), auto: z.boolean().optional(), floor: z.enum(Object.keys(FLOORS) as [FloorKind, ...FloorKind[]]).optional(), paint: z.enum(Object.keys(WALLS) as [WallKind, ...WallKind[]]).optional() })).max(LIMITS.rooms),
  openings: z.array(z.object({ id: key, roomId: key, kind: z.enum(["door", "window"]), side: z.enum(["n", "s", "w", "e"]), offset: zM(0, 100), width: zM(0.2, 20), height: zM(0.2, 20), sill: zM(0, 20) })).max(LIMITS.openings),
  networks: z.array(z.object({
    id: key,
    kind: z.enum(Object.keys(NETWORKS) as [NetworkKind, ...NetworkKind[]]),
    mode: z.enum(["tree", "star"]),
    path: z.enum(["walls", "direct"]),
    rise: zM(0, 20),
    source: z.object({ x: pos, y: pos }).nullable(),
    points: z.array(z.object({ id: key, label: zText(80), x: pos, y: pos })).max(LIMITS.points),
  })).max(LIMITS.networks),
  // Absent : plan d'avant les meubles, ou page ouverte avant leur arrivée.
  items: z.array(z.object({ id: z.string().trim().min(1).max(90), roomId: key, kind: z.enum(Object.keys(ITEMS) as [ItemKind, ...ItemKind[]]), x: pos, y: pos, angle: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]), w: zM(0.01, 10), d: zM(0.01, 10) })).max(LIMITS.items).optional(),
};
export const drawingData = z.object({
  ...levelShape,
  wall: zM(0.04, 1),
  levelName: zText(80).optional(),
  upper: z.array(z.object({ ...levelShape, name: zText(80), items: levelShape.items.transform((v) => v ?? []) })).max(LIMITS.levels - 1).optional(),
  buried: z.number().int().min(0).max(LIMITS.levels - 1).optional(),
  roof: z.object({ kind: z.enum(Object.keys(ROOFS) as [RoofKind, ...RoofKind[]]), pitch: z.number().min(10).max(65), cover: z.enum(Object.keys(COVERS) as [CoverKind, ...CoverKind[]]), along: z.enum(["x", "y"]).optional() }).optional(),
  style: z.enum(Object.keys(STYLES) as [StyleKind, ...StyleKind[]]).optional(),
  evening: z.boolean().optional(),
  origin: z.object({ documentId: zId, document: zText(200), level: zText(80).optional(), notes: z.array(zText(300)).max(60), checked: z.boolean().optional() }).optional(),
});
const input = z.object({ name: zText(200), siteId: zId.nullish().transform((v) => v ?? null), data: drawingData });

type Perm = "documents.read" | "documents.write";
function guard(ctx: Ctx, perm: Perm) {
  if (ctx.role === "client" || ctx.role === "subcontractor") throw notFound("Plan");
  requirePerm(ctx, perm);
}
async function scope(tx: Tx, ctx: Ctx, perm: Perm) {
  const ids = await accessibleSiteIds(tx, ctx, perm);
  return ids === null ? undefined : or(ids.length ? inArray(siteDrawings.siteId, ids) : sql`false`, and(isNull(siteDrawings.siteId), eq(siteDrawings.createdBy, ctx.userId)));
}

export async function listDrawings(ctx: Ctx, siteId?: string) {
  guard(ctx, "documents.read");
  return read(ctx, async (tx) =>
    tx
      .select({ id: siteDrawings.id, name: siteDrawings.name, siteId: siteDrawings.siteId, siteName: sites.name, updatedAt: siteDrawings.updatedAt, levels: sql<number>`(1 + jsonb_array_length(coalesce(${siteDrawings.data}->'upper', '[]'::jsonb)))::int`, rooms: sql<number>`(jsonb_array_length(${siteDrawings.data}->'rooms') + coalesce((select sum(jsonb_array_length(l->'rooms')) from jsonb_array_elements(${siteDrawings.data}->'upper') l), 0))::int` })
      .from(siteDrawings)
      .leftJoin(sites, eq(sites.id, siteDrawings.siteId))
      .where(and(isNull(siteDrawings.deletedAt), siteId ? eq(siteDrawings.siteId, siteId) : undefined, await scope(tx, ctx, "documents.read")))
      .orderBy(desc(siteDrawings.updatedAt))
      .limit(300),
  );
}

export async function getDrawing(ctx: Ctx, id: string) {
  guard(ctx, "documents.read");
  return read(ctx, async (tx) => {
    const [r] = await tx.select().from(siteDrawings).where(and(eq(siteDrawings.id, parse(zId, id)), isNull(siteDrawings.deletedAt), await scope(tx, ctx, "documents.read")));
    if (!r) throw notFound("Plan");
    return { ...r, data: withItems(r.data) };
  });
}

/** Plans 3D tirés d'un document : un par niveau. */
export async function drawingsOf(ctx: Ctx, documentId: string) {
  guard(ctx, "documents.read");
  return read(ctx, async (tx) =>
    tx
      .select({ id: siteDrawings.id, name: siteDrawings.name, level: sql<string | null>`${siteDrawings.data}->'origin'->>'level'` })
      .from(siteDrawings)
      .where(and(isNull(siteDrawings.deletedAt), sql`${siteDrawings.data}->'origin'->>'documentId' = ${parse(zId, documentId)}`, await scope(tx, ctx, "documents.read")))
      .orderBy(siteDrawings.createdAt)
      .limit(40),
  );
}

/** Dernier plan dessiné d'un chantier, pour la vue 3D de l'accueil. */
export async function sitePlan(ctx: Ctx, siteId: string) {
  const last = (await listDrawings(ctx, siteId)).find((r) => r.rooms > 0);
  return last && getDrawing(ctx, last.id);
}

/** Plans avec leur tracé, pour les vignettes. */
export async function drawingGallery(ctx: Ctx, siteId?: string) {
  const rows = await listDrawings(ctx, siteId);
  const shown = rows.slice(0, 60);
  const data = shown.length ? await read(ctx, (tx) => tx.select({ id: siteDrawings.id, data: siteDrawings.data }).from(siteDrawings).where(inArray(siteDrawings.id, shown.map((r) => r.id)))) : [];
  return shown.map((r) => ({ ...r, data: withItems(data.find((d) => d.id === r.id)?.data ?? EMPTY_DRAWING) }));
}

/** Plan neuf : toutes les pièces sont meublées automatiquement. */
const furnished = (d: DrawingData) => refurnish({ ...d, rooms: d.rooms.map((r) => ({ ...r, auto: true })) });

/** Petite maison déjà dessinée, pour découvrir la 3D sans rien saisir. */
export const createExampleDrawing = (ctx: Ctx) => saveDrawing(ctx, { name: "Exemple : maison contemporaine", siteId: null, data: tidy(EXAMPLE_HOUSE) });

const MAX_VERSIONS = 50;
/** Garde le plan d'avant si les pièces ou les ouvertures changent. Les retouches d'une même personne en moins de dix minutes ne font qu'une version. */
async function keepVersion(tx: Tx, ctx: Ctx, before: typeof siteDrawings.$inferSelect, after: DrawingData) {
  if (!before.siteId || !allRooms(before.data).length || !planChanges(before.data, after).length) return;
  const old = await tx.select({ id: drawingVersions.id, savedBy: drawingVersions.savedBy, createdAt: drawingVersions.createdAt }).from(drawingVersions).where(eq(drawingVersions.drawingId, before.id)).orderBy(desc(drawingVersions.version));
  if (old[0]?.savedBy === ctx.userId && Date.now() - old[0].createdAt.getTime() < 10 * 60_000) return;
  await tx.insert(drawingVersions).values({ companyId: ctx.companyId, drawingId: before.id, version: before.version, name: before.name, data: before.data, savedBy: ctx.userId });
  if (old.length >= MAX_VERSIONS) await tx.delete(drawingVersions).where(inArray(drawingVersions.id, old.slice(MAX_VERSIONS - 1).map((v) => v.id)));
}

export async function saveDrawing(ctx: Ctx, raw: z.input<typeof input>, id?: string, expectedVersion?: number) {
  guard(ctx, "documents.write");
  const { data: sent, ...rest } = parse(input, raw);
  const d = { ...rest, data: withItems(sent) };
  for (const l of [d.data, ...(d.data.upper ?? [])]) {
    l.items = l.items.filter((i) => l.rooms.some((r) => r.id === i.roomId));
    // Une ouverture dont la pièce a été supprimée n'a plus de mur.
    l.openings = l.openings.filter((o) => l.rooms.some((r) => r.id === o.roomId));
  }
  if (!d.data.upper?.length) delete d.data.upper;
  if ((d.data.buried ?? 0) >= levelCount(d.data)) d.data.buried = levelCount(d.data) - 1;
  // Une pièce est reconnue par son identifiant dans toute la maison : suivi du chantier, meubles, historique.
  if (new Set(allRooms(d.data).map((r) => r.id)).size !== allRooms(d.data).length) throw new AppError("Deux pièces portent le même identifiant : rechargez la page", "invalid");
  return mutate(ctx, async (tx) => {
    if (d.siteId) await assertSiteAccess(tx, ctx, "documents.write", d.siteId);
    let row;
    if (id) {
      const [before] = await tx.select().from(siteDrawings).where(and(eq(siteDrawings.id, parse(zId, id)), isNull(siteDrawings.deletedAt), await scope(tx, ctx, "documents.write"))).for("update");
      if (!before) throw notFound("Plan");
      if (expectedVersion !== undefined && expectedVersion !== before.version) throw new AppError("Ce plan a été modifié ailleurs entre-temps : rechargez la page", "conflict");
      await keepVersion(tx, ctx, before, d.data);
      [row] = await tx.update(siteDrawings).set({ ...d, version: before.version + 1, updatedAt: new Date() }).where(eq(siteDrawings.id, before.id)).returning();
    } else [row] = await tx.insert(siteDrawings).values({ ...d, companyId: ctx.companyId, createdBy: ctx.userId }).returning();
    await record(tx, ctx, { type: id ? "drawing.updated" : "drawing.created", entityType: "drawing", entityId: row.id, payload: { name: row.name, siteId: row.siteId, rooms: allRooms(d.data).length } });
    return row;
  });
}

export async function deleteDrawing(ctx: Ctx, id: string) {
  guard(ctx, "documents.write");
  return mutate(ctx, async (tx) => {
    const [r] = await tx.update(siteDrawings).set({ deletedAt: new Date() }).where(and(eq(siteDrawings.id, parse(zId, id)), isNull(siteDrawings.deletedAt), await scope(tx, ctx, "documents.write"))).returning();
    if (!r) throw notFound("Plan");
    await record(tx, ctx, { type: "drawing.deleted", entityType: "drawing", entityId: r.id, payload: { name: r.name, siteId: r.siteId } });
    return r;
  });
}

const roomsInput = z.object({
  name: zText(200),
  siteId: zId.nullish(),
  height: z.number().min(1).max(20).default(2.5),
  rooms: z.array(z.object({ name: zText(80), length: z.number().min(0.3).max(100), width: z.number().min(0.3).max(100) })).min(1).max(LIMITS.rooms),
});
/** Plan de départ à partir d'une liste de pièces et de leurs dimensions : elles sont posées côte à côte, à disposer ensuite. */
export async function drawingFromRooms(ctx: Ctx, raw: z.input<typeof roomsInput>) {
  const d = parse(roomsInput, raw);
  const data: DrawingData = { ...EMPTY_DRAWING, height: d.height, rooms: [], openings: [], networks: [], items: [] };
  d.rooms.forEach((r, i) => data.rooms.push({ id: `piece-${i + 1}`, name: r.name, w: cm(r.length), d: cm(r.width), ...placeRoom(data, r.length, r.width) }));
  return saveDrawing(ctx, { name: d.name, siteId: d.siteId, data: furnished(data) });
}

const scanInput = z.object({ name: zText(200), siteId: zId.nullish(), scan: z.string().max(5_000_000) });
/** Plan tiré du scan d'une pièce (Apple RoomPlan). Les meubles repérés gardent leur place ; `notes` dit ce qui reste à vérifier. */
export async function drawingFromScan(ctx: Ctx, raw: z.input<typeof scanInput>) {
  const d = parse(scanInput, raw);
  let boxes: ReturnType<typeof readScan> = null;
  try {
    boxes = readScan(JSON.parse(d.scan));
  } catch {}
  if (!boxes) throw new AppError("Ce fichier n'est pas un scan de pièce RoomPlan", "invalid");
  const made = scanToDrawing(boxes);
  if (!made) throw new AppError("Aucune pièce reconnue dans ce scan : il faut au moins trois murs", "invalid");
  return { id: (await saveDrawing(ctx, { name: d.name, siteId: d.siteId, data: made.data })).id, notes: made.notes };
}

export function drawingSummary(house: DrawingData) {
  const floors = storeys(house), many = floors.length > 1, tag = (name: string) => (many ? { level: name } : {});
  const rooms = floors.flatMap(({ name, data }) => data.rooms.map((r) => ({ ...tag(name), ...roomQuantities(data, r), length: r.w, width: r.d })));
  return {
    height: house.height,
    ...(many && { levels: floors.map(({ name, data }) => ({ name, height: data.height, rooms: data.rooms.length })) }),
    roof: house.roof ? { ...house.roof, ...roofQuantities(house) } : "flat",
    style: house.style ?? "modern",
    rooms,
    doorsAndWindows: floors.flatMap(({ data }) => data.openings.map(({ id, roomId, kind, side, offset, width, height, sill }) => ({ id, roomId, kind, side, offset, width, height, sill }))),
    floor: cm(rooms.reduce((s, r) => s + r.floor, 0)),
    walls: cm(rooms.reduce((s, r) => s + r.walls, 0)),
    networks: floors.flatMap(({ name, data }) => data.networks.map((n) => ({ ...tag(name), kind: NETWORKS[n.kind].label, points: n.points.length, length: routeNetwork(data, n)?.length ?? null }))),
    equipment: Object.entries(Object.groupBy(floors.flatMap((f) => f.data.items).filter((i) => "equip" in ITEMS[i.kind]), (i) => ITEMS[i.kind].label)).map(([label, l]) => ({ label, count: l!.length })),
    // Prises, spots et interrupteurs : trop nombreux, et jamais déplacés un par un en parlant.
    furniture: floors.flatMap(({ name, data }) => data.rooms.map((r) => ({ ...tag(name), room: r.name, items: data.items.filter((i) => i.roomId === r.id && !["socket", "switch", "spot", "light"].includes(i.kind)).map((i) => ({ id: i.id, kind: i.kind, name: ITEMS[i.kind].label, x: i.x, y: i.y })) }))).filter((r) => r.items.length),
    issues: houseIssues(house),
    toCheck: house.origin && !house.origin.checked ? house.origin.notes : [],
  };
}

/** Plan → métré. Refusé si le plan est incohérent : les quantités seraient fausses. */
export async function drawingToTakeoff(ctx: Ctx, id: string) {
  const r = await getDrawing(ctx, id);
  const issues = houseIssues(r.data);
  if (issues.length) throw new AppError(`Corrigez d'abord le plan : ${issues.slice(0, 3).join(" ; ")}`, "conflict");
  if (r.data.origin && !r.data.origin.checked) throw new AppError("Ce plan a été lu par l'IA : vérifiez d'abord les points signalés, puis touchez « J'ai vérifié »", "conflict");
  const items = houseTakeoff(r.data);
  if (!items.length) throw new AppError("Ajoutez au moins une pièce au plan", "invalid");
  if (items.length > 200) throw new AppError("Trop d'ouvrages pour un seul métré : séparez le plan en deux", "limit");
  return saveTakeoff(ctx, { name: `Métré ${r.name}`.slice(0, 200), siteId: r.siteId, notes: `Calculé à partir du plan « ${r.name} ».`, items });
}

/** Plan coté en PDF, à l'échelle, rangé dans les documents du chantier. */
export async function drawingToPdf(ctx: Ctx, id: string) {
  guard(ctx, "documents.write");
  const r = await getDrawing(ctx, id);
  if (!allRooms(r.data).length) throw new AppError("Ajoutez au moins une pièce au plan", "invalid");
  const { renderDrawingPdf } = await import("./drawing-pdf");
  const bytes = await renderDrawingPdf(r.data, { title: r.name, company: ctx.companyName });
  return uploadDocument(ctx, { siteId: r.siteId, kind: "plan" }, { name: `${r.name}.pdf`, bytes });
}

const roomRef = zText(80).describe("Nom exact de la pièce");
const onLevel = zText(80).optional().describe("Nom du niveau, si la maison en a plusieurs");
const itemId = z.string().trim().min(1).max(90);
const itemKind = z.enum(Object.keys(ITEMS) as [ItemKind, ...ItemKind[]]);
const wallSide = z.enum(["n", "s", "w", "e"]).describe("Mur : n = haut du plan, s = bas, w = gauche, e = droite");
/** Modifications demandées à l'assistant. Chacune vise une pièce par son nom. */
export const drawingChange = z.discriminatedUnion("do", [
  z.object({ do: z.literal("add_room"), name: zText(80), length: z.number().min(0.3).max(100), width: z.number().min(0.3).max(100), nextTo: roomRef.optional(), side: wallSide.optional(), level: onLevel }),
  z.object({ do: z.literal("resize_room"), room: roomRef, level: onLevel, length: z.number().min(0.3).max(100).optional(), width: z.number().min(0.3).max(100).optional() }),
  z.object({ do: z.literal("rename_room"), room: roomRef, level: onLevel, name: zText(80) }),
  z.object({ do: z.literal("remove_room"), room: roomRef, level: onLevel }),
  z.object({ do: z.literal("finish_room"), room: roomRef, level: onLevel, floor: z.enum(Object.keys(FLOORS) as [FloorKind, ...FloorKind[]]).optional(), paint: z.enum(Object.keys(WALLS) as [WallKind, ...WallKind[]]).optional() }),
  z.object({ do: z.literal("add_opening"), room: roomRef, level: onLevel, kind: z.enum(["door", "window"]), side: wallSide, offset: z.number().min(0).max(100).optional().describe("Distance depuis le coin haut ou gauche du mur, en m ; absent : au milieu"), width: z.number().min(0.3).max(20).optional(), height: z.number().min(0.2).max(10).optional(), sill: z.number().min(0).max(5).optional() }),
  z.object({ do: z.literal("remove_opening"), id: key.describe("Identifiant donné par get_drawing") }),
  z.object({ do: z.literal("add_item"), room: roomRef, level: onLevel, kind: itemKind.describe("Meuble ou équipement : basin lavabo, basin2 double vasque, shower douche, bath baignoire, wc, towel sèche-serviettes, sink évier, hob four et plaque, island îlot, sofa canapé, bed lit double, wardrobe armoire…"), side: wallSide.optional(), offset: z.number().min(0).max(100).optional().describe("Distance depuis le coin haut ou gauche du mur, en m") }),
  z.object({ do: z.literal("move_item"), id: itemId.describe("Identifiant donné par get_drawing, dans furniture"), side: wallSide, offset: z.number().min(0).max(100).optional().describe("Distance depuis le coin haut ou gauche du mur, en m ; absent : au milieu") }).describe("Met un meuble contre un autre mur de sa pièce. « à gauche » = w, « à droite » = e, « en face de la porte » = le mur opposé à la porte"),
  z.object({ do: z.literal("remove_item"), id: itemId }),
  z.object({ do: z.literal("set_height"), height: z.number().min(1).max(20), level: onLevel }),
  z.object({ do: z.literal("set_style"), style: z.enum(Object.keys(STYLES) as [StyleKind, ...StyleKind[]]) }),
  z.object({ do: z.literal("add_level"), where: z.enum(["up", "down"]).describe("up : étage au-dessus du dernier niveau ; down : sous-sol. Les murs extérieurs sont repris, avec un escalier et des pièces proposées") }),
  z.object({ do: z.literal("remove_level"), level: zText(80) }),
  z.object({ do: z.literal("rename_level"), level: zText(80), name: zText(80) }),
  z.object({ do: z.literal("set_roof"), kind: z.enum(["flat", "gable", "hip"]).describe("flat : toit plat, gable : deux pans, hip : quatre pans"), pitch: z.number().min(10).max(65).optional().describe("Pente en degrés"), cover: z.enum(Object.keys(COVERS) as [CoverKind, ...CoverKind[]]).optional().describe("clay : tuiles terre cuite, slate : ardoise, dark : tuiles anthracite") }),
]);

/** Tout ou rien : une modification impossible, ou qui rendrait le plan incohérent, annule l'ensemble avec son explication. */
export async function changeDrawing(ctx: Ctx, id: string, rawChanges: z.input<typeof drawingChange>[]) {
  guard(ctx, "documents.write");
  const changes = parse(z.array(drawingChange).min(1).max(30), rawChanges);
  const before = await getDrawing(ctx, id);
  let house = before.data;
  const known = new Set(houseIssues(house));
  const findLevel = (name: string) => {
    const floors = storeys(house), rank = rankOf(name), k = floors.findIndex((l) => l.name.toLowerCase() === name.toLowerCase()), same = k >= 0 ? k : rank == null ? -1 : floors.findIndex((l) => rankOf(l.name) === rank);
    if (same < 0) throw new AppError(`Pas de niveau « ${name} » sur ce plan. Niveaux : ${floors.map((l) => l.name).join(", ")}`, "invalid");
    return same;
  };
  const find = (name: string, level?: string) => {
    const only = level == null ? null : findLevel(level), found = storeys(house).filter((l) => only == null || l.index === only).flatMap((l) => l.data.rooms.filter((r) => r.name.toLowerCase() === name.toLowerCase()).map(() => l.index));
    if (found.length !== 1) throw new AppError(found.length ? `Plusieurs pièces s'appellent « ${name} » : précisez le niveau, ou renommez-les d'abord sur le plan` : `Pas de pièce « ${name} » sur ce plan. Pièces : ${allRooms(house).map((r) => r.name).join(", ")}`, "invalid");
    return found[0];
  };
  for (const c of changes) {
    if (c.do === "add_level") {
      if (levelCount(house) >= LIMITS.levels) throw new AppError(`${LIMITS.levels} niveaux au maximum par plan`, "limit");
      if (!allRooms(house).length) throw new AppError("Ajoutez d'abord les pièces du premier niveau", "invalid");
      house = (c.where === "up" ? addFloor : addBasement)(house, `n${crypto.randomUUID().slice(0, 8)}`);
      continue;
    }
    if (c.do === "remove_level") {
      if (levelCount(house) < 2) throw new AppError("Ce plan n'a qu'un niveau", "invalid");
      house = removeLevel(house, findLevel(c.level));
      continue;
    }
    if (c.do === "rename_level") { house = renameLevel(house, findLevel(c.level), c.name); continue; }
    if (c.do === "set_roof") { house = { ...house, roof: c.kind === "flat" ? undefined : { pitch: 35, cover: "clay", ...house.roof, kind: c.kind, ...(c.pitch && { pitch: c.pitch }), ...(c.cover && { cover: c.cover }) } }; continue; }
    if (c.do === "set_style") { house = { ...house, style: c.style }; continue; }
    const near = "room" in c ? c.room : c.do === "add_room" ? c.nextTo : undefined, level = "level" in c ? c.level : undefined;
    const k = c.do === "move_item" || c.do === "remove_item" ? storeys(house).findIndex((l) => l.data.items.some((i) => i.id === c.id)) : c.do === "remove_opening" ? storeys(house).findIndex((l) => l.data.openings.some((o) => o.id === c.id)) : near ? find(near, level) : level ? findLevel(level) : house.buried ?? 0;
    if (k < 0) throw new AppError(c.do === "remove_opening" ? "Cette ouverture n'existe plus sur le plan" : "Ce meuble n'existe plus sur le plan", "invalid");
    const d = structuredClone(levelData(house, k)), room = (name: string) => d.rooms.find((r) => r.name.toLowerCase() === name.toLowerCase())!;
    if (c.do === "add_room") {
      if (d.rooms.length >= LIMITS.rooms) throw new AppError(`${LIMITS.rooms} pièces au maximum par plan`, "limit");
      let at = placeRoom(d, c.length, c.width);
      if (c.nextTo) {
        const o = room(c.nextTo), side = c.side ?? "e";
        at = side === "e" ? { x: cm(o.x + o.w + d.wall), y: o.y } : side === "w" ? { x: cm(o.x - d.wall - c.length), y: o.y } : side === "s" ? { x: o.x, y: cm(o.y + o.d + d.wall) } : { x: o.x, y: cm(o.y - d.wall - c.width) };
      }
      d.rooms.push({ id: crypto.randomUUID(), name: c.name, w: cm(c.length), d: cm(c.width), ...at, auto: true });
    } else if (c.do === "resize_room") {
      const r = room(c.room), [w, h] = [cm(c.length ?? r.w), cm(c.width ?? r.d)], [dx, dy] = [w - r.w, h - r.d], [right, low] = [r.x + r.w, r.y + r.d];
      // Les pièces situées après le mur déplacé suivent, pour garder la même disposition.
      for (const o of d.rooms) if (o !== r) {
        if (o.x >= right - 0.005) o.x = cm(o.x + dx);
        if (o.y >= low - 0.005) o.y = cm(o.y + dy);
      }
      d.items = resizeItems({ ...r }, { ...r, w, d: h }, d.items);
      Object.assign(r, { w, d: h });
    } else if (c.do === "rename_room") room(c.room).name = c.name;
    else if (c.do === "remove_room") {
      const r = room(c.room);
      d.rooms = d.rooms.filter((x) => x !== r);
      d.openings = d.openings.filter((o) => o.roomId !== r.id);
      d.items = d.items.filter((i) => i.roomId !== r.id);
    } else if (c.do === "finish_room") {
      const r = room(c.room);
      if (c.floor) r.floor = c.floor;
      if (c.paint) r.paint = c.paint;
    } else if (c.do === "add_opening") {
      const r = room(c.room), door = c.kind === "door", len = c.side === "n" || c.side === "s" ? r.w : r.d, width = cm(c.width ?? (door ? 0.83 : Math.min(1.2, len))), sill = door ? 0 : cm(c.sill ?? 0.95);
      d.openings.push({ id: crypto.randomUUID(), roomId: r.id, kind: c.kind, side: c.side, offset: cm(c.offset ?? Math.max(0, (len - width) / 2)), width, height: cm(c.height ?? (door ? 2.04 : Math.min(1.2, d.height - sill))), sill });
    } else if (c.do === "remove_opening") {
      d.openings = d.openings.filter((o) => o.id !== c.id);
    } else if (c.do === "add_item" || c.do === "move_item" || c.do === "remove_item") {
      const old = c.do === "add_item" ? null : d.items.find((i) => i.id === c.id)!, r = old ? d.rooms.find((x) => x.id === old.roomId)! : room((c as { room: string }).room);
      // Un choix de la personne ne se fait plus remplacer par l'ameublement automatique.
      r.auto = false;
      if (c.do === "remove_item") d.items = d.items.filter((i) => i.id !== c.id);
      else {
        if (!old && d.items.length >= LIMITS.items) throw new AppError("Trop de meubles sur ce niveau", "limit");
        const kind = old?.kind ?? (c as { kind: ItemKind }).kind, it = old ?? { id: crypto.randomUUID(), kind, w: ITEMS[kind].w, d: ITEMS[kind].d };
        const at = c.side ? makeRoom(d, r, it, c.side, c.offset) : [addItem(d, r, kind, it.id)];
        if (!at) throw new AppError(`Pas de place contre ce mur pour : ${ITEMS[kind].label.toLowerCase()} (${r.name}). Choisissez un autre mur, ou agrandissez la pièce`, "conflict");
        d.items = [...d.items.filter((i) => !at.some((x) => x.id === i.id)), ...at];
      }
    } else d.height = cm(c.height);
    house = putLevel(house, k, d);
  }
  const broken = houseIssues(house).filter((i) => !known.has(i));
  if (broken.length) throw new AppError(`Rien n'a été modifié : ${broken.slice(0, 3).join(" ; ")}`, "conflict");
  return saveDrawing(ctx, { name: before.name, siteId: before.siteId, data: tidy(house) }, id, before.version);
}
