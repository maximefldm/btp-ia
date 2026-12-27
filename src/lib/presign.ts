import { endAfter, nextWorkday, workdays } from "./workdays";

/**
 * Simulateur de chantier avant signature : calcul pur, rejoué dans le navigateur à chaque changement d'hypothèse
 * et sur le serveur à l'enregistrement. Aucun chiffre ne vient de l'IA.
 */
export interface PresignInputs {
  title: string;
  quoteId?: string | null;
  saleCents: number;
  laborHours: number;
  hourlyCostCents: number;
  purchasesCents: number; // fournitures et achats
  subcontractCents: number;
  equipmentCents: number;
  crew: number;
  startDate: string;
  /** Jours où l'on ne peut pas travailler : séchage, accès, autres corps d'état, intempéries. */
  idleDays: number;
  overheadPercent: number;
  /** Ce que coûte un jour de retard en plus de l'équipe : pénalités, location. */
  delayDayCents: number;
  depositPercent: number;
  /** Coefficients appliqués aux heures et aux achats dans chaque scénario. */
  factors: Record<ScenarioKey, { hours: number; purchases: number }>;
}
export type ScenarioKey = "optimistic" | "central" | "careful";
export const SCENARIOS: { key: ScenarioKey; label: string; hint: string }[] = [
  { key: "careful", label: "Prudent", hint: "Si les imprévus s'accumulent" },
  { key: "central", label: "Central", hint: "Le plus probable" },
  { key: "optimistic", label: "Optimiste", hint: "Si tout se passe bien" },
];
export const DEFAULT_FACTORS: PresignInputs["factors"] = { optimistic: { hours: 0.95, purchases: 0.98 }, central: { hours: 1.05, purchases: 1.02 }, careful: { hours: 1.25, purchases: 1.1 } };

export interface FreeWeek { from: string; to: string; /** Heures encore libres dans l'équipe, par jour ouvré de la semaine. */ freePerDay: number }

export interface PresignScenario {
  key: ScenarioKey;
  hours: number; days: number; end: string;
  laborCents: number; purchasesCents: number; subcontractCents: number; equipmentCents: number; overheadCents: number;
  costCents: number; marginCents: number; marginRate: number | null;
  /** Plus gros montant avancé avant le paiement du solde. */
  advanceCents: number;
  /** Semaines où l'équipe disponible ne suffit pas. */
  short: { from: string; needed: number; free: number }[];
  weekDelayCents: number;
}

const HOURS_PER_DAY = 7;

function scenario(i: PresignInputs, key: ScenarioKey, free: FreeWeek[]): PresignScenario {
  const f = i.factors[key];
  const hours = i.laborHours * f.hours;
  const perDay = Math.max(i.crew, 1) * HOURS_PER_DAY;
  const work = Math.ceil(hours / perDay - 1e-9);
  const days = Math.max(work + i.idleDays, 1);
  const start = nextWorkday(i.startDate);
  const end = endAfter(start, days);
  const laborCents = Math.round(hours * i.hourlyCostCents);
  const purchasesCents = Math.round(i.purchasesCents * f.purchases);
  const overheadCents = Math.round((i.saleCents * i.overheadPercent) / 100);
  // La location dure autant que le chantier : elle suit la durée, à partir du scénario prévu au devis.
  const base = Math.max(Math.ceil(i.laborHours / perDay - 1e-9) + i.idleDays, 1);
  const equipmentCents = Math.round((i.equipmentCents * days) / base);
  const costCents = laborCents + purchasesCents + i.subcontractCents + equipmentCents + overheadCents;
  const marginCents = i.saleCents - costCents;
  const short = free.flatMap((w) => {
    const on = workdays(w.from, w.to).filter((d) => d >= start && d <= end).length;
    if (!on) return [];
    // Les jours d'attente ne mobilisent personne : on les répartit sur toute la durée.
    const needed = on * perDay * (work / days), here = Math.max(w.freePerDay * on, 0);
    return needed > here + 1 ? [{ from: w.from, needed: Math.round(needed), free: Math.round(here) }] : [];
  });
  return {
    key, hours, days, end, laborCents, purchasesCents, subcontractCents: i.subcontractCents, equipmentCents, overheadCents, costCents, marginCents,
    marginRate: i.saleCents ? marginCents / i.saleCents : null,
    advanceCents: Math.max(costCents - overheadCents - Math.round((i.saleCents * i.depositPercent) / 100), 0),
    short,
    weekDelayCents: 5 * (perDay * i.hourlyCostCents + i.delayDayCents + Math.round(i.equipmentCents / base)),
  };
}

