import "server-only";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { absences, expenses, quotes, siteAssignments, sites, taskAssignees, taskDependencies, tasks, timeEntries, workers } from "../db/schema";
import { accessibleSiteIds, assertSiteAccess, can, requirePerm, type Ctx } from "../permissions";
import { record } from "../events/record";
import { AppError, notFound } from "../lib/errors";
import type { Tx } from "../db";
import { addDays, endAfter, nextWorkday, workdays } from "@/lib/workdays";
import { placeAround } from "@/lib/schedule";
import { moveTask, planTasks } from "./tasks";
import { weatherFor } from "./planning";
import { mutate, read, today } from "./_base";

/** Journée de travail de référence : 35 h sur 5 jours. */
const DAY_HOURS = 7;

// ---------- Retards et dépassements prévisibles ----------

export interface SiteForecast {
  siteId: string;
  name: string;
  progress: number;
  /** Avancement attendu aujourd'hui, d'après les tâches datées ou, à défaut, le temps écoulé. */
  expectedProgress: number;
  basis: "tasks" | "time";
  endDate: string;
  projectedEnd: string | null;
  /** Jours ouvrés de retard prévus au rythme actuel. */
  lateDays: number;
  spentCents: number;
  budgetCents: number | null;
  projectedCostCents: number | null;
  risk: "ok" | "late" | "cost" | "both";
}

/**
 * Prolonge le rythme constaté : à 30 % d'avancement après 15 jours ouvrés, le chantier en prendrait 50.
 * Rien n'est annoncé trop tôt (moins de 3 jours ouvrés ou de 10 % d'avancement pour la date, 20 % pour le coût),
 * sauf si rien n'a avancé alors qu'un quart du délai est passé.
 */
export async function forecastSites(tx: Tx, companyId: string, siteIds?: string[] | null): Promise<SiteForecast[]> {
  if (siteIds && !siteIds.length) return [];
  const now = today();
  // Sous-requêtes : « sites.id » écrit en toutes lettres, sinon Drizzle le réduit à « id » (celui de la sous-requête).
  const list = await tx
    .select({
      id: sites.id,
      name: sites.name,
      startDate: sites.startDate,
      endDate: sites.endDate,
      progress: sites.progress,
      budgetCents: sites.budgetCents,
      quotedCostCents: sql<number>`(select coalesce(sum(q.estimated_cost_cents), 0) from ${quotes} q where q.site_id = sites.id and q.status = 'accepted' and q.deleted_at is null)::float`,
      spentCents: sql<number>`((select coalesce(sum(e.amount_ht_cents), 0) from ${expenses} e where e.site_id = sites.id)
        + (select coalesce(sum(greatest(extract(epoch from (t.ended_at - t.started_at)) / 3600 - t.break_minutes / 60.0, 0) * coalesce(t.hourly_cost_cents, 0)), 0) from ${timeEntries} t where t.site_id = sites.id and t.status <> 'rejected'))::float`,
      taskWeight: sql<number>`(select coalesce(sum(coalesce(k.estimated_hours, 1)), 0) from ${tasks} k where k.site_id = sites.id and k.deleted_at is null and k.status <> 'cancelled' and k.due_date is not null)::float`,
      dueWeight: sql<number>`(select coalesce(sum(coalesce(k.estimated_hours, 1)), 0) from ${tasks} k where k.site_id = sites.id and k.deleted_at is null and k.status <> 'cancelled' and k.due_date < current_date)::float`,
      dated: sql<number>`(select count(*) from ${tasks} k where k.site_id = sites.id and k.deleted_at is null and k.status <> 'cancelled' and k.due_date is not null)::int`,
      undated: sql<number>`(select count(*) from ${tasks} k where k.site_id = sites.id and k.deleted_at is null and k.status <> 'cancelled' and k.due_date is null)::int`,
    })
    .from(sites)
    .where(and(eq(sites.companyId, companyId), isNull(sites.deletedAt), siteIds ? inArray(sites.id, siteIds) : undefined, sql`${sites.status} in ('in_progress','delayed') and ${sites.startDate} <= current_date and ${sites.endDate} is not null`));

  return list.map((s) => {
    const start = s.startDate!;
    const end = s.endDate!;
    const total = Math.max(workdays(start, end).length, 1);
    const elapsed = workdays(start, addDays(now, -1)).length;
    const useTasks = s.dated >= 3 && s.undated === 0;
    const expected = useTasks ? (s.dueWeight / s.taskWeight) * 100 : Math.min(elapsed / total, 1) * 100;
    const measurable = elapsed >= 3 && s.progress >= 10;
    let projectedEnd: string | null = null;
    let lateDays = 0;
    // Date déjà dépassée : le retard est constaté ailleurs (alerte « en retard »).
    if (end >= now && s.progress < 100) {
      if (measurable) {
        projectedEnd = endAfter(nextWorkday(start), Math.min(Math.ceil(elapsed / (s.progress / 100)), 1000));
        // En avance sur les tâches datées : le rythme moyen ne suffit pas à annoncer un retard.
        if (projectedEnd > end && !(useTasks && s.progress >= expected)) lateDays = workdays(addDays(end, 1), projectedEnd).length;
        else if (projectedEnd > end) projectedEnd = end;
      } else if (elapsed >= 3 && s.progress < 10 && elapsed / total >= 0.25) {
        lateDays = elapsed; // presque rien de fait : au moins le temps déjà passé
        projectedEnd = endAfter(nextWorkday(addDays(end, 1)), elapsed);
      }
    }
    const budget = s.budgetCents || Math.round(s.quotedCostCents) || null;
    const spent = Math.round(s.spentCents);
    const projectedCost = s.progress >= 20 && spent > 0 ? Math.round(spent / (s.progress / 100)) : null;
    const late = lateDays >= 3 && lateDays >= total * 0.1;
    const cost = !!budget && !!projectedCost && projectedCost > budget * 1.1;
    return {
      siteId: s.id,
      name: s.name,
      progress: s.progress,
      expectedProgress: Math.round(expected),
      basis: useTasks ? "tasks" : "time",
      endDate: end,
      projectedEnd,
      lateDays,
      spentCents: spent,
      budgetCents: budget,
      projectedCostCents: projectedCost,
      risk: late && cost ? "both" : late ? "late" : cost ? "cost" : "ok",
    };
  });
}

