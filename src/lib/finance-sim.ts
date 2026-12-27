import { cashScenarios, type CashFlow, type CashPlanInput } from "./cash";
import { addDays } from "./workdays";

/**
 * Simulateur financier : la trésorerie réelle de l'entreprise, prolongée puis modifiée par des hypothèses.
 * Calcul pur, rejoué dans le navigateur à chaque changement et sur le serveur à l'enregistrement.
 */
export interface FinanceInputs {
  months: 6 | 9 | 12;
  /** Chantiers à venir, en pourcentage de l'activité habituelle. */
  activityPercent: number;
  expensesPercent: number;
  /** Jours de retard de paiement en plus, pour tous les clients. */
  lateDays: number;
  /** Clients qui ne paieraient pas. */
  unpaidClients: string[];
  withQuotes: boolean;
  hires: number;
  hireMonthlyCents: number;
  hireFrom: string;
  hireRevenueCents: number;
  siteSaleCents: number; // HT
  siteCostCents: number;
  siteStart: string;
  siteDays: number;
  siteDepositPercent: number;
  loanCents: number;
  loanOn: string;
  loanMonths: number;
  loanRatePercent: number;
  purchaseCents: number;
  purchaseOn: string;
}
export interface FinanceBase {
  plan: CashPlanInput;
  /** Client de chaque facture ou devis à encaisser, par lien. */
  clientOf: Record<string, { id: string; name: string }>;
  /** Facturation habituelle par mois, TTC et TVA. */
  monthlyBillingCents: number;
  monthlyVatCents: number;
  /** Mois d'historique qui ont servi à la moyenne. */
  basisMonths: number;
  termsDays: number;
  monthlyChargesCents: number; // salaires et charges fixes : base du coussin de sécurité
}
export interface MonthRow { month: string; inCents: number; outCents: number; endCents: number; resultCents: number }
export interface FinanceResult {
  days: { date: string; balance: number }[];
  low: { date: string; balance: number };
  end: number;
  /** Périodes sous zéro. */
  negative: { from: string; to: string; lowCents: number }[];
  /** À trouver pour ne jamais passer sous zéro, puis avec un mois de charges d'avance. */
  needCents: number;
  cushionCents: number;
  months: MonthRow[];
  resultCents: number;
}

export const defaultFinance = (start: string): FinanceInputs => ({
  months: 6, activityPercent: 100, expensesPercent: 100, lateDays: 0, unpaidClients: [], withQuotes: false,
  hires: 0, hireMonthlyCents: 0, hireFrom: addDays(start, 30), hireRevenueCents: 0,
  siteSaleCents: 0, siteCostCents: 0, siteStart: addDays(start, 14), siteDays: 30, siteDepositPercent: 30,
  loanCents: 0, loanOn: start, loanMonths: 48, loanRatePercent: 4, purchaseCents: 0, purchaseOn: addDays(start, 14),
});

const month = (d: string) => d.slice(0, 7);
const addMonths = (d: string, n: number) => new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1 + n, Math.min(Number(d.slice(8, 10)), 28), 12)).toISOString().slice(0, 10);
const RECEIPTS = ["invoice", "retention", "tobill"];

export function monthlyPayment(cents: number, ratePercent: number, months: number) {
  if (!cents || !months) return 0;
  const r = ratePercent / 1200;
  return Math.round(r ? (cents * r) / (1 - (1 + r) ** -months) : cents / months);
}

