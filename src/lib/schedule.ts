/**
 * Planning : calculs purs, partagés entre l'écran et le serveur (l'aperçu pendant le glissement = ce qui sera enregistré).
 * Une tâche dure un nombre de jours ouvrés. Elle ne commence qu'après la fin de celles dont elle dépend,
 * et rien n'est jamais avancé tout seul.
 */
import { badDay, type DayWeather } from "./weather";
import { addDays, endAfter, isWorkday, nextWorkday, workdays } from "./workdays";

export interface PlanTask {
  id: string;
  title: string;
  siteId: string | null;
  status: string;
  startDate: string | null;
  dueDate: string | null;
  dependsOnIds: string[];
  assigneeIds: string[];
  /** Travail dehors, donc sensible à la météo. */
  outdoor: boolean;
  /** Jours de cette période déjà comptés comme perdus (météo, absence) lors d'un recalcul. */
  skippedDays: string[];
}
export type Placed = { startDate: string; dueDate: string };
export interface Change extends Placed { id: string; title: string; siteId: string | null; from: { startDate: string | null; dueDate: string | null }; reasons: string[]; skippedDays: string[] }

export const isOver = (t: { status: string }) => ["done", "validated", "cancelled"].includes(t.status);
export const spanOf = (t: { startDate: string | null; dueDate: string | null }): Placed | null =>
  t.startDate || t.dueDate ? { startDate: t.startDate ?? t.dueDate!, dueDate: t.dueDate ?? t.startDate! } : null;
/** Durée en jours ouvrés ; une tâche posée un week-end compte pour un jour. */
export const lengthOf = (p: Placed) => Math.max(workdays(p.startDate, p.dueDate).length, 1);
/** Jours de travail réels : sans les jours perdus déjà ajoutés, sinon chaque recalcul rallongerait la tâche. */
const worked = (t: PlanTask, from: string, to: string) => Math.max(workdays(from, to).filter((d) => !t.skippedDays.includes(d)).length, 1);
export const workLength = (t: PlanTask) => { const s = spanOf(t); return s ? worked(t, s.startDate, s.dueDate) : 1; };
/** Même durée, à partir du premier jour ouvré. */
export function placeAt(day: string, length: number): Placed {
  const startDate = nextWorkday(day);
  return { startDate, dueDate: endAfter(startDate, length) };
}
export const dayGap = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);

/** Ordre où chaque tâche vient après ses préalables (les cycles sont refusés à la saisie ; s'il en reste un, il est ignoré). */
export function inOrder<T extends { id: string; dependsOnIds: string[] }>(list: T[]): T[] {
  const byId = new Map(list.map((t) => [t.id, t]));
  const out: T[] = [];
  const state = new Map<string, 1 | 2>();
  const visit = (t: T) => {
    if (state.has(t.id)) return;
    state.set(t.id, 1);
    for (const d of t.dependsOnIds) if (byId.has(d)) visit(byId.get(d)!);
    state.set(t.id, 2);
    out.push(t);
  };
  list.forEach(visit);
  return out;
}

/** Tâches repoussées parce qu'une tâche dont elles dépendent finit plus tard. `moved` : ce qui vient d'être déplacé à la main. */
export function pushFollowers(all: PlanTask[], moved: Record<string, Placed>): Change[] {
  const at = new Map<string, Placed>();
  for (const t of all) {
    const s = moved[t.id] ?? spanOf(t);
    if (s) at.set(t.id, s);
  }
  const touched = new Set(Object.keys(moved));
  const title = new Map(all.map((t) => [t.id, t.title]));
  const out: Change[] = [];
  for (const t of inOrder(all)) {
    const s = at.get(t.id);
    // Seule la chaîne partie de la tâche déplacée est concernée : les écarts plus anciens ne bougent pas par surprise.
    if (!s || moved[t.id] || isOver(t) || t.status === "in_progress") continue;
    const cause = t.dependsOnIds.filter((d) => touched.has(d) && at.has(d)).sort((a, b) => at.get(b)!.dueDate.localeCompare(at.get(a)!.dueDate))[0];
    if (!cause || at.get(cause)!.dueDate < s.startDate) continue;
    const next = placeAt(addDays(at.get(cause)!.dueDate, 1), workLength(t));
    at.set(t.id, next);
    touched.add(t.id);
    out.push({ id: t.id, title: t.title, siteId: t.siteId, ...next, from: { startDate: t.startDate, dueDate: t.dueDate }, reasons: [`après « ${title.get(cause)} »`], skippedDays: [] });
  }
  return out;
}

export interface Obstacles {
  today: string;
  absences: { workerId: string; startDate: string; endDate: string }[];
  /** Prévisions par chantier. */
  weather: Record<string, DayWeather[]>;
}

/** Pourquoi personne ne peut faire cette tâche ce jour-là (null = possible). */
export function blockedDay(t: PlanTask, day: string, o: Obstacles): string | null {
  const sky = day >= o.today && t.outdoor && t.siteId ? o.weather[t.siteId]?.find((w) => w.day === day) : undefined;
  const why = sky && badDay(sky, [t.title]);
  if (why) return `météo : ${why}`;
  // Un seul absent sur plusieurs : la tâche continue avec les autres.
  if (day >= o.today && t.assigneeIds.length && t.assigneeIds.every((w) => o.absences.some((a) => a.workerId === w && a.startDate <= day && a.endDate >= day))) return "absence de l'intervenant";
  return null;
}

