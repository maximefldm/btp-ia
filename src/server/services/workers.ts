import "server-only";
import { z } from "zod";
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { absences, invitations, memberships, pushSubscriptions, sessions, siteAssignments, sites, taskAssignees, tasks, timeEntries, users, workers } from "../db/schema";
import { accessibleSiteIds, can, grantOf, redact, requirePerm, siteFilter, type Ctx } from "../permissions";
import type { Tx } from "../db";
import { record } from "../events/record";
import { AppError, forbidden, notFound } from "../lib/errors";
import { storage } from "../lib/storage";
import { storePrivateFile, type FileInput } from "./documents";
import { pushWipe } from "./push";
import { assertAgency } from "./agencies";
import { dateFr } from "@/lib/format";
import { mutate, parse, read, zDate, zEmail, zId, zOptText, zText, parsePartial } from "./_base";

export const workerInput = z.object({
  kind: z.enum(["employee", "subcontractor"]).default("employee"),
  firstName: zText(100),
  lastName: z.string().trim().max(100).default(""),
  companyName: zOptText(200),
  jobTitle: zOptText(120),
  contract: z.enum(["cdi", "cdd", "apprentice", "temp", "intern"]).nullish(),
  trade: zOptText(120),
  skills: z.array(z.string().trim().min(1).max(60)).max(50).default([]),
  email: zEmail,
  phone: zOptText(40),
  hourlyCostCents: z.number().int().min(0).max(100000).nullish(),
  active: z.boolean().default(true),
  agencyId: zId.nullish(),
  notes: zOptText(5000),
});
export type WorkerInput = z.input<typeof workerInput>;

/** Fiche d'une personne selon qui la lit : coordonnées avec le droit de voir l'équipe, notes avec celui de la gérer. */
export function workerFor(ctx: Ctx, w: typeof workers.$inferSelect) {
  const seen = redact(ctx, w, { "field.worker.cost": ["hourlyCostCents"] });
  const contact = w.id === ctx.workerId || can(ctx, "team.read");
  return { ...seen, notes: can(ctx, "team.write") ? w.notes : null, email: contact ? w.email : null, phone: contact ? w.phone : null };
}
export const workerName = (w: { firstName: string; lastName: string }) => `${w.firstName} ${w.lastName}`.trim();

export async function listWorkers(ctx: Ctx, opts: { q?: string; kind?: string; activeOnly?: boolean; agencyId?: string } = {}) {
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
          opts.agencyId ? eq(workers.agencyId, opts.agencyId) : undefined,
          opts.activeOnly ? eq(workers.active, true) : undefined,
          q ? or(ilike(workers.firstName, `%${q}%`), ilike(workers.lastName, `%${q}%`), ilike(workers.companyName, `%${q}%`), ilike(workers.trade, `%${q}%`), ilike(workers.jobTitle, `%${q}%`), sql`${workers.skills}::text ilike ${`%${q}%`}`) : undefined,
        ),
      )
      .orderBy(asc(workers.firstName));
    return rows.map((w) => workerFor(ctx, w));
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
    return { worker: workerFor(ctx, w), assignments: assignments.map((a) => ({ ...a, canOpenSite: seen(a.site.id) })), tasks: workerTasks, absences: workerAbsences, timeEntries: entries.map((t) => redact(ctx, t, { "field.worker.cost": ["hourlyCostCents"] })) };
  });
}

export async function createWorker(ctx: Ctx, input: WorkerInput) {
  requirePerm(ctx, "team.write");
  const data = parse(workerInput, input);
  if (!can(ctx, "field.worker.cost")) delete (data as Partial<typeof data>).hourlyCostCents;
  return mutate(ctx, async (tx) => {
    await assertAgency(tx, data.agencyId);
    const [w] = await tx.insert(workers).values({ ...data, companyId: ctx.companyId }).returning();
    await record(tx, ctx, { type: "worker.created", entityType: "worker", entityId: w.id, payload: { name: workerName(w), kind: w.kind } });
    return workerFor(ctx, w);
  });
}

/**
 * Coupe tout de suite l'accès d'une personne : compte désactivé, invitations et notifications supprimées.
 * Pour revenir, il lui faut une nouvelle invitation.
 */
