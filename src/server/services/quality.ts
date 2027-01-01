import "server-only";
import { z } from "zod";
import { and, asc, desc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { connectDevices, connectReadings, documents, installedEquipment, photoComparisons, siteDefects, siteEvents, siteZones, sites, tasks, users, zoneMaterials } from "../db/schema";
import { CONFIDENCE_KEYS, DEFECT_KIND_KEYS, type ComparisonPoint } from "@/lib/quality";
import { accessibleSiteIds, assertSiteAccess, can, requirePerm, siteFilter, type Ctx } from "../permissions";
import { record } from "../events/record";
import { AppError, notFound } from "../lib/errors";
import type { Tx } from "../db";
import { createTask } from "./tasks";
import { visibleDocumentScope } from "./documents";
import { mutate, parse, read, zDate, zId, zOptText, zText } from "./_base";

/**
 * Contrôle qualité : défauts et réserves d'un chantier, de leur signalement à leur vérification.
 * Un défaut repéré par l'IA (suggested) attend toujours la confirmation d'une personne.
 */
const plans = alias(documents, "plans");
export const DEFECT_STATUSES = ["suggested", "open", "fixed", "verified", "dismissed"] as const;

export const defectInput = z.object({
  siteId: zId,
  documentId: zId.nullish().transform((v) => v ?? null),
  title: zText(200),
  description: zOptText(4000),
  location: zOptText(200),
  severity: z.number().int().min(1).max(3).default(2),
  dueDate: zDate.nullish().transform((v) => v ?? null),
  zoneId: zId.nullish().transform((v) => v ?? null),
  kind: z.enum(DEFECT_KIND_KEYS).default("defect"),
  x: z.number().min(0).max(1).nullish().transform((v) => v ?? null),
  y: z.number().min(0).max(1).nullish().transform((v) => v ?? null),
});

function guard(ctx: Ctx, perm: "sites.read" | "documents.write" | "sites.write" | "tasks.write") {
  // Les défauts sont un suivi interne : le client voit ce que l'entreprise décide de lui partager.
  if (ctx.role === "client") throw notFound("Défaut");
  requirePerm(ctx, perm);
}

/** Défauts d'un chantier ou d'une photo. Un sous-traitant ne voit que les défauts confirmés. */
export async function listDefects(ctx: Ctx, opts: { siteId?: string; documentId?: string; open?: boolean } = {}) {
  guard(ctx, "sites.read");
  return read(ctx, async (tx) => {
    const ids = await accessibleSiteIds(tx, ctx, "sites.read");
    const rows = await tx
      .select({ d: siteDefects, siteName: sites.name, taskTitle: tasks.title, taskStatus: tasks.status, photoVisibility: documents.visibility, photoDeleted: documents.deletedAt, planVisibility: plans.visibility, planDeleted: plans.deletedAt })
      .from(siteDefects)
      .innerJoin(sites, eq(sites.id, siteDefects.siteId))
      .leftJoin(tasks, eq(tasks.id, siteDefects.taskId))
      .leftJoin(documents, eq(documents.id, siteDefects.documentId))
      .leftJoin(plans, eq(plans.id, siteDefects.planId))
      .where(
        and(
          isNull(sites.deletedAt),
          siteFilter(siteDefects.siteId, ids),
          ne(siteDefects.status, "dismissed"),
          ctx.role === "subcontractor" ? ne(siteDefects.status, "suggested") : undefined,
          opts.siteId ? eq(siteDefects.siteId, opts.siteId) : undefined,
          opts.documentId ? eq(siteDefects.documentId, opts.documentId) : undefined,
          opts.open ? inArray(siteDefects.status, ["suggested", "open", "fixed"]) : undefined,
        ),
      )
      .orderBy(sql`array_position(array['suggested','open','fixed','verified'], ${siteDefects.status})`, asc(siteDefects.severity), desc(siteDefects.createdAt))
      .limit(500);
    return rows.map(({ d, siteName, taskTitle, taskStatus, photoVisibility, photoDeleted, planVisibility, planDeleted }) => ({
      ...d,
      // Photo masquée si la personne n'a pas le droit de l'ouvrir.
      documentId: photoDeleted || !can(ctx, "documents.read") || (ctx.role === "subcontractor" && photoVisibility === "internal") ? null : d.documentId,
      planId: planDeleted || !can(ctx, "documents.read") || (ctx.role === "subcontractor" && planVisibility === "internal") ? null : d.planId,
      siteName,
      taskTitle,
      taskStatus,
    }));
  });
}

export const PLAN_MIMES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
const placement = z.object({ id: zId, planId: zId, page: z.number().int().min(1).max(500).default(1), x: z.number().min(0).max(1), y: z.number().min(0).max(1) });

/** Place un défaut sur un plan du chantier, ou le retire du plan (planId absent). */
export async function placeDefect(ctx: Ctx, input: z.input<typeof placement> | { id: string; planId: null }) {
  guard(ctx, "documents.write");
  const d = input.planId === null ? { id: parse(zId, input.id), planId: null, page: null, x: null, y: null } : parse(placement, input);
  return mutate(ctx, async (tx) => {
    const [before] = await tx.select().from(siteDefects).where(eq(siteDefects.id, d.id)).for("update");
    if (!before || (ctx.role === "subcontractor" && before.status === "suggested")) throw notFound("Défaut");
    await assertSiteAccess(tx, ctx, "documents.write", before.siteId);
    if (d.planId) {
      const [plan] = await tx.select({ siteId: documents.siteId, mimeType: documents.mimeType, visibility: documents.visibility }).from(documents).where(and(eq(documents.id, d.planId), isNull(documents.deletedAt)));
      if (!plan || plan.siteId !== before.siteId || (ctx.role === "subcontractor" && plan.visibility === "internal")) throw new AppError("Ce plan n'appartient pas à ce chantier", "invalid");
      if (!PLAN_MIMES.includes(plan.mimeType)) throw new AppError("Le plan doit être un PDF ou une image", "invalid");
    }
    const [row] = await tx.update(siteDefects).set({ planId: d.planId, planPage: d.page, planX: d.x, planY: d.y }).where(eq(siteDefects.id, d.id)).returning();
    await record(tx, ctx, { type: "defect.placed", entityType: "defect", entityId: row.id, payload: { siteId: row.siteId, planId: d.planId } });
    return row;
  });
}

async function checkPhoto(tx: Tx, documentId: string, siteId: string) {
  const [doc] = await tx.select({ siteId: documents.siteId }).from(documents).where(and(eq(documents.id, documentId), isNull(documents.deletedAt)));
  if (!doc || doc.siteId !== siteId) throw new AppError("Cette photo n'appartient pas à ce chantier", "invalid");
}

export async function createDefect(ctx: Ctx, input: z.input<typeof defectInput>) {
  guard(ctx, "documents.write");
  const data = parse(defectInput, input);
  return mutate(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "documents.write", data.siteId);
    if (data.documentId) await checkPhoto(tx, data.documentId, data.siteId);
    if (data.zoneId && !(await tx.select({ id: siteZones.id }).from(siteZones).where(and(eq(siteZones.id, data.zoneId), eq(siteZones.siteId, data.siteId), isNull(siteZones.deletedAt)))).length) throw notFound("Endroit");
    const [d] = await tx.insert(siteDefects).values({ ...data, companyId: ctx.companyId, source: ctx.actor === "ai" ? "ai" : "manual", createdBy: ctx.userId }).returning();
    await record(tx, ctx, { type: "defect.reported", entityType: "defect", entityId: d.id, payload: { siteId: d.siteId, title: d.title, severity: d.severity } });
    return d;
  });
}

