import "server-only";
import { eq } from "drizzle-orm";
import { scheduledJobs } from "../db/schema";
import { requirePerm, type Ctx } from "../permissions";
import { record } from "../events/record";
import { AppError } from "../lib/errors";
import { mutate, read } from "./_base";
import { updateCompanySettings } from "./accounts";

/** Tâches programmées de l'entreprise : consultables, suspendables, heure du brief modifiable. */
export const JOBS = {
  daily_brief: { label: "Brief quotidien", description: "Résumé du jour envoyé au patron à l'heure choisie." },
  monitor: { label: "Surveillance", description: "Toutes les 15 minutes : retards, impayés, stocks, livraisons, budgets, dépenses inhabituelles, retards et dépassements prévisibles, défauts à reprendre." },
} as const;
export type JobKind = keyof typeof JOBS;

export async function listJobs(ctx: Ctx) {
  requirePerm(ctx, "ai.configure");
  const rows = await read(ctx, (tx) => tx.select().from(scheduledJobs).where(eq(scheduledJobs.companyId, ctx.companyId)));
  return (Object.keys(JOBS) as JobKind[]).map((kind) => {
    const r = rows.find((x) => x.kind === kind);
    return { kind, ...JOBS[kind], enabled: r?.enabled ?? true, lastRunAt: r?.lastRunAt ?? null, hour: kind === "daily_brief" ? (ctx.settings.dailyBriefHour ?? 7) : null };
  });
}

export async function setJob(ctx: Ctx, kind: string, enabled: boolean, hour?: number | null) {
  requirePerm(ctx, "ai.configure");
  if (!(kind in JOBS)) throw new AppError("Tâche inconnue");
  await mutate(ctx, async (tx) => {
    await tx.insert(scheduledJobs).values({ companyId: ctx.companyId, kind, enabled }).onConflictDoUpdate({ target: [scheduledJobs.companyId, scheduledJobs.kind], set: { enabled } });
    await record(tx, ctx, { type: enabled ? "job.enabled" : "job.suspended", entityType: "company", entityId: ctx.companyId, payload: { kind } });
  });
  if (kind === "daily_brief" && hour != null) await updateCompanySettings(ctx, { dailyBriefHour: Math.min(23, Math.max(0, Math.round(hour))) });
}