/** Prévisions visibles par l'utilisateur : chantiers de son périmètre, montants seulement s'il y a droit. */
export async function siteForecasts(ctx: Ctx, siteId?: string) {
  requirePerm(ctx, "sites.read");
  if (ctx.role === "client" || ctx.role === "subcontractor") return [];
  const showMoney = can(ctx, "field.site.budget") && can(ctx, "finance.read");
  return read(ctx, async (tx) => {
    if (siteId) await assertSiteAccess(tx, ctx, "sites.read", siteId);
    const rows = await forecastSites(tx, ctx.companyId, siteId ? [siteId] : await accessibleSiteIds(tx, ctx, "sites.read"));
    return showMoney
      ? rows
      : rows.map((r) => ({ ...r, spentCents: 0, budgetCents: null, projectedCostCents: null, risk: r.risk === "both" ? ("late" as const) : r.risk === "cost" ? ("ok" as const) : r.risk }));
  });
}

// ---------- Charge des équipes ----------

export interface TeamLoadWeek { from: string; to: string; plannedHours: number; capacityHours: number; rate: number | null; sites: string[] }

/**
 * Charge par personne et par semaine : heures estimées des tâches réparties sur leurs jours ouvrés
 * (7 h par jour sans estimation, partagées entre les personnes affectées). Un jour sans tâche mais couvert par une
 * affectation à un chantier compte comme une journée pleine. Capacité = 7 h par jour ouvré, absences déduites.
 */