export interface Presign { scenarios: PresignScenario[]; verdict: { tone: "ok" | "warn" | "bad"; text: string }; risks: { tone: "red" | "amber"; title: string; detail: string }[]; bestStart: string | null }

export function simulatePresign(i: PresignInputs, free: FreeWeek[] = []): Presign {
  const by = Object.fromEntries(SCENARIOS.map((s) => [s.key, scenario(i, s.key, free)])) as Record<ScenarioKey, PresignScenario>;
  const { central: c, careful: p } = by;
  const risks: Presign["risks"] = [];
  const eur = (n: number) => `${Math.round(n / 100).toLocaleString("fr-FR")} €`;
  const pct = (n: number | null) => (n == null ? "?" : `${Math.round(n * 100)} %`);
  if (p.marginCents < 0) risks.push({ tone: "red", title: "Perte possible", detail: `Si le chantier se passe mal, il coûte ${eur(-p.marginCents)} de plus qu'il ne rapporte.` });
  else if (p.marginRate != null && p.marginRate < 0.05) risks.push({ tone: "amber", title: "Marge fragile", detail: `Il ne reste que ${pct(p.marginRate)} de marge dans le scénario prudent.` });
  if (c.short.length) risks.push({ tone: "red", title: "Équipe insuffisante", detail: `Sur ${c.short.length} semaine${c.short.length > 1 ? "s" : ""}, vos autres chantiers ne laissent pas assez d'heures (${c.short[0].free} h libres pour ${c.short[0].needed} h nécessaires dès la première).` });
  else if (p.short.length) risks.push({ tone: "amber", title: "Équipe juste", detail: "Un chantier plus long que prévu débordera sur vos autres engagements." });
  if (i.saleCents && c.costCents && c.advanceCents > i.saleCents * 0.4) risks.push({ tone: "amber", title: "Grosse avance d'argent", detail: `Vous avancez jusqu'à ${eur(c.advanceCents)} avant le solde. Un acompte plus fort ou des situations de travaux réduisent ce montant.` });
  if (i.saleCents && i.subcontractCents > i.saleCents * 0.4) risks.push({ tone: "amber", title: "Dépendance aux sous-traitants", detail: "Plus de 40 % du prix passe par eux : faites confirmer leurs prix et leurs dates avant de signer." });
  if (i.saleCents && !i.laborHours) risks.unshift({ tone: "red", title: "Heures inconnues", detail: "Sans elles, ni la durée, ni l'équipe, ni les dates ne sont vérifiées. Indiquez les heures prévues." });
  if (c.marginCents > 0 && c.weekDelayCents > 0) {
    const weeks = c.marginCents / c.weekDelayCents;
    if (weeks < 3) risks.push({ tone: weeks < 1 ? "red" : "amber", title: "Sensible aux retards", detail: `Une semaine de retard coûte ${eur(c.weekDelayCents)}. ${weeks < 1 ? "Elle suffit à effacer la marge." : `Il en faut ${Math.floor(weeks) + 1} pour effacer la marge.`}` });
  }
  // Premier lundi où le scénario central tient dans l'équipe.
  let bestStart: string | null = null;
  if (c.short.length) for (const w of free) {
    if (w.from <= i.startDate) continue;
    const t = scenario({ ...i, startDate: w.from }, "central", free);
    if (!t.short.length && t.end <= (free.at(-1)?.to ?? "")) { bestStart = nextWorkday(w.from); break; }
  }
  const tone = c.marginCents <= 0 ? "bad" : p.marginCents < 0 || c.short.length || !i.laborHours ? "warn" : "ok";
  const text = !i.saleCents ? "Indiquez le prix de vente pour connaître la marge."
    : tone === "bad" ? "À rechiffrer : le chantier ne gagne pas d'argent, même dans le cas le plus probable."
      : tone === "warn" ? `Signature possible sous conditions : ${pct(c.marginRate)} de marge probable, mais ${!i.laborHours ? "la durée et l'équipe ne sont pas vérifiées, faute d'heures" : c.short.length ? "l'équipe ne suffit pas aux dates prévues" : "une perte si les imprévus s'accumulent"}.`
        : `Chantier sain : ${pct(c.marginRate)} de marge probable, ${pct(p.marginRate)} dans le cas prudent.`;
  return { scenarios: SCENARIOS.map((s) => by[s.key]), verdict: { tone: i.saleCents ? tone : "warn", text }, risks, bestStart };
}
