import "server-only";
import { z } from "zod";
import { and, asc, desc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { documents, siteDefects, sites, tasks } from "../db/schema";
import { accessibleSiteIds, assertSiteAccess, can, requirePerm, siteFilter, type Ctx } from "../permissions";
import { record } from "../events/record";
import { AppError, notFound } from "../lib/errors";
import type { Tx } from "../db";
import { createTask } from "./tasks";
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
    const [d] = await tx.insert(siteDefects).values({ ...data, companyId: ctx.companyId, source: ctx.actor === "ai" ? "ai" : "manual", createdBy: ctx.userId }).returning();
    await record(tx, ctx, { type: "defect.reported", entityType: "defect", entityId: d.id, payload: { siteId: d.siteId, title: d.title, severity: d.severity } });
    return d;
  });
}

const suggestion = defectInput.pick({ title: true, description: true, location: true, severity: true, x: true, y: true });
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
    if (list.length) await tx.insert(siteDefects).values(list.map((d) => ({ ...d, companyId: ctx.companyId, siteId: doc.siteId!, documentId, status: "suggested", source: "ai", createdBy: ctx.userId })));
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