const suggestion = defectInput.pick({ title: true, description: true, location: true, severity: true, x: true, y: true }).extend({
  kind: z.enum(DEFECT_KIND_KEYS).default("defect"),
  // Sans niveau donné, on ne laisse pas croire à une lecture sûre.
  confidence: z.enum(CONFIDENCE_KEYS).default("low"),
  reason: zOptText(1000),
});
export const suggestionsInput = z.array(suggestion).max(12);

/** Résultat d'un contrôle par l'IA : remplace les propositions non traitées de la photo, garde tout ce qu'une personne a déjà décidé. */
export async function saveSuggestions(ctx: Ctx, documentId: string, input: unknown) {
  guard(ctx, "documents.write");
  const list = parse(suggestionsInput, input);
  return mutate(ctx, async (tx) => {
    const [doc] = await tx.select().from(documents).where(and(eq(documents.id, documentId), isNull(documents.deletedAt))).for("update");
    if (!doc?.siteId) throw new AppError("Rattachez d'abord la photo à un chantier", "invalid");
    await assertSiteAccess(tx, ctx, "documents.write", doc.siteId);
    await tx.delete(siteDefects).where(and(eq(siteDefects.documentId, documentId), eq(siteDefects.status, "suggested")));
    if (list.length) await tx.insert(siteDefects).values(list.map((d) => ({ ...d, companyId: ctx.companyId, siteId: doc.siteId!, documentId, zoneId: doc.zoneId, status: "suggested", source: "ai", createdBy: ctx.userId })));
    await tx.update(documents).set({ inspectedAt: new Date() }).where(eq(documents.id, documentId));
    await record(tx, ctx, { type: list.length ? "defect.suggested" : "photo.inspected", entityType: "site", entityId: doc.siteId, payload: { documentId, count: list.length } });
    return { siteId: doc.siteId, count: list.length, defects: list };
  });
}

