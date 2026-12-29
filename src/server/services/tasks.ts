import "server-only";
import { z } from "zod";
import { and, asc, desc, eq, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { auditLogs, documents, siteDefects, siteZones, sites, taskAssignees, taskComments, taskDependencies, tasks, users, workers, TASK_STATUSES } from "../db/schema";
import { accessibleSiteIds, assertSiteAccess, can, requirePerm, type Ctx } from "../permissions";
import { record } from "../events/record";
import { AppError, forbidden, notFound } from "../lib/errors";
import { assertRefs, mutate, parse, read, zDate, zId, zOptText, zText, parsePartial } from "./_base";
import { storeDocument, visibleDocumentScope, type FileInput } from "./documents";
import type { Tx } from "../db";
import { pushFollowers, spanOf, type Change, type PlanTask } from "@/lib/schedule";
import { looksOutdoor } from "@/lib/weather";

export const taskInput = z.object({
  siteId: zId.nullish(),
  parentId: zId.nullish(),
  zoneId: zId.nullish(),
  title: zText(300),
  description: zOptText(10000),
  priority: z.number().int().min(1).max(3).default(2),
  startDate: zDate.nullish(),
  dueDate: zDate.nullish(),
  estimatedHours: z.number().min(0).max(10000).nullish(),
  requiresValidation: z.boolean().default(false),
  outdoor: z.boolean().nullish(),
  requiresProof: z.boolean().default(false),
  leadWorkerId: zId.nullish(),
  assigneeIds: z.array(zId).max(50).default([]),
  dependsOnIds: z.array(zId).max(50).default([]),
});
export type TaskInput = z.input<typeof taskInput>;

export interface TaskFilter {
  siteId?: string;
  workerId?: string;
  from?: string;
  to?: string;
  status?: string[];
  mine?: boolean;
}

/** Tâches visibles : chantiers du périmètre, plus celles confiées à la personne. */
async function taskScope(tx: Tx, ctx: Ctx) {
  const ids = await accessibleSiteIds(tx, ctx, "tasks.read");
  if (ids === null) return undefined;
  const mine = ctx.workerId ? sql`${tasks.id} in (select task_id from task_assignees where worker_id = ${ctx.workerId})` : undefined;
  return or(ids.length ? inArray(tasks.siteId, ids) : sql`false`, mine);
}

/** Liste des tâches (planning global, par chantier, par salarié), bornée par le périmètre. */
export async function listTasks(ctx: Ctx, f: TaskFilter = {}) {
  requirePerm(ctx, "tasks.read");
  return read(ctx, async (tx) => {
    const workerId = f.mine ? ctx.workerId : f.workerId;
    if (f.mine && !workerId) return [];
    const rows = await tx
      .select({ t: tasks, siteName: sites.name })
      .from(tasks)
      .leftJoin(sites, eq(sites.id, tasks.siteId))
      .where(
        and(
          isNull(tasks.deletedAt),
          isNull(sites.deletedAt), // hors chantier, ou chantier non supprimé
          await taskScope(tx, ctx),
          f.siteId ? eq(tasks.siteId, f.siteId) : undefined,
          workerId ? sql`${tasks.id} in (select task_id from task_assignees where worker_id = ${workerId})` : undefined,
          f.status?.length ? inArray(tasks.status, f.status) : undefined,
          f.to ? sql`coalesce(${tasks.startDate}, ${tasks.dueDate}) <= ${f.to}` : undefined,
          f.from ? sql`coalesce(${tasks.dueDate}, ${tasks.startDate}) >= ${f.from}` : undefined,
        ),
      )
      .orderBy(asc(tasks.dueDate), asc(tasks.priority))
      .limit(1000);
    // Une tâche peut être confiée sur un chantier où la personne n'est pas affectée : le lien vers sa fiche serait refusé.
    const mySites = can(ctx, "sites.read") ? await accessibleSiteIds(tx, ctx, "sites.read") : [];
    const taskIds = rows.map((r) => r.t.id);
    const [assignees, deps] = taskIds.length
      ? await Promise.all([
          tx
            .select({ taskId: taskAssignees.taskId, workerId: workers.id, firstName: workers.firstName, lastName: workers.lastName })
            .from(taskAssignees)
            .innerJoin(workers, eq(workers.id, taskAssignees.workerId))
            .where(inArray(taskAssignees.taskId, taskIds)),
          tx.select().from(taskDependencies).where(inArray(taskDependencies.taskId, taskIds)),
        ])
      : [[], []];
    return rows.map((r) => ({
      ...r.t,
      siteName: r.siteName,
      canOpenSite: !!r.t.siteId && (mySites === null || mySites.includes(r.t.siteId)),
      assignees: assignees.filter((a) => a.taskId === r.t.id).map((a) => ({ id: a.workerId, name: `${a.firstName} ${a.lastName}`.trim() })),
      dependsOnIds: deps.filter((d) => d.taskId === r.t.id).map((d) => d.dependsOnId),
    }));
  });
}

async function loadTaskForWrite(tx: Tx, ctx: Ctx, id: string) {
  const [t] = await tx.select().from(tasks).where(and(eq(tasks.id, id), isNull(tasks.deletedAt))).for("update");
  if (!t) throw notFound("Tâche");
  const g = requirePerm(ctx, "tasks.write");
  if (g.scope !== "all") {
    const assigned = ctx.workerId
      ? (await tx.select().from(taskAssignees).where(and(eq(taskAssignees.taskId, id), eq(taskAssignees.workerId, ctx.workerId)))).length > 0
      : false;
    if (!assigned) {
      if (!t.siteId) throw forbidden();
      await assertSiteAccess(tx, ctx, "tasks.write", t.siteId);
    }
  }
  return t;
}

/** `lead` : undefined garde le responsable actuel s'il fait toujours partie de l'équipe. */
async function setAssignees(tx: Tx, ctx: Ctx, taskId: string, ids: string[], lead?: string | null) {
  if (lead && !ids.includes(lead)) ids = [...ids, lead];
  await tx.delete(taskAssignees).where(eq(taskAssignees.taskId, taskId));
  if (ids.length) {
    const found = await tx.select({ id: workers.id }).from(workers).where(inArray(workers.id, ids));
    if (found.length !== new Set(ids).size) throw notFound("Intervenant");
    await tx.insert(taskAssignees).values([...new Set(ids)].map((workerId) => ({ taskId, workerId, companyId: ctx.companyId })));
  }
  const keep = ids.length ? sql`case when ${inArray(tasks.leadWorkerId, ids)} then ${tasks.leadWorkerId} end` : null;
  await tx.update(tasks).set({ leadWorkerId: lead === undefined ? keep : lead }).where(eq(tasks.id, taskId));
}

async function setDependencies(tx: Tx, ctx: Ctx, taskId: string, ids: string[]) {
  if (ids.includes(taskId)) throw new AppError("Une tâche ne peut pas dépendre d'elle-même");
  await assertRefs(tx, tasks, ids, "Tâche précédente");
  await tx.delete(taskDependencies).where(eq(taskDependencies.taskId, taskId));
  if (!ids.length) return;
  // Détection de cycle : aucune des dépendances ne doit (transitivement) dépendre de cette tâche.
  const cyc = await tx.execute(sql`
    with recursive chain(id) as (
      select task_id from task_dependencies where depends_on_id = ${taskId}
      union select d.task_id from task_dependencies d join chain c on d.depends_on_id = c.id
    ) select 1 from chain where id in (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)}) limit 1`);
  if (cyc.rows.length) throw new AppError("Dépendance circulaire entre tâches");
  await tx.insert(taskDependencies).values([...new Set(ids)].map((dependsOnId) => ({ taskId, dependsOnId, companyId: ctx.companyId })));
}

async function checkZone(tx: Tx, zoneId: string, siteId?: string | null) {
  const [z] = siteId ? await tx.select({ id: siteZones.id }).from(siteZones).where(and(eq(siteZones.id, zoneId), eq(siteZones.siteId, siteId), isNull(siteZones.deletedAt))) : [];
  if (!z) throw notFound("Zone");
}

export async function createTask(ctx: Ctx, input: TaskInput) {
  const g = requirePerm(ctx, "tasks.write");
  const { assigneeIds, dependsOnIds, ...data } = parse(taskInput, input);
  if (data.startDate && data.dueDate && data.dueDate < data.startDate) throw new AppError("L'échéance précède la date de début");
  return mutate(ctx, async (tx) => {
    if (data.siteId) await assertSiteAccess(tx, ctx, "tasks.write", data.siteId);
    else if (g.scope !== "all") throw forbidden("Une tâche hors chantier nécessite un accès global");
    if (data.zoneId) await checkZone(tx, data.zoneId, data.siteId);
    await assertRefs(tx, tasks, [data.parentId], "Tâche principale");
    const [t] = await tx.insert(tasks).values({ ...data, companyId: ctx.companyId, createdBy: ctx.userId }).returning();
    await setAssignees(tx, ctx, t.id, assigneeIds, data.leadWorkerId ?? null);
    await setDependencies(tx, ctx, t.id, dependsOnIds);
    if (t.siteId) await refreshSiteProgress(tx, t.siteId, true);
    await record(tx, ctx, { type: "task.created", entityType: "task", entityId: t.id, payload: { title: t.title, siteId: t.siteId, assigneeIds, dueDate: t.dueDate } });
    return { ...t, assigneeIds };
  });
}

export async function updateTask(ctx: Ctx, id: string, input: Partial<TaskInput> & { expectedVersion?: number }) {
  const { expectedVersion, ...rest } = input;
  const { assigneeIds, dependsOnIds, leadWorkerId, ...data } = parsePartial(taskInput, rest);
  return mutate(ctx, async (tx) => {
    const before = await loadTaskForWrite(tx, ctx, id);
    if (expectedVersion !== undefined && expectedVersion !== before.version) throw new AppError("La tâche a été modifiée entre-temps", "conflict");
    if (data.siteId && data.siteId !== before.siteId) await assertSiteAccess(tx, ctx, "tasks.write", data.siteId);
    const start = data.startDate !== undefined ? data.startDate : before.startDate;
    const due = data.dueDate !== undefined ? data.dueDate : before.dueDate;
    if (start && due && due < start) throw new AppError("L'échéance précède la date de début");
    if (data.zoneId) await checkZone(tx, data.zoneId, data.siteId !== undefined ? data.siteId : before.siteId);
    // La zone appartient au chantier : elle ne suit pas une tâche déplacée ailleurs.
    else if (data.siteId !== undefined && data.siteId !== before.siteId) data.zoneId = null;
    if (data.parentId !== before.parentId) await assertRefs(tx, tasks, [data.parentId], "Tâche principale");
    const [t] = await tx.update(tasks).set({ ...data, ...((start !== before.startDate || due !== before.dueDate) && { skippedDays: [] }), version: before.version + 1 }).where(eq(tasks.id, id)).returning();
    if (data.siteId !== undefined || data.estimatedHours !== undefined) for (const s of new Set([before.siteId, t.siteId])) if (s) await refreshSiteProgress(tx, s, true);
    if (assigneeIds || leadWorkerId !== undefined) {
      const team = assigneeIds ?? (await tx.select({ id: taskAssignees.workerId }).from(taskAssignees).where(eq(taskAssignees.taskId, id))).map((a) => a.id);
      await setAssignees(tx, ctx, id, team, leadWorkerId);
    }
    if (dependsOnIds) await setDependencies(tx, ctx, id, dependsOnIds);
    const rescheduled = data.dueDate !== undefined && data.dueDate !== before.dueDate;
    // Une échéance repoussée repousse les tâches qui attendent celle-ci, quelle que soit la page (ou l'assistant) qui l'a changée.
    const pushed = (t.dueDate ?? t.startDate ?? "") > (before.dueDate ?? before.startDate ?? "") ? await pushNext(tx, ctx, t) : [];
    await record(tx, ctx, { type: rescheduled ? "task.rescheduled" : "task.updated", entityType: "task", entityId: id, payload: { changes: [...Object.keys(data), ...(assigneeIds || leadWorkerId !== undefined ? ["assigneeIds"] : []), ...(dependsOnIds ? ["dependsOnIds"] : [])], title: t.title, siteId: t.siteId, assigneeIds, ...(pushed.length && { pushed: pushed.map((p) => p.title) }) } });
    return { ...t, pushed };
  });
}

/** Ouvre le planning d'un chantier (ou des tâches hors chantier) sous la forme attendue par lib/schedule. */
export async function planTasks(tx: Tx, where: SQL | undefined): Promise<PlanTask[]> {
  const rows = await tx.select().from(tasks).where(and(isNull(tasks.deletedAt), where)).orderBy(asc(tasks.startDate), asc(tasks.sortOrder), asc(tasks.createdAt)).limit(3000);
  const ids = rows.map((r) => r.id);
  const deps = ids.length ? await tx.select().from(taskDependencies).where(inArray(taskDependencies.taskId, ids)) : [];
  const people = ids.length ? await tx.select({ taskId: taskAssignees.taskId, workerId: taskAssignees.workerId }).from(taskAssignees).where(inArray(taskAssignees.taskId, ids)) : [];
  return rows.map((t) => ({
    id: t.id, title: t.title, siteId: t.siteId, status: t.status, startDate: t.startDate, dueDate: t.dueDate,
    dependsOnIds: deps.filter((d) => d.taskId === t.id).map((d) => d.dependsOnId),
    assigneeIds: people.filter((p) => p.taskId === t.id).map((p) => p.workerId),
    outdoor: t.outdoor ?? looksOutdoor(t.title), skippedDays: t.skippedDays,
  }));
}

/** Enregistre de nouvelles dates (glissement, recalcul, annulation). */
export async function writeDates(tx: Tx, list: { id: string; startDate: string | null; dueDate: string | null; skippedDays?: string[] }[]) {
  for (const c of list) await tx.update(tasks).set({ startDate: c.startDate, dueDate: c.dueDate, skippedDays: c.skippedDays ?? [], version: sql`${tasks.version} + 1` }).where(eq(tasks.id, c.id));
}

/** Repousse, dans le même chantier, les tâches qui dépendent de celle-ci si elle finit maintenant trop tard. */
async function pushNext(tx: Tx, ctx: Ctx, t: typeof tasks.$inferSelect) {
  const at = spanOf(t);
  if (!t.siteId || !at) return [];
  const site = await assertSiteAccess(tx, ctx, "tasks.write", t.siteId).then(() => true, () => false);
  if (!site) return []; // tâche confiée hors de son périmètre : ses droits s'arrêtent à elle
  const all = await planTasks(tx, eq(tasks.siteId, t.siteId));
  const pushed = pushFollowers(all, { [t.id]: at });
  await writeDates(tx, pushed);
  return pushed;
}

export const taskStatusInput = z.object({ status: z.enum(TASK_STATUSES), blockedReason: zOptText(1000) });

/** Changement de statut : terminée, bloquée (avec raison), validée (permission dédiée). */
export async function setTaskStatus(ctx: Ctx, id: string, input: z.input<typeof taskStatusInput>) {
  const { status, blockedReason } = parse(taskStatusInput, input);
  return mutate(ctx, async (tx) => {
    const before = await loadTaskForWrite(tx, ctx, id);
    if (status === "validated") {
      requirePerm(ctx, "tasks.validate");
      if (before.siteId) await assertSiteAccess(tx, ctx, "tasks.validate", before.siteId);
    }
    if (status === "blocked" && !blockedReason) throw new AppError("Indiquez la raison du blocage");
    if (status === "done" || status === "in_progress") {
      const pending = await tx
        .select({ title: tasks.title })
        .from(taskDependencies)
        .innerJoin(tasks, eq(tasks.id, taskDependencies.dependsOnId))
        .where(and(eq(taskDependencies.taskId, id), sql`${tasks.status} not in ('done','validated','cancelled')`));
      if (pending.length && status === "done") throw new AppError(`Tâches préalables non terminées : ${pending.map((p) => p.title).join(", ")}`, "conflict");
    }
    if ((status === "done" || status === "validated") && before.requiresProof) {
      const [proof] = await tx.select({ id: documents.id }).from(documents).where(and(eq(documents.taskId, id), eq(documents.taskProof, true), isNull(documents.deletedAt))).limit(1);
      if (!proof) throw new AppError("Une preuve est demandée pour cette tâche : ajoutez une photo ou un document avant de la terminer", "conflict");
    }
    const [t] = await tx
      .update(tasks)
      .set({
        status,
        blockedReason: status === "blocked" ? blockedReason : null,
        completedAt: status === "done" ? new Date() : status === "validated" ? (before.completedAt ?? new Date()) : null,
        validatedAt: status === "validated" ? new Date() : before.validatedAt,
        validatedBy: status === "validated" ? ctx.userId : before.validatedBy,
        version: before.version + 1,
      })
      .where(eq(tasks.id, id))
      .returning();
    await record(tx, ctx, { type: `task.${status}`, entityType: "task", entityId: id, payload: { title: t.title, siteId: t.siteId, blockedReason } });
    if (t.siteId) await refreshSiteProgress(tx, t.siteId, ![status, before.status].some((s) => s === "done" || s === "validated"));
    // Tâche de reprise d'un défaut : terminée = défaut repris (à vérifier), rouverte = défaut de nouveau ouvert.
    const finished = status === "done" || status === "validated";
    await tx.update(siteDefects).set({ status: finished ? "fixed" : "open", fixedAt: finished ? new Date() : null }).where(and(eq(siteDefects.taskId, id), eq(siteDefects.status, finished ? "open" : "fixed")));
    return { ...t, previousStatus: before.status, previousReason: before.blockedReason };
  });
}

/** Avancement du chantier = part des tâches terminées (pondérée par heures estimées si renseignées), hors reprises de défauts.
 * `onlyIfStarted` : tant qu'aucune tâche n'est finie, un avancement saisi à la main n'est pas remis à zéro. */
export async function refreshSiteProgress(tx: Tx, siteId: string, onlyIfStarted = false) {
  const [r] = await tx
    .select({
      total: sql<number>`coalesce(sum(coalesce(${tasks.estimatedHours}, 1)), 0)::float`,
      done: sql<number>`coalesce(sum(case when ${tasks.status} in ('done','validated') then coalesce(${tasks.estimatedHours}, 1) else 0 end), 0)::float`,
    })
    .from(tasks)
    .where(and(eq(tasks.siteId, siteId), isNull(tasks.deletedAt), sql`${tasks.status} <> 'cancelled'`, sql`not exists (select 1 from site_defects f where f.task_id = tasks.id)`));
  if (r.total > 0 && (r.done > 0 || !onlyIfStarted)) await tx.update(sites).set({ progress: Math.round((r.done / r.total) * 100) }).where(eq(sites.id, siteId));
}

export async function deleteTask(ctx: Ctx, id: string) {
  return mutate(ctx, async (tx) => {
    const t = await loadTaskForWrite(tx, ctx, id);
    if (!can(ctx, "tasks.validate") && t.createdBy !== ctx.userId) throw forbidden("Seul le créateur ou un valideur peut supprimer cette tâche");
    await tx.update(tasks).set({ deletedAt: new Date() }).where(eq(tasks.id, id));
    if (t.siteId) await refreshSiteProgress(tx, t.siteId, true);
    await record(tx, ctx, { type: "task.deleted", entityType: "task", entityId: id, payload: { title: t.title, siteId: t.siteId } });
    return { ok: true, title: t.title };
  });
}

/**
 * Glisser-déposer du planning : décale la tâche de N jours (durée conservée) et/ou la passe d'un intervenant à un autre.
 * Renvoie un avertissement si le nouvel intervenant est absent sur la nouvelle période.
 */
export async function moveTask(ctx: Ctx, id: string, input: { shiftDays: number; fromWorkerId?: string | null; toWorkerId?: string | null }) {
  requirePerm(ctx, "tasks.write");
  const d = parse(z.object({ shiftDays: z.number().int().min(-366).max(366), fromWorkerId: zId.nullish(), toWorkerId: zId.nullish() }), input);
  const current = await read(ctx, async (tx) => {
    const [t] = await tx.select().from(tasks).where(eq(tasks.id, id));
    if (!t) throw notFound("Tâche");
    const a = await tx.select({ workerId: taskAssignees.workerId }).from(taskAssignees).where(eq(taskAssignees.taskId, id));
    return { t, assignees: a.map((x) => x.workerId) };
  });
  const shift = (s: string | null) => (s ? new Date(Date.parse(`${s}T12:00:00Z`) + d.shiftDays * 86_400_000).toISOString().slice(0, 10) : s);
  const patch: Partial<TaskInput> & { expectedVersion: number } = { expectedVersion: current.t.version };
  if (d.shiftDays) {
    patch.startDate = shift(current.t.startDate);
    patch.dueDate = shift(current.t.dueDate);
  }
  const from = d.fromWorkerId ?? null;
  const to = d.toWorkerId ?? null;
  if (from !== to) {
    const next = new Set(current.assignees);
    if (from) next.delete(from);
    if (to) next.add(to);
    patch.assigneeIds = [...next];
  }
  if (Object.keys(patch).length === 1) return { task: current.t, warning: null as string | null, pushed: [] as Change[] };
  const task = await updateTask(ctx, id, patch);
  let warning: string | null = null;
  if (to && (task.startDate || task.dueDate)) {
    const s = task.startDate ?? task.dueDate!;
    const e = task.dueDate ?? task.startDate!;
    const abs = await read(ctx, (tx) =>
      tx.execute(sql`select 1 from absences where worker_id = ${to} and status <> 'rejected' and start_date <= ${e} and end_date >= ${s} limit 1`),
    );
    if (abs.rows.length) warning = "Attention : l'intervenant est absent sur une partie de la période.";
  }
  return { task, warning, pushed: task.pushed };
}

// ---------- Fiche d'une tâche ----------

export async function getTask(ctx: Ctx, id: string) {
  requirePerm(ctx, "tasks.read");
  return read(ctx, async (tx) => {
    const [row] = await tx
      .select({ t: tasks, siteName: sites.name, createdByName: users.name })
      .from(tasks)
      .leftJoin(sites, eq(sites.id, tasks.siteId))
      .leftJoin(users, eq(users.id, tasks.createdBy))
      .where(and(eq(tasks.id, id), isNull(tasks.deletedAt), isNull(sites.deletedAt), await taskScope(tx, ctx)));
    if (!row) throw notFound("Tâche");
    const t = row.t;
    const mySites = can(ctx, "sites.read") ? await accessibleSiteIds(tx, ctx, "sites.read") : [];
    const link = (from: "taskId" | "dependsOnId", to: "taskId" | "dependsOnId") =>
      tx.select({ id: tasks.id, title: tasks.title, status: tasks.status, dueDate: tasks.dueDate }).from(taskDependencies).innerJoin(tasks, eq(tasks.id, taskDependencies[to])).where(and(eq(taskDependencies[from], id), isNull(tasks.deletedAt))).orderBy(asc(tasks.dueDate));
    const [assignees, before, after, comments, files, history, validator] = await Promise.all([
      tx.select({ id: workers.id, name: sql<string>`trim(${workers.firstName} || ' ' || ${workers.lastName})`, jobTitle: workers.jobTitle }).from(taskAssignees).innerJoin(workers, eq(workers.id, taskAssignees.workerId)).where(eq(taskAssignees.taskId, id)).orderBy(asc(workers.firstName)),
      link("taskId", "dependsOnId"),
      link("dependsOnId", "taskId"),
      tx.select({ id: taskComments.id, body: taskComments.body, createdAt: taskComments.createdAt, author: users.name, userId: taskComments.userId }).from(taskComments).leftJoin(users, eq(users.id, taskComments.userId)).where(eq(taskComments.taskId, id)).orderBy(asc(taskComments.createdAt)).limit(300),
      can(ctx, "documents.read")
        ? tx.select({ id: documents.id, name: documents.name, mimeType: documents.mimeType, proof: documents.taskProof, createdAt: documents.createdAt, author: users.name }).from(documents).leftJoin(users, eq(users.id, documents.uploadedBy)).where(and(eq(documents.taskId, id), isNull(documents.replacedAt), await visibleDocumentScope(tx, ctx))).orderBy(desc(documents.createdAt)).limit(100)
        : [],
      tx.select({ id: auditLogs.id, action: auditLogs.action, data: auditLogs.data, actor: auditLogs.actor, createdAt: auditLogs.createdAt, author: users.name }).from(auditLogs).leftJoin(users, eq(users.id, auditLogs.userId)).where(and(eq(auditLogs.companyId, ctx.companyId), eq(auditLogs.entityType, "task"), eq(auditLogs.entityId, id))).orderBy(desc(auditLogs.createdAt)).limit(60),
      t.validatedBy ? tx.select({ name: users.name }).from(users).where(eq(users.id, t.validatedBy)) : [],
    ]);
    const lead = assignees.find((a) => a.id === t.leadWorkerId) ?? (assignees.length === 1 ? assignees[0] : null);
    return {
      ...t,
      siteName: row.siteName,
      canOpenSite: !!t.siteId && (mySites === null || mySites.includes(t.siteId)),
      createdByName: row.createdByName,
      validatedByName: validator[0]?.name ?? null,
      lead,
      assignees,
      dependsOn: before,
      blocks: after,
      comments,
      files,
      history,
    };
  });
}

/** Lecture seule du droit de voir la tâche, avant un commentaire. */
async function loadVisibleTask(tx: Tx, ctx: Ctx, id: string) {
  const [t] = await tx.select().from(tasks).where(and(eq(tasks.id, id), isNull(tasks.deletedAt), await taskScope(tx, ctx)));
  if (!t) throw notFound("Tâche");
  return t;
}

export async function addTaskComment(ctx: Ctx, input: unknown) {
  requirePerm(ctx, "tasks.read");
  const d = parse(z.object({ taskId: zId, body: zText(4000) }), input);
  return mutate(ctx, async (tx) => {
    const t = await loadVisibleTask(tx, ctx, d.taskId);
    const [c] = await tx.insert(taskComments).values({ companyId: ctx.companyId, taskId: t.id, userId: ctx.userId, body: d.body }).returning();
    await record(tx, ctx, { type: "task.commented", entityType: "task", entityId: t.id, payload: { title: t.title, siteId: t.siteId, preview: d.body.slice(0, 200) } });
    return c;
  });
}

/** Renvoi au travail d'une tâche terminée, avec la raison (la tâche garde ses preuves). */
export async function returnTask(ctx: Ctx, input: unknown) {
  requirePerm(ctx, "tasks.validate");
  const d = parse(z.object({ taskId: zId, body: zText(4000) }), input);
  const t = await read(ctx, (tx) => loadVisibleTask(tx, ctx, d.taskId));
  if (t.status !== "done" && t.status !== "validated") throw new AppError("Cette tâche n'est pas terminée", "conflict");
  if (t.siteId) await read(ctx, (tx) => assertSiteAccess(tx, ctx, "tasks.validate", t.siteId!));
  await setTaskStatus(ctx, t.id, { status: "in_progress" });
  await addTaskComment(ctx, { taskId: t.id, body: `À reprendre : ${d.body}` });
}

/** Photo ou document joint à une tâche ; `proof` = preuve que le travail est fait. */
export async function attachToTask(ctx: Ctx, input: unknown, files: FileInput[]) {
  requirePerm(ctx, "documents.write");
  const d = parse(z.object({ taskId: zId, proof: z.boolean().default(false), description: zOptText(2000) }), input);
  return mutate(ctx, async (tx) => {
    const t = await loadTaskForWrite(tx, ctx, d.taskId);
    const visibility = ctx.role === "subcontractor" ? ("shared" as const) : ("internal" as const);
    for (const f of files) {
      await storeDocument(tx, ctx, { siteId: t.siteId, folderId: null, clientId: null, visibility, description: d.description }, f, { taskId: t.id, taskProof: d.proof });
    }
    await record(tx, ctx, { type: d.proof ? "task.proof_added" : "task.file_added", entityType: "task", entityId: t.id, payload: { title: t.title, siteId: t.siteId, count: files.length } });
    return { count: files.length };
  });
}
