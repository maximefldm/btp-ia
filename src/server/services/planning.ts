import "server-only";
import { z } from "zod";
import { and, asc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { absences, sites, taskDependencies, tasks, workers } from "../db/schema";
import type { Tx } from "../db";
import { accessibleSiteIds, assertSiteAccess, can, grantOf, requirePerm, type Ctx } from "../permissions";
import { record } from "../events/record";
import { AppError } from "../lib/errors";
import { forecastAt } from "../integrations/weather";
import { addDays } from "@/lib/workdays";
import { dayGap, isOver, newOverlaps, pushFollowers, replan, riskDays, spanOf, type Change, type Obstacles, type PlanTask } from "@/lib/schedule";
import type { DayWeather } from "@/lib/weather";
import { planTasks, writeDates } from "./tasks";
import { mutate, parse, read, today, zDate, zId } from "./_base";

const LIVE = sql`${sites.status} not in ('completed','archived','cancelled')`;
type SiteRow = { id: string; name: string; startDate: string | null; endDate: string | null; latitude: number | null; longitude: number | null };

async function liveSites(tx: Tx, ctx: Ctx, perm: "tasks.read" | "tasks.write", siteId?: string): Promise<SiteRow[]> {
  const ids = await accessibleSiteIds(tx, ctx, perm);
  if (siteId) await assertSiteAccess(tx, ctx, perm, siteId);
  return tx
    .select({ id: sites.id, name: sites.name, startDate: sites.startDate, endDate: sites.endDate, latitude: sites.latitude, longitude: sites.longitude })
    .from(sites)
    .where(and(isNull(sites.deletedAt), siteId ? eq(sites.id, siteId) : LIVE, ids === null ? undefined : ids.length ? inArray(sites.id, ids) : sql`false`))
    .orderBy(asc(sites.startDate), asc(sites.name))
    .limit(200);
}

/** Prévisions par chantier localisé. Hors transaction : le réseau ne doit pas retenir la base. */
export async function weatherFor(list: { id: string; latitude: number | null; longitude: number | null }[]) {
  const out: Record<string, DayWeather[]> = {};
  const located = list.filter((s) => s.latitude != null && s.longitude != null).slice(0, 40);
  // Quatre à la fois, bien en dessous du plafond du service.
  for (let i = 0; i < located.length; i += 4) {
    await Promise.all(located.slice(i, i + 4).map(async (s) => {
      const days = await forecastAt(s.latitude!, s.longitude!);
      if (days) out[s.id] = days;
    }));
  }
  return out;
}

async function openAbsences(tx: Tx) {
  return tx
    .select({ workerId: absences.workerId, startDate: absences.startDate, endDate: absences.endDate })
    .from(absences)
    .where(and(eq(absences.status, "approved"), sql`${absences.endDate} >= current_date`));
}

/** Tâches d'un ensemble de chantiers, avec ce qui les gêne. */
async function load(ctx: Ctx, perm: "tasks.read" | "tasks.write", siteId?: string) {
  const base = await read(ctx, async (tx) => {
    const list = await liveSites(tx, ctx, perm, siteId);
    const all = list.length ? await planTasks(tx, and(inArray(tasks.siteId, list.map((s) => s.id)), ne(tasks.status, "cancelled"))) : [];
    return { sites: list, all, absences: await openAbsences(tx) };
  });
  const forecast = await weatherFor(base.sites.filter((s) => base.all.some((t) => t.siteId === s.id && t.outdoor && !isOver(t))));
  const obstacles: Obstacles = { today: today(), absences: base.absences, weather: forecast };
  return { ...base, forecast, obstacles };
}

/** Repère d'une proposition : si le planning ou la météo a bougé entre-temps, on la refait au lieu d'enregistrer autre chose. */
const signature = (list: Change[]) => list.map((c) => `${c.id}:${c.from.startDate}:${c.from.dueDate}>${c.startDate}:${c.dueDate}`).sort().join("|");

async function describe(ctx: Ctx, all: PlanTask[], list: SiteRow[], changes: Change[]) {
  const name = new Map(list.map((s) => [s.id, s.name]));
  const after = new Map(changes.map((c) => [c.id, c.dueDate]));
  const late = list.flatMap((s) => {
    const end = all.filter((t) => t.siteId === s.id && !isOver(t) && spanOf(t)).map((t) => after.get(t.id) ?? spanOf(t)!.dueDate).sort().at(-1);
    return s.endDate && end && end > s.endDate && changes.some((c) => c.siteId === s.id) ? [{ siteId: s.id, name: s.name, endDate: s.endDate, newEnd: end }] : [];
  });
  const clash = newOverlaps(all, changes);
  const people = clash.length && can(ctx, "team.read")
    ? new Map((await read(ctx, (tx) => tx.select({ id: workers.id, f: workers.firstName, l: workers.lastName }).from(workers).where(inArray(workers.id, clash.map((c) => c.workerId))))).map((w) => [w.id, `${w.f} ${w.l}`.trim()]))
    : new Map<string, string>();
  return {
    changes: changes.map((c) => ({ ...c, siteName: c.siteId ? name.get(c.siteId) ?? null : null })),
    late,
    overlaps: clash.map((c) => `${people.get(c.workerId) ?? "Un intervenant"} aurait « ${c.a} » et « ${c.b} » en même temps`),
  };
}

/** Nouveau planning proposé après un imprévu. Rien n'est enregistré. */
export async function previewReplan(ctx: Ctx, input: { siteId?: string | null } = {}) {
  requirePerm(ctx, "tasks.write");
  const { siteId } = parse(z.object({ siteId: zId.nullish() }), input);
  const s = await load(ctx, "tasks.write", siteId ?? undefined);
  const changes = replan(s.all, s.obstacles);
  return { ...(await describe(ctx, s.all, s.sites, changes)), signature: signature(changes) };
}

/** Enregistre la proposition montrée, à l'identique. */
export async function applyReplan(ctx: Ctx, input: { siteId?: string | null; signature?: string | null }) {
  requirePerm(ctx, "tasks.write");
  const d = parse(z.object({ siteId: zId.nullish(), signature: z.string().max(200_000).nullish() }), input);
  const s = await load(ctx, "tasks.write", d.siteId ?? undefined);
  const changes = await mutate(ctx, async (tx) => {
    const ids = s.all.map((t) => t.id);
    if (!ids.length) return [];
    await tx.select({ id: tasks.id }).from(tasks).where(inArray(tasks.id, ids)).orderBy(tasks.id).for("update");
    const fresh = await planTasks(tx, and(inArray(tasks.siteId, s.sites.map((x) => x.id)), ne(tasks.status, "cancelled")));
    const list = replan(fresh, s.obstacles);
    if (d.signature != null && signature(list) !== d.signature) throw new AppError("Le planning ou la météo a changé depuis cette proposition. Relisez la nouvelle.", "conflict");
    await writeDates(tx, list);
    for (const id of new Set(list.map((c) => c.siteId))) {
      const mine = list.filter((c) => c.siteId === id);
      await record(tx, ctx, { type: "site.replanned", entityType: "site", entityId: id!, payload: { tasks: mine.map((c) => ({ title: c.title, from: c.from, to: { startDate: c.startDate, dueDate: c.dueDate }, reasons: c.reasons })) } });
    }
    return list;
  });
  return describe(ctx, s.all, s.sites, changes);
}

const placeInput = z.object({ id: zId, startDate: zDate, dueDate: zDate, version: z.number().int().optional() });

/** Une barre déplacée ou étirée : la tâche va où on l'a mise, celles qui l'attendent suivent. */
export async function placeTask(ctx: Ctx, input: z.input<typeof placeInput>) {
  requirePerm(ctx, "tasks.write");
  const d = parse(placeInput, input);
  if (d.dueDate < d.startDate) throw new AppError("La fin précède le début", "invalid");
  if (dayGap(d.startDate, d.dueDate) > 730) throw new AppError("Une tâche dure deux ans au plus : découpez-la", "invalid");
  const warnings: string[] = [];
  const before = await mutate(ctx, async (tx) => {
    const [t] = await tx.select().from(tasks).where(and(eq(tasks.id, d.id), isNull(tasks.deletedAt))).for("update");
    if (!t) throw new AppError("Tâche introuvable", "not_found");
    if (t.siteId) await assertSiteAccess(tx, ctx, "tasks.write", t.siteId);
    else if (grantOf(ctx, "tasks.write")?.scope !== "all") throw new AppError("Une tâche hors chantier nécessite un accès global", "forbidden");
    if (d.version !== undefined && d.version !== t.version) throw new AppError("La tâche a été modifiée entre-temps. La page vient d'être mise à jour, recommencez.", "conflict");
    if (isOver(t)) throw new AppError("Cette tâche est terminée : ses dates ne changent plus", "conflict");
    const all = t.siteId ? await planTasks(tx, eq(tasks.siteId, t.siteId)) : [];
    const at = { startDate: d.startDate, dueDate: d.dueDate };
    const pushed = t.siteId ? pushFollowers(all, { [t.id]: at }) : [];
    await writeDates(tx, [{ id: t.id, ...at }, ...pushed]);
    const early = all.filter((x) => all.find((y) => y.id === t.id)!.dependsOnIds.includes(x.id) && !isOver(x) && (spanOf(x)?.dueDate ?? "") >= d.startDate);
    if (early.length) warnings.push(`Elle commence avant la fin de « ${early[0].title} », dont elle dépend.`);
    const away = await tx.execute<{ n: string }>(sql`select distinct w.first_name || ' ' || w.last_name as n from absences a join task_assignees k on k.worker_id = a.worker_id join workers w on w.id = a.worker_id where k.task_id = ${t.id} and a.status = 'approved' and a.start_date <= ${d.dueDate} and a.end_date >= ${d.startDate}`);
    if (away.rows.length && can(ctx, "absences.read")) warnings.push(`${away.rows.map((r) => r.n.trim()).join(", ")} : absence sur une partie de la période.`);
    const [site] = t.siteId ? await tx.select({ end: sites.endDate }).from(sites).where(eq(sites.id, t.siteId)) : [];
    const last = [at.dueDate, ...pushed.map((p) => p.dueDate)].sort().at(-1)!;
    if (site?.end && last > site.end) warnings.push(`Le chantier finirait le ${last.split("-").reverse().join("/")}, après la date prévue (${site.end.split("-").reverse().join("/")}).`);
    await record(tx, ctx, { type: "task.rescheduled", entityType: "task", entityId: t.id, payload: { title: t.title, siteId: t.siteId, from: { startDate: t.startDate, dueDate: t.dueDate }, to: at, ...(pushed.length && { pushed: pushed.map((p) => p.title) }) } });
    return [{ id: t.id, startDate: t.startDate, dueDate: t.dueDate, skippedDays: t.skippedDays, placed: at }, ...pushed.map((p) => ({ id: p.id, ...p.from, skippedDays: all.find((x) => x.id === p.id)!.skippedDays, placed: { startDate: p.startDate, dueDate: p.dueDate } }))];
  });
  return { moved: before.length, before, warnings };
}

const undoInput = z.array(z.object({ id: zId, startDate: zDate.nullable(), dueDate: zDate.nullable(), skippedDays: z.array(zDate).max(800), placed: z.object({ startDate: zDate, dueDate: zDate }) })).min(1).max(500);

/** « Annuler » : remet les dates d'avant, seulement si personne n'a touché à ces tâches depuis. */
export async function restoreDates(ctx: Ctx, input: z.input<typeof undoInput>) {
  requirePerm(ctx, "tasks.write");
  const list = parse(undoInput, input);
  return mutate(ctx, async (tx) => {
    const rows = await tx.select().from(tasks).where(and(inArray(tasks.id, list.map((l) => l.id)), isNull(tasks.deletedAt))).orderBy(tasks.id).for("update");
    for (const l of list) {
      const t = rows.find((r) => r.id === l.id);
      if (!t || t.startDate !== l.placed.startDate || t.dueDate !== l.placed.dueDate) throw new AppError("Le planning a changé depuis : annulation impossible", "conflict");
    }
    for (const s of new Set(rows.map((r) => r.siteId))) {
      if (s) await assertSiteAccess(tx, ctx, "tasks.write", s);
      else if (grantOf(ctx, "tasks.write")?.scope !== "all") throw new AppError("Accès refusé", "forbidden");
    }
    await writeDates(tx, list);
    for (const r of rows) await record(tx, ctx, { type: "task.rescheduled", entityType: "task", entityId: r.id, payload: { title: r.title, siteId: r.siteId, undone: true } });
    return { restored: list.length };
  });
}

/** Relie à la suite les tâches d'un chantier qui n'attendent encore rien : chacune attend la dernière finie avant son début. */
export async function chainTasks(ctx: Ctx, siteId: string) {
  requirePerm(ctx, "tasks.write");
  return mutate(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "tasks.write", siteId);
    const all = (await planTasks(tx, and(eq(tasks.siteId, siteId), ne(tasks.status, "cancelled")))).filter((t) => spanOf(t));
    const links = all.filter((t) => !isOver(t) && !t.dependsOnIds.length).flatMap((t) => {
      const start = spanOf(t)!.startDate;
      const before = all.filter((x) => x.id !== t.id && spanOf(x)!.dueDate < start).sort((a, b) => spanOf(b)!.dueDate.localeCompare(spanOf(a)!.dueDate))[0];
      return before ? [{ taskId: t.id, dependsOnId: before.id, companyId: ctx.companyId }] : [];
    });
    // Un lien va toujours vers une tâche finie avant : aucun cycle possible, sauf avec des liens déjà posés à l'envers.
    const depends = (from: string, on: string, seen = new Set<string>()): boolean => from === on || (!seen.has(from) && !!seen.add(from) && (all.find((t) => t.id === from)?.dependsOnIds ?? []).some((d) => depends(d, on, seen)));
    const safe = links.filter((l) => !depends(l.dependsOnId, l.taskId));
    if (!safe.length) throw new AppError("Ces tâches sont déjà reliées, ou se font en même temps", "invalid");
    await tx.insert(taskDependencies).values(safe).onConflictDoNothing();
    await record(tx, ctx, { type: "site.tasks_chained", entityType: "site", entityId: siteId, payload: { links: safe.length } });
    return { links: safe.length };
  });
}

