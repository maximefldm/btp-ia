import "server-only";
import { z } from "zod";
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { absences, siteAssignments, sites, taskAssignees, tasks, timeEntries, workers } from "../db/schema";
import { accessibleSiteIds, can, grantOf, redact, requirePerm, siteFilter, type Ctx } from "../permissions";
import { record } from "../events/record";
import { AppError, forbidden, notFound } from "../lib/errors";
import { mutate, parse, read, zDate, zEmail, zId, zOptText, zText, parsePartial } from "./_base";

export const workerInput = z.object({
  kind: z.enum(["employee", "subcontractor"]).default("employee"),
  firstName: zText(100),
  lastName: z.string().trim().max(100).default(""),
  companyName: zOptText(200),
  jobTitle: zOptText(120),
  trade: zOptText(120),
  skills: z.array(z.string().trim().min(1).max(60)).max(50).default([]),
  email: zEmail,
  phone: zOptText(40),
  hourlyCostCents: z.number().int().min(0).max(100000).nullish(),
  active: z.boolean().default(true),
  notes: zOptText(5000),
});
export type WorkerInput = z.input<typeof workerInput>;

const hideCost = (ctx: Ctx, w: typeof workers.$inferSelect) => redact(ctx, w, { "field.worker.cost": ["hourlyCostCents"] });
export const workerName = (w: { firstName: string; lastName: string }) => `${w.firstName} ${w.lastName}`.trim();

export async function listWorkers(ctx: Ctx, opts: { q?: string; kind?: string; activeOnly?: boolean } = {}) {
  requirePerm(ctx, "team.read");
  return read(ctx, async (tx) => {
    const q = opts.q?.trim();
    const rows = await tx
      .select()
      .from(workers)
      .where(
        and(
          isNull(workers.deletedAt),
          opts.kind ? eq(workers.kind, opts.kind) : undefined,
          opts.activeOnly ? eq(workers.active, true) : undefined,
          q ? or(ilike(workers.firstName, `%${q}%`), ilike(workers.lastName, `%${q}%`), ilike(workers.companyName, `%${q}%`), ilike(workers.trade, `%${q}%`)) : undefined,
        ),
      )
      .orderBy(asc(workers.firstName));
    return rows.map((w) => hideCost(ctx, w));
  });
}

/** Fiche intervenant : affectations, tâches, heures, absences. */
export async function getWorker(ctx: Ctx, id: string) {
  const self = ctx.workerId === id;
  if (!self) requirePerm(ctx, "team.read");
  return read(ctx, async (tx) => {
    const [w] = await tx.select().from(workers).where(and(eq(workers.id, id), isNull(workers.deletedAt)));
    if (!w) throw notFound("Intervenant");
    const mySites = can(ctx, "sites.read") ? await accessibleSiteIds(tx, ctx, "sites.read") : [];
    const seen = (siteId: string | null) => !!siteId && (mySites === null || mySites.includes(siteId));
    // Heures : les siennes, sinon celles que le droit « pointage » laisse voir (chantiers de son périmètre).
    const time = grantOf(ctx, "time.read");
    const timeSites = self ? null : time && time.scope !== "own" ? await accessibleSiteIds(tx, ctx, "time.read") : [];
    const [assignments, workerTasks, workerAbsences, entries] = await Promise.all([
      tx
        .select({ a: siteAssignments, site: { id: sites.id, name: sites.name, status: sites.status, startDate: sites.startDate, endDate: sites.endDate } })
        .from(siteAssignments)
        .innerJoin(sites, eq(sites.id, siteAssignments.siteId))
        .where(and(eq(siteAssignments.workerId, id), isNull(sites.deletedAt)))
        .orderBy(desc(sites.startDate)),
      tx
        .select({ t: tasks, siteName: sites.name })
        .from(taskAssignees)
        .innerJoin(tasks, eq(tasks.id, taskAssignees.taskId))
        .leftJoin(sites, eq(sites.id, tasks.siteId))
        .where(and(eq(taskAssignees.workerId, id), isNull(tasks.deletedAt), isNull(sites.deletedAt), sql`${tasks.status} not in ('validated','cancelled')`))
        .orderBy(asc(tasks.dueDate)),
      // Absences : la personne elle-même ou quelqu'un qui a le droit de les voir (nature et motif sont sensibles).
      self || can(ctx, "absences.read") ? tx.select().from(absences).where(eq(absences.workerId, id)).orderBy(desc(absences.startDate)).limit(50) : [],
      tx.select().from(timeEntries).where(and(eq(timeEntries.workerId, id), siteFilter(timeEntries.siteId, timeSites))).orderBy(desc(timeEntries.startedAt)).limit(50),
    ]);
    return { worker: hideCost(ctx, w), assignments: assignments.map((a) => ({ ...a, canOpenSite: seen(a.site.id) })), tasks: workerTasks, absences: workerAbsences, timeEntries: entries.map((t) => redact(ctx, t, { "field.worker.cost": ["hourlyCostCents"] })) };
  });
}

