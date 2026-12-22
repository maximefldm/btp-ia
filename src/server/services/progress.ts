import "server-only";
import { z } from "zod";
import { and, desc, eq } from "drizzle-orm";
import { progressEstimates, sites } from "../db/schema";
import { assertSiteAccess, can, requirePerm, type Ctx } from "../permissions";
import { record } from "../events/record";
import { AppError, notFound } from "../lib/errors";
import { updateSite } from "./sites";
import { setTaskStatus } from "./tasks";
import { mutate, parse, read, zId, zText } from "./_base";

/** Avancement estimé d'après les photos : une proposition, appliquée seulement après accord d'une personne. */
export const estimateInput = z.object({
  percent: z.number().int().min(0).max(100),
  summary: zText(2000),
  doneTasks: z.array(z.object({ taskId: zId, title: z.string(), reason: z.string().max(500) })).max(100),
  documentIds: z.array(zId).max(20),
});

export async function saveEstimate(ctx: Ctx, siteId: string, input: z.input<typeof estimateInput>) {
  requirePerm(ctx, "sites.write");
  const d = parse(estimateInput, input);
  return mutate(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "sites.write", siteId);
    const [s] = await tx.select({ progress: sites.progress }).from(sites).where(eq(sites.id, siteId)).for("update");
    if (!s) throw notFound("Chantier");
    // Une seule proposition en attente par chantier : la plus récente.
    await tx.update(progressEstimates).set({ status: "dismissed", decidedAt: new Date() }).where(and(eq(progressEstimates.siteId, siteId), eq(progressEstimates.status, "suggested")));
    const [e] = await tx.insert(progressEstimates).values({ ...d, companyId: ctx.companyId, siteId, previousPercent: s.progress, createdBy: ctx.userId }).returning();
    await record(tx, ctx, { type: "progress.suggested", entityType: "site", entityId: siteId, payload: { estimateId: e.id, percent: e.percent, from: s.progress } });
    return e;
  });
}

/** Dernière estimation du chantier, traitée ou non. */
export async function latestEstimate(ctx: Ctx, siteId: string) {
  requirePerm(ctx, "sites.write");
  return read(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "sites.write", siteId);
    const [e] = await tx.select().from(progressEstimates).where(eq(progressEstimates.siteId, siteId)).orderBy(desc(progressEstimates.createdAt)).limit(1);
    return e ?? null;
  });
}

export async function decideEstimate(ctx: Ctx, input: { id: string; apply: boolean; percent?: number; taskIds?: string[] }) {
  requirePerm(ctx, "sites.write");
  const d = parse(z.object({ id: zId, apply: z.boolean(), percent: z.number().int().min(0).max(100).optional(), taskIds: z.array(zId).max(100).default([]) }), input);
  const e = await mutate(ctx, async (tx) => {
    const [before] = await tx.select().from(progressEstimates).where(eq(progressEstimates.id, d.id)).for("update");
    if (!before) throw notFound("Estimation");
    await assertSiteAccess(tx, ctx, "sites.write", before.siteId);
    if (before.status !== "suggested") throw new AppError("Cette estimation a déjà été traitée", "conflict");
    if (d.taskIds.some((t) => !before.doneTasks.some((x) => x.taskId === t))) throw new AppError("Tâche hors de cette estimation", "invalid");
    if (d.apply && d.taskIds.length && !can(ctx, "tasks.write")) throw new AppError("Vous ne pouvez pas terminer de tâches", "forbidden");
    const percent = d.percent ?? before.percent;
    await tx.update(progressEstimates).set({ status: d.apply ? "applied" : "dismissed", percent, decidedBy: ctx.userId, decidedAt: new Date() }).where(eq(progressEstimates.id, d.id));
    await record(tx, ctx, { type: d.apply ? "progress.applied" : "progress.dismissed", entityType: "site", entityId: before.siteId, payload: { estimateId: d.id, percent } });
    return { ...before, percent };
  });
  const failed: string[] = [];
  if (d.apply) {
    // Les tâches d'abord : les terminer recalcule l'avancement, la valeur confirmée passe en dernier.
    for (const id of d.taskIds) await setTaskStatus(ctx, id, { status: "done" }).catch((err) => {
      if (!(err instanceof AppError)) throw err;
      failed.push(`${e.doneTasks.find((t) => t.taskId === id)?.title} (${err.message})`);
    });
    await updateSite(ctx, e.siteId, { progress: e.percent });
  }
  return { siteId: e.siteId, percent: e.percent, done: d.apply ? d.taskIds.length - failed.length : 0, failed };
}