/** Tout ce qu'il faut pour dessiner le planning en barres. */
export async function ganttData(ctx: Ctx, input: { siteId?: string } = {}) {
  requirePerm(ctx, "tasks.read");
  const siteId = parse(zId.optional(), input.siteId);
  const s = await load(ctx, "tasks.read", siteId);
  const canWrite = can(ctx, "tasks.write");
  const extra = await read(ctx, async (tx) => ({
    versions: s.all.length ? await tx.select({ id: tasks.id, version: tasks.version, outdoor: tasks.outdoor }).from(tasks).where(inArray(tasks.id, s.all.map((t) => t.id))) : [],
    names: can(ctx, "team.read") ? await tx.select({ id: workers.id, f: workers.firstName, l: workers.lastName }).from(workers).where(isNull(workers.deletedAt)) : [],
    writable: canWrite ? await accessibleSiteIds(tx, ctx, "tasks.write") : [],
  }));
  const v = new Map(extra.versions.map((x) => [x.id, x]));
  const who = new Map(extra.names.map((w) => [w.id, `${w.f} ${w.l}`.trim()]));
  return {
    today: s.obstacles.today,
    sites: s.sites.map((x) => ({ id: x.id, name: x.name, startDate: x.startDate, endDate: x.endDate, located: x.latitude != null, canWrite: canWrite && (extra.writable === null || extra.writable.includes(x.id)), forecast: s.forecast[x.id] ?? null })),
    tasks: s.all.map((t) => ({ ...t, version: v.get(t.id)?.version ?? 1, outdoorSet: v.get(t.id)?.outdoor ?? null, people: t.assigneeIds.map((w) => who.get(w)).filter(Boolean) as string[] })),
    absences: can(ctx, "absences.read") ? s.absences : [],
  };
}
export type GanttData = Awaited<ReturnType<typeof ganttData>>;