export const defectDecision = z.object({
  id: zId,
  /** confirm : proposition retenue ; dismiss : écartée ; fixed : repris ; verified : reprise contrôlée ; reopen : à refaire. */
  action: z.enum(["confirm", "dismiss", "fixed", "verified", "reopen"]),
  workerId: zId.nullish(),
  dueDate: zDate.nullish(),
});
const FROM: Record<z.infer<typeof defectDecision>["action"], string[]> = { confirm: ["suggested"], dismiss: ["suggested", "open"], fixed: ["open"], verified: ["fixed"], reopen: ["fixed", "verified"] };

export async function decideDefect(ctx: Ctx, input: z.input<typeof defectDecision>) {
  const d = parse(defectDecision, input);
  // Dire « c'est repris » est ouvert à l'équipe ; confirmer, écarter et vérifier reviennent au responsable.
  const perm = d.action === "fixed" ? "tasks.write" : "sites.write";
  guard(ctx, perm);
  const { row, withTask } = await mutate(ctx, async (tx) => {
    const [before] = await tx.select().from(siteDefects).where(eq(siteDefects.id, d.id)).for("update");
    if (!before) throw notFound("Défaut");
    await assertSiteAccess(tx, ctx, perm, before.siteId);
    if (!FROM[d.action].includes(before.status)) throw new AppError("Ce défaut a déjà changé d'état : actualisez la page", "conflict");
    const now = new Date();
    const set = {
      confirm: { status: "open", dueDate: d.dueDate ?? before.dueDate },
      dismiss: { status: "dismissed" },
      fixed: { status: "fixed", fixedAt: now },
      verified: { status: "verified", verifiedAt: now, verifiedBy: ctx.userId },
      reopen: { status: "open", fixedAt: null, verifiedAt: null, verifiedBy: null, taskId: null },
    }[d.action];
    const [row] = await tx.update(siteDefects).set(set).where(eq(siteDefects.id, d.id)).returning();
    await record(tx, ctx, { type: `defect.${{ confirm: "confirmed", dismiss: "dismissed", fixed: "fixed", verified: "verified", reopen: "reopened" }[d.action]}`, entityType: "defect", entityId: row.id, payload: { siteId: row.siteId, title: row.title, severity: row.severity } });
    return { row, withTask: d.action === "confirm" && !!(d.workerId || d.dueDate) && can(ctx, "tasks.write") };
  });
  return withTask ? planRepair(ctx, { id: row.id, workerId: d.workerId, dueDate: d.dueDate }) : row;
}