export async function teamLoad(ctx: Ctx, from: string, weeks = 6) {
  requirePerm(ctx, "team.read");
  return read(ctx, async (tx) => {
    const { people, siteIds, off, work, assigned, perDay, ranges } = await loadRows(tx, ctx, from, weeks);
    // Chantier hors du périmètre de l'utilisateur : la charge compte, le nom reste masqué.
    const siteName = (id: string | null, name: string | null) => (!id || !name ? null : siteIds === null || siteIds.includes(id) ? name : "Autre chantier");
    return people.map((p) => {
      const mine = work.filter((t) => t.workerId === p.id);
      const on = assigned.filter((a) => a.workerId === p.id);
      const away = off.filter((a) => a.workerId === p.id);
      const load: TeamLoadWeek[] = ranges.map((r) => {
        const where = new Set([...mine, ...on].filter((x) => x.start <= r.to && x.end >= r.from && workdays(r.from, r.to).some((day) => x.start <= day && x.end >= day)).map((x) => siteName(x.siteId, x.siteName)).filter((n): n is string => !!n));
        return { ...r, ...weekLoad(r, mine, on, away, perDay), sites: [...where] };
      });
      return { workerId: p.id, name: `${p.firstName} ${p.lastName}`.trim(), trade: p.trade, kind: p.kind, weeks: load };
    });
  });
}

type Span = { start: string; end: string };
type Work = Span & { id: string; siteId: string | null };
function weekLoad(r: { from: string; to: string }, mine: Work[], on: Span[], away: { startDate: string; endDate: string }[], perDay: Map<string, number>) {
  let planned = 0, capacity = 0;
  for (const day of workdays(r.from, r.to)) {
    const here = (x: Span) => x.start <= day && x.end >= day;
    const tasksToday = mine.filter(here);
    planned += tasksToday.length ? tasksToday.reduce((s, t) => s + perDay.get(t.id)!, 0) : on.some(here) ? DAY_HOURS : 0;
    if (!away.some((a) => a.startDate <= day && a.endDate >= day)) capacity += DAY_HOURS;
  }
  return { plannedHours: Math.round(planned * 10) / 10, capacityHours: capacity, rate: capacity ? Math.round((planned / capacity) * 100) : null };
}

async function loadRows(tx: Tx, ctx: Ctx, from: string, weeks: number) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) throw new AppError("Date invalide");
  const n = Math.min(Math.max(weeks, 1), 12);
  const ranges = Array.from({ length: n }, (_, i) => ({ from: addDays(from, i * 7), to: addDays(from, i * 7 + 6) }));
  const to = ranges[n - 1].to;
  const people = await tx.select().from(workers).where(and(isNull(workers.deletedAt), eq(workers.active, true))).orderBy(asc(workers.lastName), asc(workers.firstName));
  const ids = people.map((p) => p.id);
  const siteIds = await accessibleSiteIds(tx, ctx, "sites.read");
  const [off, work, assigned] = await Promise.all([
    tx.select().from(absences).where(and(inArray(absences.workerId, ids), eq(absences.status, "approved"), sql`${absences.startDate} <= ${to} and ${absences.endDate} >= ${from}`)),
    tx
      .select({ id: tasks.id, workerId: taskAssignees.workerId, start: sql<string>`coalesce(${tasks.startDate}, ${tasks.dueDate})::text`, end: sql<string>`coalesce(${tasks.dueDate}, ${tasks.startDate})::text`, hours: tasks.estimatedHours, title: tasks.title, status: tasks.status, siteId: tasks.siteId, siteName: sites.name, people: sql<number>`(select count(*) from task_assignees x where x.task_id = ${tasks.id})::int` })
      .from(taskAssignees)
      .innerJoin(tasks, eq(tasks.id, taskAssignees.taskId))
      .leftJoin(sites, eq(sites.id, tasks.siteId))
      .where(and(inArray(taskAssignees.workerId, ids), isNull(tasks.deletedAt), isNull(sites.deletedAt), sql`${tasks.status} not in ('done','validated','cancelled') and coalesce(${tasks.startDate}, ${tasks.dueDate}) <= ${to} and coalesce(${tasks.dueDate}, ${tasks.startDate}) >= ${from}`)),
    tx
      .select({ workerId: siteAssignments.workerId, siteId: sites.id, siteName: sites.name, start: sql<string>`coalesce(${siteAssignments.startDate}, ${sites.startDate})::text`, end: sql<string>`coalesce(${siteAssignments.endDate}, ${sites.endDate}, ${siteAssignments.startDate}, ${sites.startDate})::text` })
      .from(siteAssignments)
      .innerJoin(sites, eq(sites.id, siteAssignments.siteId))
      .where(and(inArray(siteAssignments.workerId, ids), isNull(sites.deletedAt), sql`${sites.status} in ('planned','in_progress','delayed') and coalesce(${siteAssignments.startDate}, ${sites.startDate}) <= ${to} and coalesce(${siteAssignments.endDate}, ${sites.endDate}, ${siteAssignments.startDate}, ${sites.startDate}) >= ${from}`)),
  ]);
  const perDay = new Map(work.map((t) => [t.id, (t.hours != null ? t.hours / Math.max(workdays(t.start, t.end).length, 1) : DAY_HOURS) / Math.max(t.people, 1)]));
  return { people, siteIds, off, work, assigned, perDay, ranges };
}