/** Place `length` jours possibles à partir de `day`, en sautant week-ends, fériés et jours bloqués. */
export function placeAround(t: PlanTask, day: string, length: number, o: Obstacles) {
  const reasons = new Set<string>(), skipped: string[] = [];
  let startDate = "", dueDate = day, left = length;
  for (let d = day, guard = 0; left > 0 && guard < 800; d = addDays(d, 1), guard++) {
    if (!isWorkday(d)) continue;
    const why = blockedDay(t, d, o);
    if (why) { reasons.add(why); if (startDate || t.status === "in_progress") skipped.push(d); continue; }
    startDate ||= d;
    dueDate = d;
    left--;
  }
  return { startDate: startDate || nextWorkday(day), dueDate, reasons: [...reasons], skippedDays: skipped };
}

/**
 * Après un imprévu : ne déplace que les tâches devenues impossibles (retard, absence, météo, préalable qui finit plus tard).
 * Une tâche commencée garde sa date de début ; les jours perdus sont ajoutés à la fin.
 */
export function replan(all: PlanTask[], o: Obstacles): Change[] {
  const now = nextWorkday(o.today);
  const at = new Map<string, Placed>();
  for (const t of all) { const s = spanOf(t); if (s) at.set(t.id, s); }
  const title = new Map(all.map((t) => [t.id, t.title]));
  const out: Change[] = [];
  for (const t of inOrder(all)) {
    const s = at.get(t.id);
    if (!s || isOver(t)) continue;
    const started = t.status === "in_progress";
    const reasons = new Set<string>();
    let next: Placed, skippedDays: string[];
    if (started) {
      // Jours encore à faire : ceux du planning à partir d'aujourd'hui, au moins un si l'échéance est passée.
      const late = s.dueDate < o.today;
      if (late) reasons.add("échéance passée, pas terminée");
      const from = s.startDate > now ? s.startDate : now;
      const left = late ? 1 : worked(t, from, s.dueDate);
      const p = placeAround(t, from, left, o);
      p.reasons.forEach((r) => reasons.add(r));
      next = { startDate: s.startDate, dueDate: p.dueDate > s.dueDate ? p.dueDate : s.dueDate };
      skippedDays = [...t.skippedDays.filter((d) => d < from), ...p.skippedDays];
    } else {
      let from = s.startDate;
      if (from < o.today) { from = now; reasons.add("pas commencée à la date prévue"); }
      for (const d of t.dependsOnIds) {
        const before = at.get(d);
        const dep = all.find((x) => x.id === d);
        if (before && dep && !isOver(dep) && before.dueDate >= from) { from = addDays(before.dueDate, 1); reasons.add(`après « ${title.get(d)} »`); }
      }
      const p = placeAround(t, from, workLength(t), o);
      p.reasons.forEach((r) => reasons.add(r));
      next = { startDate: p.startDate, dueDate: p.dueDate };
      skippedDays = p.skippedDays;
    }
    if (!reasons.size || (next.startDate === s.startDate && next.dueDate === s.dueDate)) continue;
    at.set(t.id, next);
    out.push({ id: t.id, title: t.title, siteId: t.siteId, ...next, from: { startDate: t.startDate, dueDate: t.dueDate }, reasons: [...reasons], skippedDays });
  }
  return out;
}

/** Jours où la météo gêne cette tâche, telle que placée. Ceux déjà rattrapés par un recalcul ne comptent plus. */
export function riskDays(t: PlanTask, days: DayWeather[] | null | undefined, at = spanOf(t)): { day: string; why: string }[] {
  if (!at || !t.outdoor || isOver(t)) return [];
  return (days ?? []).flatMap((w) => {
    const why = w.day >= at.startDate && w.day <= at.dueDate && isWorkday(w.day) && !t.skippedDays.includes(w.day) ? badDay(w, [t.title]) : null;
    return why ? [{ day: w.day, why }] : [];
  });
}

/** Jours ouvrés dont chaque tâche peut glisser sans repousser la fin de son chantier (0 = elle fixe la fin). */
export function slackDays(all: PlanTask[]): Record<string, number> {
  const open = all.filter((t) => !isOver(t) && spanOf(t));
  const end = new Map<string | null, string>();
  for (const t of open) { const e = spanOf(t)!.dueDate; if (e > (end.get(t.siteId) ?? "")) end.set(t.siteId, e); }
  const slack: Record<string, number> = {};
  for (const t of inOrder(open).reverse()) {
    const mine = spanOf(t)!.dueDate;
    const free = (until: string) => (until > mine ? workdays(addDays(mine, 1), until).length : 0);
    const next = open.filter((x) => x.dependsOnIds.includes(t.id));
    slack[t.id] = Math.min(free(end.get(t.siteId)!), ...next.map((x) => free(addDays(spanOf(x)!.startDate, -1)) + (slack[x.id] ?? 0)));
  }
  return slack;
}

/** Personnes qui auraient deux tâches le même jour à cause des changements (et pas avant). */
export function newOverlaps(all: PlanTask[], changes: { id: string; startDate: string; dueDate: string }[]) {
  const moved = new Map(changes.map((c) => [c.id, c as Placed]));
  const hit = (a: Placed, b: Placed) => a.startDate <= b.dueDate && b.startDate <= a.dueDate;
  const out: { workerId: string; a: string; b: string }[] = [];
  const open = all.filter((t) => !isOver(t) && spanOf(t));
  open.forEach((a, i) => open.slice(i + 1).forEach((b) => {
    if (!moved.has(a.id) && !moved.has(b.id)) return;
    if (hit(spanOf(a)!, spanOf(b)!) || !hit(moved.get(a.id) ?? spanOf(a)!, moved.get(b.id) ?? spanOf(b)!)) return;
    for (const w of a.assigneeIds) if (b.assigneeIds.includes(w)) out.push({ workerId: w, a: a.title, b: b.title });
  }));
  return out;
}