/** Crée la tâche de reprise dans le planning. Sa fin marque le défaut comme repris. */
export async function planRepair(ctx: Ctx, input: { id: string; workerId?: string | null; dueDate?: string | null }) {
  guard(ctx, "sites.write");
  const d = parse(z.object({ id: zId, workerId: zId.nullish(), dueDate: zDate.nullish() }), input);
  const defect = await read(ctx, async (tx) => {
    const [row] = await tx.select().from(siteDefects).where(eq(siteDefects.id, d.id));
    if (!row) throw notFound("Défaut");
    await assertSiteAccess(tx, ctx, "sites.write", row.siteId);
    return row;
  });
  if (defect.status !== "open") throw new AppError("Confirmez d'abord ce défaut", "conflict");
  if (defect.taskId) throw new AppError("Une tâche de reprise existe déjà", "conflict");
  const task = await createTask(ctx, {
    siteId: defect.siteId,
    title: `Reprise : ${defect.title}`,
    description: [defect.location, defect.description].filter(Boolean).join("\n") || null,
    priority: defect.severity,
    dueDate: d.dueDate ?? defect.dueDate,
    assigneeIds: d.workerId ? [d.workerId] : [],
  });
  return mutate(ctx, async (tx) => {
    const [row] = await tx.update(siteDefects).set({ taskId: task.id, dueDate: d.dueDate ?? defect.dueDate }).where(and(eq(siteDefects.id, d.id), or(isNull(siteDefects.taskId), eq(siteDefects.taskId, task.id)))).returning();
    if (!row) throw new AppError("Une tâche de reprise existe déjà", "conflict");
    return row;
  });
}

/** Compteurs pour la fiche chantier. */
export async function defectCounts(ctx: Ctx, siteId: string) {
  const rows = await listDefects(ctx, { siteId });
  const n = (s: string) => rows.filter((r) => r.status === s).length;
  return { suggested: n("suggested"), open: n("open"), fixed: n("fixed"), verified: n("verified") };
}

// ---------- Endroits suivis et comparaisons de photos ----------

export const zoneInput = z.object({ siteId: zId, name: zText(120), expected: zOptText(4000) });

export async function saveZone(ctx: Ctx, input: z.input<typeof zoneInput>, id?: string) {
  guard(ctx, "documents.write");
  const d = parse(zoneInput, input);
  return mutate(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "documents.write", d.siteId);
    const [z] = id
      ? await tx.update(siteZones).set({ name: d.name, expected: d.expected }).where(and(eq(siteZones.id, parse(zId, id)), eq(siteZones.siteId, d.siteId), isNull(siteZones.deletedAt))).returning()
      : await tx.insert(siteZones).values({ ...d, companyId: ctx.companyId, createdBy: ctx.userId }).returning();
    if (!z) throw notFound("Endroit");
    await record(tx, ctx, { type: id ? "zone.updated" : "zone.created", entityType: "site", entityId: d.siteId, payload: { zoneId: z.id, name: z.name } });
    return z;
  });
}

export async function deleteZone(ctx: Ctx, id: string) {
  guard(ctx, "sites.write");
  return mutate(ctx, async (tx) => {
    const [z] = await tx.select().from(siteZones).where(and(eq(siteZones.id, parse(zId, id)), isNull(siteZones.deletedAt)));
    if (!z) throw notFound("Endroit");
    await assertSiteAccess(tx, ctx, "sites.write", z.siteId);
    await tx.update(siteZones).set({ deletedAt: new Date() }).where(eq(siteZones.id, z.id));
    for (const t of [documents, tasks, siteDefects, installedEquipment, zoneMaterials, connectDevices, connectReadings, siteEvents]) await tx.update(t).set({ zoneId: null }).where(eq(t.zoneId, z.id));
    await record(tx, ctx, { type: "zone.deleted", entityType: "site", entityId: z.siteId, payload: { zoneId: z.id, name: z.name } });
  });
}