export async function createWorker(ctx: Ctx, input: WorkerInput) {
  requirePerm(ctx, "team.write");
  const data = parse(workerInput, input);
  if (!can(ctx, "field.worker.cost")) delete (data as Partial<typeof data>).hourlyCostCents;
  return mutate(ctx, async (tx) => {
    const [w] = await tx.insert(workers).values({ ...data, companyId: ctx.companyId }).returning();
    await record(tx, ctx, { type: "worker.created", entityType: "worker", entityId: w.id, payload: { name: workerName(w), kind: w.kind } });
    return hideCost(ctx, w);
  });
}

export async function updateWorker(ctx: Ctx, id: string, input: Partial<WorkerInput>) {
  requirePerm(ctx, "team.write");
  const data = parsePartial(workerInput, input);
  if (!can(ctx, "field.worker.cost")) delete data.hourlyCostCents;
  return mutate(ctx, async (tx) => {
    const [w] = await tx.update(workers).set({ ...data, version: sql`${workers.version} + 1` }).where(eq(workers.id, id)).returning();
    if (!w) throw notFound("Intervenant");
    await record(tx, ctx, { type: "worker.updated", entityType: "worker", entityId: id, payload: { changes: Object.keys(data) } });
    return hideCost(ctx, w);
  });
}

export async function deactivateWorker(ctx: Ctx, id: string) {
  requirePerm(ctx, "team.write");
  return mutate(ctx, async (tx) => {
    const [w] = await tx.update(workers).set({ active: false }).where(eq(workers.id, id)).returning();
    if (!w) throw notFound("Intervenant");
    await record(tx, ctx, { type: "worker.deactivated", entityType: "worker", entityId: id });
    return w;
  });
}

/** Recherche par prénom/nom pour l'IA (« Paul »). */
export async function findWorkers(ctx: Ctx, name: string) {
  const parts = name.trim().split(/\s+/);
  const all = await listWorkers(ctx, { q: parts[0], activeOnly: true });
  if (parts.length < 2) return all;
  const rest = parts.slice(1).join(" ").toLowerCase();
  const narrowed = all.filter((w) => w.lastName.toLowerCase().includes(rest) || (w.companyName ?? "").toLowerCase().includes(rest));
  return narrowed.length ? narrowed : all;
}

// ---------- Absences ----------

export const absenceInput = z.object({
  workerId: zId,
  type: z.enum(["absence", "leave", "sick", "training"]).default("absence"),
  startDate: zDate,
  endDate: zDate,
  reason: zOptText(500),
  status: z.enum(["requested", "approved", "rejected"]).default("approved"),
});

/**
 * Enregistre une absence et renvoie les chantiers et tâches impactés.
 * L'événement absence.created alimente alertes et automatisations.
 */
export async function createAbsence(ctx: Ctx, input: z.input<typeof absenceInput>) {
  const data = parse(absenceInput, input);
  const self = ctx.workerId === data.workerId;
  if (!self) requirePerm(ctx, "absences.write");
  if (self && !can(ctx, "absences.write")) data.status = "requested";
  // Donnée de santé : le motif d'un arrêt maladie n'est jamais enregistré, seules les dates servent au planning et à la paie.
  if (data.type === "sick") data.reason = null;
  if (data.endDate < data.startDate) throw new AppError("La date de fin précède la date de début");
  return mutate(ctx, async (tx) => {
    const [w] = await tx.select().from(workers).where(eq(workers.id, data.workerId));
    if (!w) throw notFound("Intervenant");
    const [a] = await tx.insert(absences).values({ ...data, companyId: ctx.companyId, createdBy: ctx.userId }).returning();
    const impacted = await impactOfAbsence(tx, data.workerId, data.startDate, data.endDate);
    await record(tx, ctx, {
      type: "absence.created",
      entityType: "absence",
      entityId: a.id,
      payload: { workerId: w.id, workerName: workerName(w), startDate: a.startDate, endDate: a.endDate, siteIds: [...new Set([...impacted.sites.map((s) => s.id), ...impacted.tasks.flatMap((t) => t.siteId ?? [])])], taskIds: impacted.tasks.map((t) => t.id) },
    });
    return { absence: a, worker: workerName(w), impacted };
  });
}