// ---------- Rééquilibrage ----------

export interface TeamMove {
  taskId: string;
  title: string;
  siteName: string | null;
  start: string;
  end: string;
  from: { id: string; name: string };
  to: { id: string; name: string };
  reason: string;
  /** Charge de la semaine la plus tendue, avant et après, pour chacun. null : absence. */
  before: number | null;
  after: number | null;
  receiverAfter: number;
}
export interface TeamBalance { moves: TeamMove[]; unsolved: { name: string; week: string; reason: string }[] }

const FULL = 100;
const OVER = 110;
const words = (list: (string | null)[]) => list.flatMap((x) => (x ?? "").split(/[,;/+]/)).map((x) => x.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim()).filter(Boolean);

/**
 * Propose de confier des tâches pas encore commencées à une personne du même métier, présente et moins chargée.
 * Rien n'est modifié ici. Dates des tâches inchangées ; à charge égale, on préfère quelqu'un qui est déjà sur ce chantier.
 */
export async function suggestTeamMoves(ctx: Ctx, from: string, weeks = 6): Promise<TeamBalance> {
  requirePerm(ctx, "team.read");
  requirePerm(ctx, "tasks.write");
  return read(ctx, async (tx) => {
    const { people, off, work, assigned, perDay, ranges } = await loadRows(tx, ctx, from, weeks);
    const writable = await accessibleSiteIds(tx, ctx, "tasks.write");
    const state = work.map((t) => ({ ...t }));
    const name = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`.trim();
    const away = (id: string) => off.filter((a) => a.workerId === id);
    const load = (id: string, r: (typeof ranges)[number]) => weekLoad(r, state.filter((t) => t.workerId === id), assigned.filter((a) => a.workerId === id), away(id), perDay);
    const absentDuring = (id: string, t: Span) => workdays(t.start, t.end).some((day) => away(id).some((a) => a.startDate <= day && a.endDate >= day));
    const sameTrade = (a: (typeof people)[number], b: (typeof people)[number]) => {
      const need = words([a.trade]), has = words([b.trade, ...b.skills]);
      return need.length > 0 && need.some((n) => has.includes(n));
    };
    const moves: TeamMove[] = [];
    const unsolved: TeamBalance["unsolved"] = [];
    const problem = (id: string, r: (typeof ranges)[number]) => {
      const l = load(id, r);
      const missing = state.find((t) => t.workerId === id && t.start <= r.to && t.end >= r.from && absentDuring(id, t));
      return missing ? "absent" : l.rate != null && l.rate > OVER ? "over" : null;
    };
    for (const r of ranges) for (const p of people) {
      let kind = problem(p.id, r);
      while (kind && moves.length < 30) {
        const candidates = state
          .filter((t) => t.workerId === p.id && t.status === "todo" && t.start <= r.to && t.end >= r.from && (writable === null || (t.siteId && writable.includes(t.siteId))) && (kind === "over" || absentDuring(p.id, t)))
          // Une tâche déjà déplacée ne repart pas ailleurs.
          .filter((t) => !moves.some((m) => m.taskId === t.id));
        const options = candidates.flatMap((t) =>
          people
            .filter((q) => q.id !== p.id && sameTrade(p, q) && !absentDuring(q.id, t) && !state.some((x) => x.id === t.id && x.workerId === q.id))
            .flatMap((q) => {
              const touched = ranges.filter((x) => t.start <= x.to && t.end >= x.from);
              t.workerId = q.id;
              const rates = touched.map((x) => load(q.id, x).rate);
              const after = load(p.id, r).rate;
              t.workerId = p.id;
              const top = Math.max(...rates.map((x) => x ?? Infinity));
              return top <= FULL ? [{ t, q, top, after, onSite: assigned.some((a) => a.workerId === q.id && a.siteId === t.siteId && a.start <= t.end && a.end >= t.start) }] : [];
            }),
        );
        // D'abord ce qui suffit à régler la semaine, puis la personne déjà sur place, puis la moins chargée.
        const best = options.sort((a, b) => Number((b.after ?? 0) <= OVER) - Number((a.after ?? 0) <= OVER) || Number(b.onSite) - Number(a.onSite) || a.top - b.top)[0];
        if (!best) {
          const own = state.some((t) => t.workerId === p.id && t.start <= r.to && t.end >= r.from);
          unsolved.push({ name: name(p), week: r.from, reason: !words([p.trade]).length ? "métier non renseigné sur sa fiche" : !own ? "journées prises par des chantiers sans tâche précise" : !candidates.length ? "ses tâches sont déjà commencées ou hors de votre périmètre" : "personne du même métier n'est présent et assez disponible" });
          break;
        }
        const before = load(p.id, r).rate;
        best.t.workerId = best.q.id;
        moves.push({ taskId: best.t.id, title: best.t.title, siteName: best.t.siteName, start: best.t.start, end: best.t.end, from: { id: p.id, name: name(p) }, to: { id: best.q.id, name: name(best.q) }, reason: `${kind === "absent" ? `${name(p)} est en absence à ces dates` : `${name(p)} a trop d'heures prévues`} ; ${name(best.q)} a le même métier${best.onSite ? " et est déjà sur ce chantier" : ""}`, before, after: load(p.id, r).rate, receiverAfter: best.top });
        kind = problem(p.id, r);
      }
    }
    return { moves, unsolved };
  });
}

/** Applique une proposition, recalculée au moment du clic : si le planning a changé entre-temps, rien n'est modifié. */
export async function applyTeamMove(ctx: Ctx, m: { taskId: string; fromWorkerId: string; toWorkerId: string; from: string; weeks?: number }) {
  const { moves } = await suggestTeamMoves(ctx, m.from, m.weeks);
  const move = moves.find((x) => x.taskId === m.taskId && x.from.id === m.fromWorkerId && x.to.id === m.toWorkerId);
  if (!move) throw new AppError("Le planning a changé : cette proposition n'est plus valable", "conflict");
  await moveTask(ctx, m.taskId, { shiftDays: 0, fromWorkerId: m.fromWorkerId, toWorkerId: m.toWorkerId });
  return move;
}

// ---------- Planning automatique ----------

/**
 * Date les tâches qui ne le sont pas encore, l'une après l'autre, selon les heures estimées, la taille de l'équipe,
 * les dépendances et les jours fériés. Les tâches déjà datées ne bougent pas : ce que l'équipe a décidé prime.
 */
export async function autoPlanSite(ctx: Ctx, siteId: string) {
  requirePerm(ctx, "tasks.write");
  // Météo demandée avant d'ouvrir la transaction : le réseau ne doit pas retenir la base.
  const place = await read(ctx, async (tx) => (await assertSiteAccess(tx, ctx, "tasks.write", siteId), tx.select({ id: sites.id, latitude: sites.latitude, longitude: sites.longitude }).from(sites).where(eq(sites.id, siteId))));
  const forecast = (await weatherFor(place))[siteId] ?? [];
  return mutate(ctx, async (tx) => {
    const [site] = await tx.select().from(sites).where(and(eq(sites.id, siteId), isNull(sites.deletedAt))).for("update");
    if (!site) throw notFound("Chantier");
    if (!site.startDate) throw new AppError("Indiquez d'abord la date de début du chantier", "invalid");
    const all = await tx.select().from(tasks).where(and(eq(tasks.siteId, siteId), isNull(tasks.deletedAt), sql`${tasks.status} <> 'cancelled'`)).orderBy(asc(tasks.sortOrder), asc(tasks.createdAt));
    const open = all.filter((t) => !["done", "validated"].includes(t.status));
    const todo = open.filter((t) => !t.startDate && !t.dueDate);
    if (!todo.length) throw new AppError("Toutes les tâches ouvertes ont déjà une date", "invalid");
    const ids = all.map((t) => t.id);
    const deps = await tx.select().from(taskDependencies).where(inArray(taskDependencies.taskId, ids));
    const people = await tx.select({ taskId: taskAssignees.taskId }).from(taskAssignees).where(inArray(taskAssignees.taskId, ids));
    const plans = new Map((await planTasks(tx, eq(tasks.siteId, siteId))).map((t) => [t.id, t]));
    const away = await tx.select({ workerId: absences.workerId, startDate: absences.startDate, endDate: absences.endDate }).from(absences).where(and(eq(absences.status, "approved"), sql`${absences.endDate} >= current_date`));
    const obstacles = { today: today(), absences: away, weather: { [siteId]: forecast } };
    const avoided = new Set<string>();
    const [{ n: crew }] = await tx.select({ n: sql<number>`count(*)::int` }).from(siteAssignments).where(eq(siteAssignments.siteId, siteId));

    const ends = new Map(all.map((t) => [t.id, t.dueDate ?? t.startDate]));
    const lastDated = open.map((t) => ends.get(t.id)).filter((d): d is string => !!d).sort().at(-1);
    let cursor = nextWorkday([site.startDate, today(), lastDated ? addDays(lastDated, 1) : ""].sort().at(-1)!);
    const plan: { id: string; title: string; startDate: string; dueDate: string; skippedDays: string[]; estimated: boolean }[] = [];
    const left = [...todo];
    while (left.length) {
      // Première tâche dont les préalables sont déjà placés (les cycles sont refusés à la saisie).
      const i = Math.max(left.findIndex((t) => !deps.some((d) => d.taskId === t.id && left.some((o) => o.id === d.dependsOnId))), 0);
      const [t] = left.splice(i, 1);
      const team = people.filter((p) => p.taskId === t.id).length || crew || 1;
      const days = Math.max(1, Math.ceil((t.estimatedHours ?? DAY_HOURS * team) / (DAY_HOURS * team)));
      const { startDate, dueDate, reasons, skippedDays } = placeAround(plans.get(t.id)!, cursor, days, obstacles);
      reasons.forEach((r) => avoided.add(r));
      ends.set(t.id, dueDate);
      plan.push({ id: t.id, title: t.title, startDate, dueDate, skippedDays, estimated: t.estimatedHours != null });
      cursor = nextWorkday(addDays(dueDate, 1));
    }
    for (const p of plan) await tx.update(tasks).set({ startDate: p.startDate, dueDate: p.dueDate, skippedDays: p.skippedDays, version: sql`${tasks.version} + 1` }).where(eq(tasks.id, p.id));
    const end = plan.at(-1)!.dueDate;
    // La date de fin promise au client n'est jamais repoussée en silence : on prévient.
    const setEnd = !site.endDate && can(ctx, "sites.write");
    if (setEnd) await tx.update(sites).set({ endDate: end, version: sql`${sites.version} + 1` }).where(eq(sites.id, siteId));
    await record(tx, ctx, { type: "site.auto_planned", entityType: "site", entityId: siteId, payload: { tasks: plan.length, end } });
    return { tasks: plan, end, siteEndSet: setEnd, exceedsEnd: !!site.endDate && end > site.endDate, siteEnd: site.endDate, withoutEstimate: plan.filter((p) => !p.estimated).length, avoided: [...avoided] };
  });
}

