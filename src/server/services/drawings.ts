import "server-only";
import { z } from "zod";
import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { siteDrawings, sites } from "../db/schema";
import { LIMITS, NETWORKS, cm, drawingIssues, drawingTakeoff, placeRoom, roomQuantities, routeNetwork, EMPTY_DRAWING, EXAMPLE_HOUSE, type DrawingData, type NetworkKind } from "@/lib/drawing";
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
export const drawingData = z.object({
  height: zM(1, 20),
  wall: zM(0.04, 1),
  rooms: z.array(z.object({ id: key, name: zText(80), x: pos, y: pos, w: zM(0.3, 100), d: zM(0.3, 100) })).max(LIMITS.rooms),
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
      .select({ id: siteDrawings.id, name: siteDrawings.name, siteId: siteDrawings.siteId, siteName: sites.name, updatedAt: siteDrawings.updatedAt, rooms: sql<number>`jsonb_array_length(${siteDrawings.data}->'rooms')::int` })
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
    return r;
  });
}

/** Plans avec leur tracé, pour les vignettes. */
export async function drawingGallery(ctx: Ctx) {
  const rows = await listDrawings(ctx);
  const shown = rows.slice(0, 60);
  const data = shown.length ? await read(ctx, (tx) => tx.select({ id: siteDrawings.id, data: siteDrawings.data }).from(siteDrawings).where(inArray(siteDrawings.id, shown.map((r) => r.id)))) : [];
  return shown.map((r) => ({ ...r, data: data.find((d) => d.id === r.id)?.data ?? EMPTY_DRAWING }));
}

/** Petite maison déjà dessinée, pour découvrir la 3D sans rien saisir. */
export const createExampleDrawing = (ctx: Ctx) => saveDrawing(ctx, { name: "Exemple : maison de 4 pièces", siteId: null, data: EXAMPLE_HOUSE });

export async function saveDrawing(ctx: Ctx, raw: z.input<typeof input>, id?: string, expectedVersion?: number) {
  guard(ctx, "documents.write");
  const d = parse(input, raw);
  // Une ouverture dont la pièce a été supprimée n'a plus de mur.
  d.data.openings = d.data.openings.filter((o) => d.data.rooms.some((r) => r.id === o.roomId));
  return mutate(ctx, async (tx) => {
    if (d.siteId) await assertSiteAccess(tx, ctx, "documents.write", d.siteId);
    let row;
    if (id) {
      const [before] = await tx.select().from(siteDrawings).where(and(eq(siteDrawings.id, parse(zId, id)), isNull(siteDrawings.deletedAt), await scope(tx, ctx, "documents.write"))).for("update");
      if (!before) throw notFound("Plan");
      if (expectedVersion !== undefined && expectedVersion !== before.version) throw new AppError("Ce plan a été modifié ailleurs entre-temps : rechargez la page", "conflict");
      [row] = await tx.update(siteDrawings).set({ ...d, version: before.version + 1, updatedAt: new Date() }).where(eq(siteDrawings.id, before.id)).returning();
    } else [row] = await tx.insert(siteDrawings).values({ ...d, companyId: ctx.companyId, createdBy: ctx.userId }).returning();
    await record(tx, ctx, { type: id ? "drawing.updated" : "drawing.created", entityType: "drawing", entityId: row.id, payload: { name: row.name, siteId: row.siteId, rooms: d.data.rooms.length } });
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
  const data: DrawingData = { ...EMPTY_DRAWING, height: d.height, rooms: [], openings: [], networks: [] };
  d.rooms.forEach((r, i) => data.rooms.push({ id: `piece-${i + 1}`, name: r.name, w: cm(r.length), d: cm(r.width), ...placeRoom(data, r.length, r.width) }));
  return saveDrawing(ctx, { name: d.name, siteId: d.siteId, data });
}

export function drawingSummary(data: DrawingData) {
  const rooms = data.rooms.map((r) => roomQuantities(data, r));
  return {
    rooms,
    floor: cm(rooms.reduce((s, r) => s + r.floor, 0)),
    walls: cm(rooms.reduce((s, r) => s + r.walls, 0)),
    networks: data.networks.map((n) => ({ kind: NETWORKS[n.kind].label, points: n.points.length, length: routeNetwork(data, n)?.length ?? null })),
    issues: drawingIssues(data),
  };
}

/** Plan → métré. Refusé si le plan est incohérent : les quantités seraient fausses. */
export async function drawingToTakeoff(ctx: Ctx, id: string) {
  const r = await getDrawing(ctx, id);
  const issues = drawingIssues(r.data);
  if (issues.length) throw new AppError(`Corrigez d'abord le plan : ${issues.slice(0, 3).join(" ; ")}`, "conflict");
  const items = drawingTakeoff(r.data);
  if (!items.length) throw new AppError("Ajoutez au moins une pièce au plan", "invalid");
  if (items.length > 200) throw new AppError("Trop d'ouvrages pour un seul métré : séparez le plan en deux", "limit");
  return saveTakeoff(ctx, { name: `Métré ${r.name}`.slice(0, 200), siteId: r.siteId, notes: `Calculé à partir du plan « ${r.name} ».`, items });
}

/** Plan coté en PDF, à l'échelle, rangé dans les documents du chantier. */
export async function drawingToPdf(ctx: Ctx, id: string) {
  guard(ctx, "documents.write");
  const r = await getDrawing(ctx, id);
  if (!r.data.rooms.length) throw new AppError("Ajoutez au moins une pièce au plan", "invalid");
  const { renderDrawingPdf } = await import("./drawing-pdf");
  const bytes = await renderDrawingPdf(r.data, { title: r.name, company: ctx.companyName });
  return uploadDocument(ctx, { siteId: r.siteId, kind: "plan" }, { name: `${r.name}.pdf`, bytes });
}