export async function cutAccess(tx: Tx, ctx: Ctx, membershipId: string) {
  const [m] = await tx.select({ role: memberships.role, status: memberships.status, userId: memberships.userId, email: users.email }).from(memberships).innerJoin(users, eq(users.id, memberships.userId)).where(and(eq(memberships.id, membershipId), eq(memberships.companyId, ctx.companyId)));
  if (!m) return;
  await tx.delete(invitations).where(and(eq(invitations.companyId, ctx.companyId), eq(invitations.email, m.email), isNull(invitations.acceptedAt)));
  if (m.status !== "active") return;
  if (m.userId === ctx.userId) throw new AppError("Vous ne pouvez pas couper votre propre accès", "conflict");
  if (m.role === "owner") throw forbidden("L'accès du patron ne se coupe pas ici");
  if (m.role === "admin" && ctx.role !== "owner") throw forbidden("Seul le patron peut couper l'accès d'un administrateur");
  await tx.update(memberships).set({ status: "disabled", updatedAt: new Date() }).where(eq(memberships.id, membershipId));
  await tx.delete(sessions).where(and(eq(sessions.companyId, ctx.companyId), eq(sessions.userId, m.userId)));
  const subs = await tx.delete(pushSubscriptions).where(and(eq(pushSubscriptions.companyId, ctx.companyId), eq(pushSubscriptions.userId, m.userId))).returning();
  pushWipe(subs); // ce que ses appareils gardaient pour le hors ligne disparaît aussi
  await record(tx, ctx, { type: "member.disabled", entityType: "membership", entityId: membershipId });
}

