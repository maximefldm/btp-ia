import { addDays, endAfter, nextWorkday, workdays } from "./workdays";

/** Capacité de l'entreprise : calcul pur à partir du planning, des absences, du matériel et des stocks. */
export interface CapacityPerson { id: string; name: string; trades: string[]; kind: string; weeks: { from: string; to: string; free: number; sites: string[] }[]; missingCert: string[] }
export interface CapacityInput { hours: number; crew: number; start: string; mustEnd: string | null; trade: string | null }
export interface CapacityPlan {
  start: string;
  end: string;
  days: number;
  people: { id: string; name: string; free: number; needed: number; share: number; knows: boolean; note: string | null }[];
  fits: boolean;
  short: { from: string; free: number; needed: number }[];
}
const DAY = 7;

/** Équipe la mieux adaptée pour des dates : ceux du métier d'abord, puis les plus disponibles sur toute la durée. */
export function planAt(i: CapacityInput, people: CapacityPerson[], from: string): CapacityPlan {
  const start = nextWorkday(from);
  const days = Math.max(Math.ceil(i.hours / (Math.max(i.crew, 1) * DAY) - 1e-9), 1);
  const end = endAfter(start, days);
  const weeksOf = (p: CapacityPerson) => p.weeks.map((w) => {
    const total = workdays(w.from, w.to).length;
    const on = workdays(w.from, w.to).filter((d) => d >= start && d <= end).length;
    // Heures libres de la semaine ramenées aux jours du chantier.
    return { from: w.from, on, free: total ? Math.min((w.free * on) / total, on * DAY) : 0 };
  }).filter((w) => w.on);
  const horizon = people[0]?.weeks.at(-1)?.to ?? start;
  const ranked = people.map((p) => {
    const w = weeksOf(p), needed = w.reduce((s, x) => s + x.on * DAY, 0), free = w.reduce((s, x) => s + x.free, 0);
    const knows = !i.trade || p.trades.includes(i.trade);
    return { p, weeks: w, free, needed, share: needed ? free / needed : 0, knows };
  }).sort((a, b) => Number(b.knows) - Number(a.knows) || b.share - a.share || a.p.name.localeCompare(b.p.name, "fr"));
  const team = ranked.slice(0, Math.max(i.crew, 1));
  const short = (team[0]?.weeks ?? []).flatMap((w, k) => {
    const free = team.reduce((s, t) => s + (t.weeks[k]?.free ?? 0), 0), needed = w.on * DAY * i.crew;
    return free < needed * 0.9 ? [{ from: w.from, free: Math.round(free), needed }] : [];
  });
  const fits = team.length >= i.crew && !short.length && end <= horizon && team.every((t) => t.knows);
  return { start, end, days, fits, short, people: team.map((t) => ({ id: t.p.id, name: t.p.name, free: Math.round(t.free), needed: t.needed, share: t.share, knows: t.knows, note: !t.knows ? "Métier non renseigné ou différent" : t.p.missingCert.length ? `À renouveler : ${t.p.missingCert.join(", ")}` : null })) };
}

/** Premier départ possible : date voulue, puis chaque lundi du planning connu. */
export function firstStart(i: CapacityInput, people: CapacityPerson[]): { wanted: CapacityPlan; first: CapacityPlan | null } {
  const wanted = planAt(i, people, i.start);
  if (wanted.fits) return { wanted, first: wanted };
  for (const w of people[0]?.weeks ?? []) {
    if (w.from <= i.start) continue;
    const p = planAt(i, people, w.from);
    if (p.fits) return { wanted, first: p };
  }
  return { wanted, first: null };
}

/** Plus petite équipe qui tient la date de fin voulue. */
export function crewFor(hours: number, start: string, mustEnd: string) {
  const days = workdays(nextWorkday(start), mustEnd).length;
  return days ? Math.ceil(hours / (days * DAY) - 1e-9) : null;
}
export const lateBy = (end: string, mustEnd: string | null) => (mustEnd && end > mustEnd ? workdays(addDays(mustEnd, 1), end).length : 0);