export async function impactOfAbsence(tx: Parameters<Parameters<typeof read>[1]>[0], workerId: string, start: string, end: string) {
  const impactedSites = await tx
    .selectDistinct({ id: sites.id, name: sites.name })
    .from(siteAssignments)
    .innerJoin(sites, eq(sites.id, siteAssignments.siteId))
    .where(
      and(
        eq(siteAssignments.workerId, workerId),
        isNull(sites.deletedAt),
        sql`${sites.status} in ('planned','in_progress','delayed')`,
        sql`coalesce(${siteAssignments.startDate}, ${sites.startDate}, '1900-01-01') <= ${end}`,
        sql`coalesce(${siteAssignments.endDate}, ${sites.endDate}, '2999-12-31') >= ${start}`,
      ),
    );
  const impactedTasks = await tx
    .select({ id: tasks.id, title: tasks.title, siteId: tasks.siteId, dueDate: tasks.dueDate })
    .from(taskAssignees)
    .innerJoin(tasks, eq(tasks.id, taskAssignees.taskId))
    .leftJoin(sites, eq(sites.id, tasks.siteId))
    .where(
      and(
        eq(taskAssignees.workerId, workerId),
        isNull(tasks.deletedAt),
        isNull(sites.deletedAt),
        sql`${tasks.status} in ('todo','in_progress','blocked')`,
        sql`coalesce(${tasks.startDate}, ${tasks.dueDate}) <= ${end}`,
        sql`coalesce(${tasks.dueDate}, ${tasks.startDate}) >= ${start}`,
      ),
    );
  return { sites: impactedSites, tasks: impactedTasks };
}

export async function listAbsences(ctx: Ctx, opts: { from?: string; to?: string; workerId?: string } = {}) {
  const g = requirePerm(ctx, "absences.read");
  return read(ctx, async (tx) => {
    const ownOnly = g.scope === "own";
    if (ownOnly && !ctx.workerId) return [];
    return tx
      .select({ a: absences, firstName: workers.firstName, lastName: workers.lastName })
      .from(absences)
      .innerJoin(workers, eq(workers.id, absences.workerId))
      .where(
        and(
          ownOnly ? eq(absences.workerId, ctx.workerId!) : opts.workerId ? eq(absences.workerId, opts.workerId) : undefined,
          opts.to ? sql`${absences.startDate} <= ${opts.to}` : undefined,
          opts.from ? sql`${absences.endDate} >= ${opts.from}` : undefined,
        ),
      )
      .orderBy(desc(absences.startDate))
      .limit(500);
  });
}

export async function deleteAbsence(ctx: Ctx, id: string) {
  requirePerm(ctx, "absences.write");
  return mutate(ctx, async (tx) => {
    const [a] = await tx.delete(absences).where(eq(absences.id, id)).returning();
    if (!a) throw notFound("Absence");
    await record(tx, ctx, { type: "absence.deleted", entityType: "absence", entityId: id, payload: { workerId: a.workerId } });
    return a;
  });
}

/** Disponibilités sur une période : libre, absent ou déjà affecté. */
export async function availability(ctx: Ctx, start: string, end: string, skill?: string) {
  requirePerm(ctx, "team.read");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) throw new AppError("Dates invalides");
  return read(ctx, async (tx) => {
    const all = await tx.select().from(workers).where(and(isNull(workers.deletedAt), eq(workers.active, true)));
    const filtered = skill ? all.filter((w) => [w.trade, w.jobTitle, ...w.skills].some((s) => s?.toLowerCase().includes(skill.toLowerCase()))) : all;
    if (!filtered.length) return [];
    const ids = filtered.map((w) => w.id);
    const abs = await tx.select().from(absences).where(and(inArray(absences.workerId, ids), sql`${absences.startDate} <= ${end}`, sql`${absences.endDate} >= ${start}`, sql`${absences.status} <> 'rejected'`));
    const busy = await tx
      .select({ workerId: siteAssignments.workerId, siteName: sites.name })
      .from(siteAssignments)
      .innerJoin(sites, eq(sites.id, siteAssignments.siteId))
      .where(
        and(
          inArray(siteAssignments.workerId, ids),
          isNull(sites.deletedAt),
          sql`${sites.status} in ('planned','in_progress','delayed')`,
          sql`coalesce(${siteAssignments.startDate}, ${sites.startDate}, '1900-01-01') <= ${end}`,
          sql`coalesce(${siteAssignments.endDate}, ${sites.endDate}, '2999-12-31') >= ${start}`,
        ),
      );
    return filtered.map((w) => {
      const a = abs.filter((x) => x.workerId === w.id);
      const b = busy.filter((x) => x.workerId === w.id);
      return {
        workerId: w.id,
        name: workerName(w),
        kind: w.kind,
        trade: w.trade,
        skills: w.skills,
        status: a.length ? "absent" : b.length ? "assigned" : "available",
        // Lu par l'IA : les dates suffisent, la nature de l'absence (maladie…) ne sort pas de l'application.
        absences: a.map((x) => `absent du ${x.startDate} au ${x.endDate}`),
        sites: b.map((x) => x.siteName),
      };
    });
  });
}

export function assertSelfOrPerm(ctx: Ctx, workerId: string, perm: Parameters<typeof requirePerm>[1]) {
  if (ctx.workerId === workerId) return;
  if (!can(ctx, perm)) throw forbidden();
}