export function simulateFinance(base: FinanceBase, i: FinanceInputs): FinanceResult {
  const { plan } = base;
  const days = Math.round(i.months * 30.4);
  const end = addDays(plan.start, days);
  const taxed = plan.vat !== "none";
  const vatOf = (ttc: number) => (taxed ? Math.round(ttc / 6) : 0);
  const ttc = (ht: number) => (taxed ? Math.round(ht * 1.2) : ht);
  const receipts = i.withQuotes ? [...plan.flows, ...plan.quotes] : plan.flows;
  const flows: CashFlow[] = receipts.flatMap((f) => {
    if (f.cents > 0) {
      if (f.href && i.unpaidClients.includes(base.clientOf[f.href]?.id ?? "")) return [];
      return [{ ...f, date: addDays(f.date < plan.start ? plan.start : f.date, i.lateDays) }];
    }
    return f.kind === "regular" ? [{ ...f, cents: Math.round((f.cents * i.expensesPercent) / 100), vatCents: f.vatCents && Math.round((f.vatCents * i.expensesPercent) / 100) }] : [f];
  });

  // Chantiers pas encore signés : on complète chaque mois jusqu'à la facturation habituelle.
  // Un client qui ne paie pas n'est pas « remplacé » : le complément se calcule sur ce qui était attendu.
  for (let k = 0; k <= i.months; k++) {
    const from = k ? `${month(addMonths(plan.start, k))}-01` : plan.start;
    if (from > end) break;
    const m = month(from);
    const known = receipts.filter((f) => f.cents > 0 && month(f.date < plan.start ? plan.start : f.date) === m && [...RECEIPTS, "quote"].includes(f.kind)).reduce((s, f) => s + f.cents, 0);
    // Un nouveau chantier n'est pas payé avant le délai habituel : rien à ajouter avant.
    if (`${m}-28` < addDays(plan.start, base.termsDays)) continue;
    const missing = Math.round((base.monthlyBillingCents * i.activityPercent) / 100 - known);
    if (missing > 0) flows.push({ date: addDays(`${m}-15`, i.lateDays), cents: missing, vatCents: base.monthlyBillingCents ? Math.round((missing * base.monthlyVatCents) / base.monthlyBillingCents) : 0, kind: "activity", label: "Chantiers à venir, au rythme habituel" });
  }

  const sim = (date: string, cents: number, label: string, vat = 0) => { if (cents) flows.push({ date, cents, vatCents: vat, kind: "sim", label }); };
  if (i.hires > 0) for (let k = 0; k <= i.months; k++) {
    const pay = addMonths(i.hireFrom, k + 1);
    sim(pay, -i.hires * i.hireMonthlyCents, "Salaires des embauches");
    const extra = ttc(i.hires * i.hireRevenueCents);
    sim(addDays(pay, base.termsDays + i.lateDays), extra, "Facturation des embauches", vatOf(extra));
  }
  if (i.siteSaleCents || i.siteCostCents) {
    const sale = ttc(i.siteSaleCents), deposit = Math.round((sale * i.siteDepositPercent) / 100);
    sim(i.siteStart, deposit, "Acompte du nouveau chantier", vatOf(deposit));
    const steps = Math.max(Math.round(i.siteDays / 14), 1);
    for (let k = 0; k < steps; k++) sim(addDays(i.siteStart, Math.round(((k + 1) * i.siteDays) / steps)), -Math.round(i.siteCostCents / steps), "Coûts du nouveau chantier");
    sim(addDays(i.siteStart, i.siteDays + base.termsDays + i.lateDays), sale - deposit, "Solde du nouveau chantier", vatOf(sale - deposit));
  }
  if (i.loanCents) {
    sim(i.loanOn, i.loanCents, "Prêt reçu");
    for (let k = 1; k <= Math.min(i.loanMonths, i.months + 1); k++) sim(addMonths(i.loanOn, k), -monthlyPayment(i.loanCents, i.loanRatePercent, i.loanMonths), "Remboursement du prêt");
  }
  if (i.purchaseCents) { const paid = ttc(i.purchaseCents); flows.push({ date: i.purchaseOn, cents: -paid, vatCents: vatOf(paid), kind: "sim", label: "Achat de matériel" }); }

  const { likely: s } = cashScenarios({ ...plan, days, flows, quotes: [] });
  const negative: FinanceResult["negative"] = [];
  let open: FinanceResult["negative"][number] | null = null;
  for (const d of s.days) {
    if (d.balance >= 0) { open = null; continue; }
    if (!open) negative.push((open = { from: d.date, to: d.date, lowCents: d.balance }));
    open.to = d.date;
    open.lowCents = Math.min(open.lowCents, d.balance);
  }
  // Résultat hors TVA et hors emprunt ou investissement : ce que l'activité rapporte vraiment.
  const aside = ["Prêt reçu", "Remboursement du prêt", "Achat de matériel"];
  const months = [...new Set(s.days.map((d) => month(d.date)))].map((m) => {
    const list = s.flows.filter((f) => month(f.date) === m);
    return {
      month: m,
      inCents: list.filter((f) => f.cents > 0).reduce((a, f) => a + f.cents, 0),
      outCents: -list.filter((f) => f.cents < 0).reduce((a, f) => a + f.cents, 0),
      endCents: s.days.findLast((d) => month(d.date) === m)!.balance,
      resultCents: Math.round(list.filter((f) => f.kind !== "vat" && !aside.includes(f.label)).reduce((a, f) => a + f.cents - Math.sign(f.cents) * (taxed ? (f.vatCents ?? 0) : 0), 0)),
    };
  });
  const need = Math.max(-s.low.balance, 0);
  return { days: s.days, low: s.low, end: s.end, negative, needCents: need, cushionCents: Math.max(base.monthlyChargesCents - s.low.balance, 0), months, resultCents: months.reduce((a, m) => a + m.resultCents, 0) };
}
