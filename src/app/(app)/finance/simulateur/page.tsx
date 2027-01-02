import { notFound } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { canSeeCash } from "@/server/services/cash";
import { financeBase } from "@/server/services/finance-sim";
import { FinanceSimulator, type SimStart } from "@/components/finance-simulator";
import { LinkButton, PageHeader } from "@/components/ui";

export const metadata = { title: "Simulateur financier" };

/** Valeurs posées dans l'adresse par l'assistant (lib/assistant-views.ts). Montants en euros. */
function startOf(q: Record<string, string | string[] | undefined>, hourCents: number): SimStart | undefined {
  const n = (k: string, min: number, max: number) => { const v = typeof q[k] === "string" && q[k] !== "" ? Number(q[k]) : NaN; return Number.isFinite(v) ? Math.min(Math.max(v, min), max) : undefined; };
  const cents = (k: string) => { const v = n(k, 0, 100_000_000); return v == null ? undefined : Math.round(v * 100); };
  const keys: SimStart["keys"] = [], set: SimStart["set"] = {};
  const hires = n("embauches", 0, 50), cost = n("cout", 0, 300), sale = n("vente", 0, 500), billed = n("facture", 0, 100), buy = cents("achat"), loan = cents("pret"), site = cents("chantier"), late = n("retard", 0, 180), work = n("activite", 0, 300), spend = n("depenses", 0, 300), months = n("mois", 6, 12);
  if (hires) { keys.push("hire"); set.hires = Math.round(hires); const r = cents("rapporte"); if (r != null) set.hireRevenueCents = r; }
  if (buy || loan) { keys.push("machine"); set.purchaseCents = buy ?? 0; set.loanCents = loan ?? 0; const m = n("duree", 1, 240); if (m) set.loanMonths = Math.round(m); const rate = n("taux", 0, 30); if (rate != null) set.loanRatePercent = rate; }
  if (site) {
    keys.push("site");
    set.siteSaleCents = site;
    set.siteCostCents = (cents("depense") ?? 0) + Math.round((n("heures", 0, 100_000) ?? 0) * hourCents);
    const days = n("jours", 1, 730), deposit = n("acompte", 0, 100);
    if (days) set.siteDays = Math.round(days);
    if (deposit != null) set.siteDepositPercent = deposit;
    if (typeof q.debut === "string" && /^\d{4}-\d{2}-\d{2}$/.test(q.debut)) set.siteStart = q.debut;
  }
  if (late) { keys.push("late"); set.lateDays = Math.round(late); }
  if ((work != null && work !== 100) || (spend != null && spend !== 100)) { keys.push("drop"); set.activityPercent = work ?? 100; set.expensesPercent = spend ?? 100; }
  if (months) set.months = months > 9 ? 12 : months > 6 ? 9 : 6;
  // Revenu par mois donné d'un bloc : les curseurs à l'heure disent la même chose.
  const earns = cents("rapporte"), sold = earns ? { sale: Math.round(earns / 100 / 151.67 / 0.75), billed: 75 } : earns === 0 ? { billed: 0 } : {};
  return keys.length ? { keys, set, hour: { ...sold, ...(cost != null && { cost }), ...(sale != null && { sale }), ...(billed != null && { billed }) } } : undefined;
}

export default async function FinanceSimPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireCtx();
  if (!canSeeCash(ctx)) notFound();
  const q = await searchParams;
  const { base, risks, hireMonthlyCents, configured, assumptions } = await financeBase(ctx);
  return (
    <>
      <PageHeader title="Simulateur" subtitle="Vos vrais chiffres. Choisissez une question, bougez les curseurs, la courbe répond." actions={<><LinkButton href="/simulations">Simulations gardées</LinkButton><LinkButton href="/finance/cash">Trésorerie</LinkButton></>} />
      <FinanceSimulator base={base} risks={risks} hireMonthlyCents={hireMonthlyCents} configured={configured} assumptions={assumptions} initial={startOf(q, Math.round(hireMonthlyCents / 151.67))} />
    </>
  );
}