/** Range une ou plusieurs photos dans un endroit suivi, ou les en retire (zoneId vide). */
export async function setPhotoZone(ctx: Ctx, input: { siteId: string; photoIds: string[]; zoneId: string | null }) {
  guard(ctx, "documents.write");
  const d = parse(z.object({ siteId: zId, photoIds: z.array(zId).min(1, "Choisissez au moins une photo").max(60), zoneId: zId.nullable() }), input);
  return mutate(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "documents.write", d.siteId);
    if (d.zoneId) {
      const [z] = await tx.select({ id: siteZones.id }).from(siteZones).where(and(eq(siteZones.id, d.zoneId), eq(siteZones.siteId, d.siteId), isNull(siteZones.deletedAt)));
      if (!z) throw notFound("Endroit");
    }
    const scope = await visibleDocumentScope(tx, ctx);
    const rows = await tx.update(documents).set({ zoneId: d.zoneId }).where(and(inArray(documents.id, d.photoIds), eq(documents.siteId, d.siteId), inArray(documents.kind, ["photo", "video"]), scope)).returning({ id: documents.id });
    if (rows.length !== d.photoIds.length) throw notFound("Photo");
    await record(tx, ctx, { type: "zone.photos_set", entityType: "site", entityId: d.siteId, payload: { zoneId: d.zoneId, photos: d.photoIds } });
    return rows.length;
  });
}

const photoDate = sql<string>`coalesce(${documents.takenAt}, ${documents.createdAt})`;

/** Endroits suivis d'un chantier avec leurs photos, de la plus ancienne à la plus récente, et les dernières comparaisons. */
export async function siteZonesView(ctx: Ctx, siteId: string) {
  guard(ctx, "sites.read");
  requirePerm(ctx, "documents.read");
  return read(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "sites.read", siteId);
    const zones = await tx.select().from(siteZones).where(and(eq(siteZones.siteId, siteId), isNull(siteZones.deletedAt))).orderBy(asc(siteZones.name));
    const photos = await tx
      .select({ id: documents.id, name: documents.name, zoneId: documents.zoneId, takenAt: documents.takenAt, createdAt: documents.createdAt, description: documents.description, mimeType: documents.mimeType })
      .from(documents)
      .where(and(eq(documents.siteId, siteId), eq(documents.kind, "photo"), isNull(documents.annotatedFromId), await visibleDocumentScope(tx, ctx)))
      .orderBy(photoDate)
      .limit(500);
    const seen = new Set(photos.map((p) => p.id));
    const rows = ctx.role === "subcontractor" ? [] : await tx
      .select({ c: photoComparisons, zone: siteZones.name, author: users.name, reference: documents.name })
      .from(photoComparisons).leftJoin(siteZones, eq(siteZones.id, photoComparisons.zoneId)).leftJoin(users, eq(users.id, photoComparisons.createdBy)).leftJoin(documents, eq(documents.id, photoComparisons.referenceId))
      .where(eq(photoComparisons.siteId, siteId)).orderBy(desc(photoComparisons.createdAt)).limit(30);
    return {
      zones: zones.map((z) => ({ ...z, photos: photos.filter((p) => p.zoneId === z.id) })),
      loose: photos.filter((p) => !p.zoneId).reverse(),
      // Une comparaison dont la personne ne peut plus ouvrir une photo n'est pas montrée.
      comparisons: rows.filter((r) => r.c.photoIds.every((id) => seen.has(id))).map((r) => ({ ...r.c, zoneName: r.zone, author: r.author, referenceName: r.reference, photos: r.c.photoIds.map((id) => photos.find((p) => p.id === id)!) })),
    };
  });
}
export type ZonesView = Awaited<ReturnType<typeof siteZonesView>>;

