import { addDays } from "./workdays";

/**
 * Trésorerie jour par jour : calcul pur. Les mouvements viennent des données réelles (src/server/services/cash.ts) ;
 * ici on les place dans le temps, on ajoute la TVA à reverser et on compare trois scénarios.
 */
export type CashKind = "invoice" | "retention" | "tobill" | "quote" | "order" | "regular" | "payroll" | "fixed" | "vat" | "works" | "activity" | "sim";
export interface CashFlow {
  date: string;
  cents: number; // entrée > 0, sortie < 0 (TTC)
  vatCents?: number; // TVA comprise dans le montant : collectée (entrée) ou récupérable (sortie), toujours positive
  kind: CashKind;
  label: string;
  href?: string;
  /** Jours de retard supplémentaires dans le scénario prudent ; null = n'arrive pas. */
  slip?: number | null;
}
export interface CashPlanInput {
  start: string;
  balanceCents: number;
  days: number;
  flows: CashFlow[];
  /** Seulement dans le scénario « devis signés », pondérés par le taux de signature habituel. */
  quotes: CashFlow[];
  vat: "monthly" | "quarterly" | "none";
  /** TVA nette déjà due, par mois AAAA-MM (mois passés pas encore reversés et mois en cours). */
  vatKnown: Record<string, number>;
}
export interface CashDay { date: string; balance: number }
export interface CashScenario { days: CashDay[]; low: CashDay; end: number; flows: CashFlow[]; firstNegative: string | null }

const month = (d: string) => d.slice(0, 7);
const nextMonth = (m: string, n = 1) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + n, 1, 12)).toISOString().slice(0, 7);
/** Dernier mois de la période de TVA à laquelle appartient ce mois. */
const periodEnd = (m: string, vat: "monthly" | "quarterly") => (vat === "monthly" ? m : nextMonth(m, 2 - ((Number(m.slice(5, 7)) - 1) % 3)));

function run(o: CashPlanInput, flows: CashFlow[]): CashScenario {
  const end = addDays(o.start, o.days);
  const all = flows.map((f) => (f.date < o.start ? { ...f, date: o.start } : f));
  if (o.vat !== "none") {
    const net = new Map<string, number>();
    const add = (m: string, v: number) => net.set(periodEnd(m, o.vat as "monthly"), (net.get(periodEnd(m, o.vat as "monthly")) ?? 0) + v);
    for (const [m, v] of Object.entries(o.vatKnown)) add(m, v);
    for (const f of all) if (f.vatCents) add(month(f.date), f.cents > 0 ? f.vatCents : -f.vatCents);
    // Un crédit de TVA n'est pas remboursé : il se déduit de la période suivante.
    let credit = 0;
    for (const m of [...net.keys()].sort()) {
      const due = net.get(m)! + credit;
      credit = Math.min(due, 0);
      const date = `${nextMonth(m)}-20`;
      if (due > 0 && date >= o.start && date <= end) all.push({ date, cents: -Math.round(due), kind: "vat", label: "TVA à reverser (estimation)" });
    }
  }
  const kept = all.filter((f) => f.date <= end).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : b.cents - a.cents));
  const byDay = new Map<string, number>();
  for (const f of kept) byDay.set(f.date, (byDay.get(f.date) ?? 0) + f.cents);
  let balance = o.balanceCents;
  const days = Array.from({ length: o.days + 1 }, (_, i) => {
    const date = addDays(o.start, i);
    balance += byDay.get(date) ?? 0;
    return { date, balance: Math.round(balance) };
  });
  return { days, low: days.reduce((a, b) => (b.balance < a.balance ? b : a)), end: days.at(-1)!.balance, flows: kept, firstNegative: days.find((d) => d.balance < 0)?.date ?? null };
}

export function cashScenarios(o: CashPlanInput) {
  const likely = run(o, o.flows);
  const careful = run(o, o.flows.flatMap((f) => {
    if (f.cents < 0) return f.kind === "regular" ? [{ ...f, cents: Math.round(f.cents * 1.1), vatCents: f.vatCents && Math.round(f.vatCents * 1.1) }] : [f];
    return f.slip === null ? [] : [{ ...f, date: addDays(f.date < o.start ? o.start : f.date, f.slip ?? 21) }];
  }));
  const signed = o.quotes.length ? run(o, [...o.flows, ...o.quotes]) : null;
  return { likely, careful, signed };
}

/** Regroupe un scénario par semaine (la première commence aujourd'hui, les suivantes le lundi). */
export function cashWeeks(s: CashScenario) {
  const out: { from: string; to: string; inCents: number; outCents: number; endCents: number; lowCents: number; flows: CashFlow[] }[] = [];
  for (const d of s.days) {
    const monday = new Date(`${d.date}T12:00:00Z`).getUTCDay() === 1;
    if (!out.length || monday) out.push({ from: d.date, to: d.date, inCents: 0, outCents: 0, endCents: d.balance, lowCents: d.balance, flows: [] });
    const w = out.at(-1)!;
    w.to = d.date;
    w.endCents = d.balance;
    w.lowCents = Math.min(w.lowCents, d.balance);
  }
  for (const f of s.flows) {
    const w = out.find((x) => f.date >= x.from && f.date <= x.to);
    if (!w) continue;
    w.flows.push(f);
    if (f.cents > 0) w.inCents += f.cents;
    else w.outCents -= f.cents;
  }
  return out;
}

export const median = (list: number[]) => {
  const s = [...list].sort((a, b) => a - b);
  return s.length ? Math.round(s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0;
};