/** Météo des chantiers, pour l'assistant : jours à risque et tâches concernées. */
export async function siteWeather(ctx: Ctx, input: { siteId?: string | null } = {}) {
  requirePerm(ctx, "tasks.read");
  const s = await read(ctx, async (tx) => {
    const list = await liveSites(tx, ctx, "tasks.read", input.siteId ?? undefined);
    return { list, all: list.length ? await planTasks(tx, inArray(tasks.siteId, list.map((x) => x.id))) : [] };
  });
  const forecast = await weatherFor(s.list);
  return {
    source: "MET Norway",
    sites: s.list.slice(0, 40).map((x) => {
      return {
        siteId: x.id, name: x.name,
        note: x.latitude == null ? "Chantier sans adresse localisée" : forecast[x.id] ? undefined : "Prévisions indisponibles pour le moment",
        days: forecast[x.id] ?? [],
        tasksAtRisk: s.all.filter((t) => t.siteId === x.id).flatMap((t) => riskDays(t, forecast[x.id]).map((d) => ({ taskId: t.id, title: t.title, ...d }))),
      };
    }),
  };
}

/** Pour la surveillance : tâches dehors menacées dans les sept jours, par chantier. */
export async function weatherRisks(list: { id: string; name: string; latitude: number | null; longitude: number | null }[], all: PlanTask[]) {
  const limit = addDays(today(), 7);
  const useful = list.filter((s) => all.some((t) => t.siteId === s.id && t.outdoor && !isOver(t) && spanOf(t) && spanOf(t)!.startDate <= limit && spanOf(t)!.dueDate >= today()));
  const forecast = await weatherFor(useful);
  // `complete` : sans réponse pour un chantier, on ne peut pas dire que le risque a disparu.
  const risks = useful.flatMap((s) => {
    const hit = all.filter((t) => t.siteId === s.id).map((t) => ({ title: t.title, days: riskDays(t, forecast[s.id]).filter((d) => d.day >= today() && d.day <= limit) })).filter((t) => t.days.length);
    const days = [...new Map(hit.flatMap((t) => t.days).map((d) => [d.day, d])).values()].sort((a, b) => a.day.localeCompare(b.day));
    return hit.length ? [{ site: s, tasks: hit.map((t) => t.title), days }] : [];
  });
  return { risks, complete: useful.every((s) => !!forecast[s.id]) };
}