/** Photos à comparer, dans l'ordre du temps, après contrôle d'accès. */
export async function photosToCompare(ctx: Ctx, input: { siteId: string; zoneId?: string | null; photoIds?: string[] }) {
  guard(ctx, "documents.write");
  const d = parse(z.object({ siteId: zId, zoneId: zId.nullish(), photoIds: z.array(zId).max(6, "Six photos au plus par comparaison").optional() }), input);
  return read(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "documents.write", d.siteId);
    const [zone] = d.zoneId ? await tx.select().from(siteZones).where(and(eq(siteZones.id, d.zoneId), eq(siteZones.siteId, d.siteId), isNull(siteZones.deletedAt))) : [];
    if (d.zoneId && !zone) throw notFound("Endroit");
    const all = await tx
      .select({ id: documents.id, name: documents.name, takenAt: documents.takenAt, createdAt: documents.createdAt, description: documents.description })
      .from(documents)
      .where(and(eq(documents.siteId, d.siteId), eq(documents.kind, "photo"), isNull(documents.annotatedFromId), inArray(documents.mimeType, ["image/jpeg", "image/png", "image/webp"]), await visibleDocumentScope(tx, ctx), d.photoIds?.length ? inArray(documents.id, d.photoIds) : d.zoneId ? eq(documents.zoneId, d.zoneId) : sql`false`))
      .orderBy(photoDate);
    if (d.photoIds?.length && all.length !== d.photoIds.length) throw notFound("Photo");
    // Trop de photos : la première, la dernière, et quatre réparties entre les deux.
    const keep = all.length <= 6 ? all : [0, 1, 2, 3, 4, 5].map((i) => all[Math.round((i * (all.length - 1)) / 5)]);
    return { zone: zone ?? null, photos: keep, skipped: all.length - keep.length };
  });
}

export async function saveComparison(ctx: Ctx, input: { siteId: string; zoneId: string | null; kind: "time" | "reference"; photoIds: string[]; referenceId?: string | null; instruction?: string | null; summary: string; unsure: string | null; points: ComparisonPoint[]; model?: string | null }) {
  guard(ctx, "documents.write");
  return mutate(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "documents.write", input.siteId);
    const [c] = await tx.insert(photoComparisons).values({ ...input, companyId: ctx.companyId, createdBy: ctx.userId }).returning();
    await record(tx, { ...ctx, actor: "ai", agent: "sites" }, { type: "photos.compared", entityType: "site", entityId: input.siteId, payload: { comparisonId: c.id, kind: c.kind, photos: c.photoIds, referenceId: c.referenceId, points: c.points.length } });
    return c;
  });
}

/** Une personne a relu la comparaison, ou en tire une réserve. */
export async function reviewComparison(ctx: Ctx, input: { id: string; point?: number | null }) {
  guard(ctx, "sites.write");
  const d = parse(z.object({ id: zId, point: z.number().int().min(0).max(50).nullish() }), input);
  return mutate(ctx, async (tx) => {
    const [c] = await tx.select().from(photoComparisons).where(eq(photoComparisons.id, d.id)).for("update");
    if (!c) throw notFound("Comparaison");
    await assertSiteAccess(tx, ctx, "sites.write", c.siteId);
    if (d.point == null) {
      await tx.update(photoComparisons).set({ reviewedBy: ctx.userId, reviewedAt: new Date() }).where(eq(photoComparisons.id, c.id));
      await record(tx, ctx, { type: "photos.comparison_reviewed", entityType: "site", entityId: c.siteId, payload: { comparisonId: c.id } });
      return { defectId: null };
    }
    const p = c.points[d.point];
    if (!p) throw notFound("Point");
    if (p.defectId) throw new AppError("Une réserve existe déjà pour ce point", "conflict");
    const [row] = await tx.insert(siteDefects).values({
      companyId: ctx.companyId, siteId: c.siteId, zoneId: c.zoneId, documentId: c.photoIds.at(-1), referenceId: c.referenceId, title: p.title.slice(0, 200), description: [p.detail, p.quote && `Demandé : « ${p.quote} »`].filter(Boolean).join("\n"), location: p.location?.slice(0, 200) ?? null,
      kind: p.kind === "missing" ? "missing" : c.kind === "reference" ? "mismatch" : "defect", confidence: p.confidence, status: "open", source: "ai", x: p.x ?? null, y: p.y ?? null, createdBy: ctx.userId,
    }).returning();
    await tx.update(photoComparisons).set({ points: c.points.map((x, i) => (i === d.point ? { ...x, defectId: row.id } : x)), reviewedBy: ctx.userId, reviewedAt: new Date() }).where(eq(photoComparisons.id, c.id));
    await record(tx, ctx, { type: "defect.reported", entityType: "defect", entityId: row.id, payload: { siteId: row.siteId, title: row.title, severity: row.severity, comparisonId: c.id } });
    return { defectId: row.id };
  });
}