export async function updateWorker(ctx: Ctx, id: string, input: Partial<WorkerInput>) {
  requirePerm(ctx, "team.write");
  const data = parsePartial(workerInput, input);
  if (!can(ctx, "field.worker.cost")) delete data.hourlyCostCents;
  return mutate(ctx, async (tx) => {
    await assertAgency(tx, data.agencyId);
    const [w] = await tx.update(workers).set({ ...data, version: sql`${workers.version} + 1` }).where(eq(workers.id, id)).returning();
    if (!w) throw notFound("Intervenant");
    if (data.active === false) await tx.delete(invitations).where(and(eq(invitations.workerId, id), isNull(invitations.acceptedAt)));
    if (data.active === false && w.membershipId) await cutAccess(tx, ctx, w.membershipId);
    await record(tx, ctx, { type: "worker.updated", entityType: "worker", entityId: id, payload: { changes: Object.keys(data) } });
    return workerFor(ctx, w);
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

/** Dates inversées, ou une année tapée de travers : la durée le montre tout de suite. Un arrêt maladie peut durer trois ans. */
function checkPeriod(d: { type: string; startDate: string; endDate: string }) {
  const days = Math.round((Date.parse(d.endDate) - Date.parse(d.startDate)) / 86_400_000) + 1;
  if (days < 1) throw new AppError(`La fin (${dateFr(d.endDate)}) est avant le début (${dateFr(d.startDate)}). Vérifiez les deux dates.`, "invalid");
  if (days > (d.type === "sick" ? 1096 : 366)) throw new AppError(`Du ${dateFr(d.startDate)} au ${dateFr(d.endDate)}, cela fait ${days} jours d'absence. Vérifiez l'année.`, "invalid");
}

/** Corrige le type, les dates ou le motif. Une absence acceptée se corrige par un responsable, une demande en attente par la personne elle-même. */
export async function updateAbsence(ctx: Ctx, id: string, input: unknown) {
  const d = parse(absenceInput.pick({ type: true, startDate: true, endDate: true, reason: true }), input);
  if (d.type === "sick") d.reason = null;
  checkPeriod(d);
  requirePerm(ctx, "absences.read");
  return mutate(ctx, async (tx) => {
    const [cur] = await tx.select().from(absences).where(eq(absences.id, parse(zId, id))).for("update");
    const own = cur?.workerId === ctx.workerId;
    if (!cur || (!own && !can(ctx, "absences.write"))) throw notFound("Absence");
    if (cur.status === "rejected") throw new AppError("Cette demande a été refusée : faites-en une nouvelle", "conflict");
    if (own && cur.status !== "requested" && !isBoss(ctx)) throw forbidden("Votre absence est déjà validée : demandez à un responsable de la modifier");
    // Un arrêt maladie suit un autre chemin (justificatif, « vu ») : il ne se change pas en congé, ni l'inverse.
    if ((cur.type === "sick") !== (d.type === "sick")) throw new AppError("Un arrêt maladie s'enregistre à part : supprimez celle-ci et refaites-la", "invalid");
    const [w] = await tx.select().from(workers).where(eq(workers.id, cur.workerId));
    const [a] = await tx.update(absences).set({ type: d.type, startDate: d.startDate, endDate: d.endDate, reason: d.reason, updatedAt: new Date() }).where(eq(absences.id, cur.id)).returning();
    const impacted = await impactOfAbsence(tx, a.workerId, a.startDate, a.endDate);
    const payload = absencePayload(a, w, impacted);
    await record(tx, ctx, { type: "absence.updated", entityType: "absence", entityId: a.id, payload });
    // Les alertes de l'ancienne période s'effacent, celles de la nouvelle se créent.
    if (a.status === "approved") {
      await record(tx, ctx, { type: "absence.deleted", entityType: "absence", entityId: a.id, payload: { workerId: a.workerId }, audit: false });
      await record(tx, ctx, { type: "absence.created", entityType: "absence", entityId: a.id, payload, audit: false });
    }
    return { absence: a, impacted };
  });
}

/**
 * Enregistre une absence et renvoie les chantiers et tâches impactés.
 * L'événement absence.created alimente alertes et automatisations.
 */
export async function createAbsence(ctx: Ctx, input: z.input<typeof absenceInput>) {
  const data = parse(absenceInput, input);
  const self = ctx.workerId === data.workerId;
  if (!self) requirePerm(ctx, "absences.write");
  else if (!can(ctx, "absences.write")) requirePerm(ctx, "absences.read");
  // Sa propre absence passe par un responsable. Un arrêt maladie se déclare, il ne se demande pas.
  data.status = self && !isBoss(ctx) && data.type !== "sick" ? "requested" : "approved";
  // Donnée de santé : le motif d'un arrêt maladie n'est jamais enregistré, seules les dates servent au planning et à la paie.
  if (data.type === "sick") data.reason = null;
  checkPeriod(data);
  // Arrêt maladie : un responsable ne peut pas le refuser, mais il doit confirmer l'avoir vu. Saisi par un responsable, il l'est déjà.
  const seen = data.type === "sick" && (!self || isBoss(ctx)) ? { decidedBy: ctx.userId, decidedAt: new Date() } : {};
  return mutate(ctx, async (tx) => {
    const [w] = await tx.select().from(workers).where(and(eq(workers.id, data.workerId), isNull(workers.deletedAt)));
    if (!w) throw notFound("Intervenant");
    if (data.status === "requested") {
      const [same] = await tx
        .select({ id: absences.id })
        .from(absences)
        .where(and(eq(absences.workerId, data.workerId), sql`${absences.status} <> 'rejected'`, sql`${absences.startDate} <= ${data.endDate} and ${absences.endDate} >= ${data.startDate}`))
        .limit(1);
      if (same) throw new AppError("Vous avez déjà une absence ou une demande sur ces dates", "conflict");
    }
    const [a] = await tx.insert(absences).values({ ...data, ...seen, companyId: ctx.companyId, createdBy: ctx.userId }).returning();
    const impacted = await impactOfAbsence(tx, data.workerId, data.startDate, data.endDate);
    await record(tx, ctx, { type: a.status === "requested" ? "absence.requested" : "absence.created", entityType: "absence", entityId: a.id, payload: absencePayload(a, w, impacted) });
    if (a.type === "sick" && !a.decidedAt) await record(tx, ctx, { type: "absence.sick_declared", entityType: "absence", entityId: a.id, payload: absencePayload(a, w, impacted), audit: false });
    return { absence: a, worker: workerName(w), impacted };
  });
}

/** Patron et administrateur : personne ne valide leurs propres absences. */
const isBoss = (ctx: Ctx) => ctx.role === "owner" || ctx.role === "admin";

const absencePayload = (a: typeof absences.$inferSelect, w: typeof workers.$inferSelect, impacted: Awaited<ReturnType<typeof impactOfAbsence>>) => ({
  workerId: w.id,
  workerName: workerName(w),
  startDate: a.startDate,
  endDate: a.endDate,
  siteIds: [...new Set([...impacted.sites.map((s) => s.id), ...impacted.tasks.flatMap((t) => t.siteId ?? [])])],
  taskIds: impacted.tasks.map((t) => t.id),
});

/** Accepte ou refuse une demande. Acceptée, elle suit le même chemin qu'une absence saisie par un responsable (alerte, automatisations). */
export async function decideAbsence(ctx: Ctx, input: unknown) {
  requirePerm(ctx, "absences.write");
  const d = parse(z.object({ id: zId, approve: z.boolean(), note: zOptText(500) }), input);
  return mutate(ctx, async (tx) => {
    const [cur] = await tx.select().from(absences).where(eq(absences.id, d.id)).for("update");
    if (!cur) throw notFound("Absence");
    if (cur.status !== "requested") throw new AppError("Cette demande a déjà reçu une réponse", "conflict");
    if (cur.workerId === ctx.workerId && !isBoss(ctx)) throw forbidden("Votre demande doit être acceptée par un autre responsable");
    const [a] = await tx.update(absences).set({ status: d.approve ? "approved" : "rejected", decidedBy: ctx.userId, decidedAt: new Date(), decisionNote: d.note }).where(eq(absences.id, d.id)).returning();
    const [w] = await tx.select().from(workers).where(eq(workers.id, a.workerId));
    const payload = { ...absencePayload(a, w, await impactOfAbsence(tx, a.workerId, a.startDate, a.endDate)), note: d.note };
    await record(tx, ctx, { type: d.approve ? "absence.approved" : "absence.rejected", entityType: "absence", entityId: a.id, payload });
    if (d.approve) await record(tx, ctx, { type: "absence.created", entityType: "absence", entityId: a.id, payload, audit: false });
    return { absence: a, worker: workerName(w) };
  });
}

/** Seuls l'intéressé et les responsables des absences touchent à un arrêt maladie. */
async function loadSick(tx: Tx, ctx: Ctx, id: string) {
  const [a] = await tx.select().from(absences).where(eq(absences.id, parse(zId, id))).for("update");
  if (!a || (a.workerId !== ctx.workerId && !can(ctx, "absences.write"))) throw notFound("Absence");
  if (a.type !== "sick") throw new AppError("Un justificatif n'est demandé que pour un arrêt maladie", "invalid");
  return a;
}

/** « J'ai vu » : le responsable confirme avoir pris connaissance de l'arrêt. Il ne peut pas le refuser. */
export async function acknowledgeSick(ctx: Ctx, id: string) {
  requirePerm(ctx, "absences.write");
  return mutate(ctx, async (tx) => {
    const cur = await loadSick(tx, ctx, id);
    if (cur.workerId === ctx.workerId && !isBoss(ctx)) throw forbidden("Un autre responsable doit confirmer avoir vu votre arrêt");
    if (cur.decidedAt) throw new AppError("Cet arrêt est déjà marqué comme vu", "conflict");
    await tx.update(absences).set({ decidedBy: ctx.userId, decidedAt: new Date() }).where(eq(absences.id, cur.id));
    await record(tx, ctx, { type: "absence.acknowledged", entityType: "absence", entityId: cur.id, payload: { workerId: cur.workerId, startDate: cur.startDate, endDate: cur.endDate } });
  });
}

/** Justificatif joint par le salarié ou un responsable, ou reçu sur papier (sans fichier, responsable seulement). */
export async function addSickProof(ctx: Ctx, id: string, file: FileInput | null) {
  requirePerm(ctx, file ? "absences.read" : "absences.write");
  // Contrôle des droits avant d'accepter le fichier.
  await read(ctx, (tx) => loadSick(tx, ctx, id));
  const stored = file ? await storePrivateFile(ctx, file) : null;
  let old: string | null;
  try {
    old = await mutate(ctx, async (tx) => {
      const cur = await loadSick(tx, ctx, id);
      if (!file && cur.workerId === ctx.workerId && !isBoss(ctx)) throw forbidden("Un autre responsable doit confirmer la réception du papier");
      await tx.update(absences).set({ proofAt: new Date(), ...(stored ? { proofKey: stored.key, proofName: stored.name, proofMime: stored.mime } : {}) }).where(eq(absences.id, cur.id));
      const [w] = await tx.select().from(workers).where(eq(workers.id, cur.workerId));
      await record(tx, ctx, { type: "absence.proof_added", entityType: "absence", entityId: cur.id, payload: { workerId: w.id, workerName: workerName(w), startDate: cur.startDate, endDate: cur.endDate, paper: !file } });
      return stored ? cur.proofKey : null;
    });
  } catch (e) {
    if (stored) await storage().remove(stored.key).catch(() => undefined);
    throw e;
  }
  if (old) await storage().remove(old).catch(() => undefined);
}

export async function readSickProof(ctx: Ctx, id: string) {
  requirePerm(ctx, "absences.read");
  const a = await read(ctx, (tx) => loadSick(tx, ctx, id));
  if (!a.proofKey) throw notFound("Justificatif");
  return { name: a.proofName ?? "justificatif", mime: a.proofMime ?? "application/octet-stream", bytes: await storage().get(a.proofKey) };
}

/** Arrêts à voir ou sans justificatif, avec ce qu'ils touchent. */
export async function sickLeaves(ctx: Ctx) {
  requirePerm(ctx, "absences.write");
  return read(ctx, async (tx) => {
    const rows = await tx
      .select({ a: absences, w: workers })
      .from(absences)
      .innerJoin(workers, eq(workers.id, absences.workerId))
      .where(and(eq(absences.type, "sick"), sql`(${absences.decidedAt} is null or (${absences.proofAt} is null and ${absences.endDate} >= current_date - 30))`))
      .orderBy(sql`${absences.decidedAt} is not null`, absences.startDate)
      .limit(100);
    const out = [];
    for (const { a, w } of rows) out.push({ ...a, workerName: workerName(w), impacted: await impactOfAbsence(tx, a.workerId, a.startDate, a.endDate), own: a.workerId === ctx.workerId && !isBoss(ctx) });
    return out;
  });
}

/** Demandes en attente, avec ce qu'elles touchent : de quoi décider sans ouvrir le planning. */
export async function pendingAbsences(ctx: Ctx) {
  requirePerm(ctx, "absences.write");
  return read(ctx, async (tx) => {
    const rows = await tx
      .select({ a: absences, w: workers })
      .from(absences)
      .innerJoin(workers, eq(workers.id, absences.workerId))
      .where(eq(absences.status, "requested"))
      .orderBy(absences.startDate)
      .limit(100);
    const out = [];
    for (const { a, w } of rows) {
      const impacted = await impactOfAbsence(tx, a.workerId, a.startDate, a.endDate);
      const others = await tx
        .select({ firstName: workers.firstName, lastName: workers.lastName })
        .from(absences)
        .innerJoin(workers, eq(workers.id, absences.workerId))
        .where(and(eq(absences.status, "approved"), sql`${absences.workerId} <> ${a.workerId}`, sql`${absences.startDate} <= ${a.endDate} and ${absences.endDate} >= ${a.startDate}`));
      out.push({ ...a, workerName: workerName(w), impacted, alsoAbsent: [...new Set(others.map(workerName))], own: a.workerId === ctx.workerId && !isBoss(ctx) });
    }
    return out;
  });
}

export async function pendingAbsenceCount(ctx: Ctx) {
  if (!can(ctx, "absences.write")) return 0;
  return read(ctx, async (tx) => (await tx.select({ n: sql<number>`count(*)::int` }).from(absences).where(sql`${absences.status} = 'requested' or (${absences.type} = 'sick' and ${absences.decidedAt} is null)`))[0].n);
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
  requirePerm(ctx, "absences.read");
  return mutate(ctx, async (tx) => {
    const [cur] = await tx.select().from(absences).where(eq(absences.id, parse(zId, id))).for("update");
    if (!cur) throw notFound("Absence");
    // Chacun peut retirer sa demande tant qu'elle n'a pas reçu de réponse.
    if (!(cur.workerId === ctx.workerId && cur.status === "requested")) {
      requirePerm(ctx, "absences.write");
      if (cur.workerId === ctx.workerId && !isBoss(ctx)) throw forbidden("Votre absence est déjà validée : demandez à un autre responsable de l'annuler");
    }
    const [a] = await tx.delete(absences).where(eq(absences.id, cur.id)).returning();
    await record(tx, ctx, { type: "absence.deleted", entityType: "absence", entityId: id, payload: { workerId: a.workerId } });
    return a;
  }).then(async (a) => {
    if (a.proofKey) await storage().remove(a.proofKey).catch(() => undefined);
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

/** Affectations en cours sur la période, pour le planning : quelqu'un affecté à un chantier sans tâche n'y paraît plus libre. */
export async function assignmentsBetween(ctx: Ctx, from: string, to: string) {
  requirePerm(ctx, "team.read");
  return read(ctx, async (tx) => {
    const rows = await tx
      .select({ workerId: siteAssignments.workerId, siteId: sites.id, siteName: sites.name, a: siteAssignments.startDate, b: siteAssignments.endDate, sa: sites.startDate, sb: sites.endDate })
      .from(siteAssignments)
      .innerJoin(sites, eq(sites.id, siteAssignments.siteId))
      .where(and(isNull(sites.deletedAt), sql`${sites.status} in ('planned','in_progress','delayed')`, sql`coalesce(${siteAssignments.startDate}, ${sites.startDate}, '1900-01-01') <= ${to}`, sql`coalesce(${siteAssignments.endDate}, ${sites.endDate}, '2999-12-31') >= ${from}`));
    return rows.map((r) => ({ workerId: r.workerId, siteId: r.siteId, siteName: r.siteName, from: r.a ?? r.sa ?? "1900-01-01", to: r.b ?? r.sb ?? "2999-12-31" }));
  });
}
