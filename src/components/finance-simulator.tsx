"use client";
import Link from "@/components/link";
import { useMemo, useState } from "react";
import { CalendarX2, HardHat, Sparkles, TrendingDown, Truck, UserPlus, type LucideIcon } from "lucide-react";
import { saveFinanceAction } from "@/app/_actions/insights";
import { askAssistant } from "@/lib/assistant";
import { defaultFinance, simulateFinance, type FinanceBase, type FinanceInputs } from "@/lib/finance-sim";
import { dateFr } from "@/lib/format";
import { addDays } from "@/lib/workdays";
import { ActionForm } from "./action-form";
import { AddPanel } from "./add-panel";
import { MoneyCurve } from "./money-curve";
import { Slider } from "./slider";
import { Badge, Card, Field, Table, Td } from "./ui";

const eur = (c: number) => `${Math.round(c / 100).toLocaleString("fr-FR").replace("-", "−")} €`;
const RISK = { high: { tone: "red" as const, label: "Élevé" }, medium: { tone: "amber" as const, label: "À surveiller" }, low: { tone: "green" as const, label: "Faible" } };
type Risk = { clientId: string; name: string; dueCents: number; overdueCents: number; level: keyof typeof RISK; why: string[] };
type Key = "hire" | "machine" | "site" | "late" | "drop";
/** Heures payées par mois à 35 h par semaine. */
const HOURS = 151.67;

const IDEAS: { key: Key; label: string; icon: LucideIcon; paid?: string; with: string }[] = [
  { key: "hire", label: "Embaucher", icon: UserPlus, paid: "L'embauche est rentable", with: "En embauchant" },
  { key: "machine", label: "Acheter une machine", icon: Truck, with: "En achetant" },
  { key: "site", label: "Prendre un gros chantier", icon: HardHat, paid: "Le chantier a tout remboursé", with: "Avec ce chantier" },
  { key: "late", label: "Un client paie en retard", icon: CalendarX2, with: "S'ils paient en retard" },
  { key: "drop", label: "Moins de travail", icon: TrendingDown, with: "Avec moins de travail" },
];

/** Chiffres donnés par l'assistant : les questions choisies et les curseurs déjà placés. */
export interface SimStart { keys: Key[]; set: Partial<FinanceInputs>; hour: Partial<{ cost: number; sale: number; billed: number }> }

/** La trésorerie réelle de l'entreprise, une question à la fois, des curseurs, et la courbe qui suit. Rien n'est modifié dans l'entreprise. */
export function FinanceSimulator({ base, risks, hireMonthlyCents, configured, assumptions, initial }: { initial?: SimStart; base: FinanceBase; risks: Risk[]; hireMonthlyCents: number; configured: boolean; assumptions: string[] }) {
  const start = useMemo(() => ({ ...defaultFinance(base.plan.start), hireMonthlyCents }), [base, hireMonthlyCents]);
  const [on, setOn] = useState<Key[]>(initial?.keys.length ? initial.keys : ["hire"]);
  const [mix, setMix] = useState((initial?.keys.length ?? 0) > 1);
  // Embauche : on raisonne à l'heure, comme sur un devis ; le mois s'en déduit.
  const [hour, setHour] = useState({ cost: Math.round(hireMonthlyCents / HOURS / 100), sale: 55, billed: 75, ...initial?.hour });
  const revenue = (h: typeof hour) => Math.round(h.sale * HOURS * (h.billed / 100) * 100);
  const example = (k: Key): Partial<FinanceInputs> => k === "hire" ? { hires: 1, hireMonthlyCents: Math.round(hour.cost * HOURS * 100), hireRevenueCents: revenue(hour) }
    : k === "machine" ? { purchaseCents: 20_000_00, loanCents: 20_000_00 }
    : k === "site" ? { siteSaleCents: 40_000_00, siteCostCents: 28_000_00, siteDays: 60 }
    : k === "late" ? { lateDays: 30 } : { activityPercent: 70 };
  const [i, setI] = useState<FinanceInputs>(() => Object.assign({}, start, ...on.map(example), initial?.set));
  const set = (p: Partial<FinanceInputs>) => setI((x) => ({ ...x, ...p }));
  const compose = (keys: Key[], months = i.months, withQuotes = i.withQuotes) => { setOn(keys); setI(Object.assign({}, start, { months, withQuotes }, ...keys.map(example))); };
  const pick = (k: Key) => {
    if (!mix) return compose([k]);
    if (!on.includes(k)) { setOn([...on, k]); return set(example(k)); }
    if (on.length > 1) compose(on.filter((x) => x !== k));
  };
  const setCost = (p: Partial<typeof hour>) => { const h = { ...hour, ...p }; setHour(h); set({ hireMonthlyCents: Math.round(h.cost * HOURS * 100), hireRevenueCents: revenue(h) }); };

  const now = useMemo(() => simulateFinance(base, { ...start, months: i.months, withQuotes: i.withQuotes }), [base, start, i.months, i.withQuotes]);
  const r = useMemo(() => simulateFinance(base, i), [base, i]);
  const worse = useMemo(() => simulateFinance(base, { ...i, activityPercent: i.activityPercent * 0.8, lateDays: i.lateDays + 30, hireRevenueCents: Math.round(i.hireRevenueCents * 0.8) }), [base, i]);

  const only = on.length === 1 ? IDEAS.find((x) => x.key === on[0])! : null;
  const plural = i.hires > 1;
  const title = !only ? "Et si tout arrivait en même temps ?"
    : only.key === "hire" ? (plural ? `Et si j'embauchais ${i.hires <= 10 ? ["", "", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix"][i.hires] : i.hires} personnes ?` : "Et si j'embauchais ?")
    : only.key === "machine" ? "Et si j'achetais une machine ?" : only.key === "site" ? "Et si je prenais un gros chantier ?" : only.key === "late" ? "Et si mes clients payaient en retard ?" : "Et si j'avais moins de travail ?";
  // Rentable : le jour où l'on repasse au-dessus de « sans rien changer », et où l'on y reste.
  const diffs = r.days.map((d, k) => d.balance - now.days[k].balance), last = diffs.findLastIndex((d) => d < 0);
  const mark = only?.paid && last > 0 && last < diffs.length - 3 && diffs[diffs.length - 1] > 0 ? { i: last + 1, label: only.paid } : undefined;
  const gain = r.end - now.end, endOn = dateFr(r.days[r.days.length - 1].date, { month: "long", year: "numeric" });
  const less = `${eur(Math.abs(gain))} de ${gain >= 0 ? "plus" : "moins"} en banque en ${endOn}`;
  const verdict = !configured ? { tone: "text-ink", head: gain >= 0 ? "Vous y gagnez." : "Cela vous coûte.", text: `${less[0].toUpperCase()}${less.slice(1)}.` }
    : r.low.balance < 0 ? { tone: "text-danger", head: now.low.balance < 0 ? "Attention, le compte est déjà juste." : "Pas dans ces conditions.", text: `Votre compte passerait sous zéro le ${dateFr(r.negative[0].from, { day: "numeric", month: "long" })}. Il manquerait ${eur(r.needCents)}.` }
    : worse.low.balance < 0 ? { tone: "text-warn", head: "Possible, mais risqué.", text: `Si ça va moins bien, il manquerait ${eur(worse.needCents)}. Sinon, ${less}.` }
    : { tone: "text-ok", head: "Oui, ça passe.", text: mark ? `Rentable dès le ${dateFr(r.days[mark.i].date, { day: "numeric", month: "long" })}, avec ${less}.` : `Au plus bas, il reste ${eur(r.low.balance)}. ${less[0].toUpperCase()}${less.slice(1)}.` };

  const weeks = (d: string) => Math.max(Math.round((Date.parse(d) - Date.parse(base.plan.start)) / 604_800_000), 0);
  const when = (label: string, value: string, change: (d: string) => void) => <Slider key={label} label={label} value={weeks(value)} max={40} text={dateFr(value, { day: "numeric", month: "short" })} onChange={(w) => change(addDays(base.plan.start, w * 7))} />;
  const money = (label: string, cents: number, max: number, change: (c: number) => void, step = 500) => <Slider key={label} label={label} value={cents / 100} max={max} step={step} unit="€" top={100_000_000} onChange={(v) => change(Math.round(v * 100))} />;
  const more = {
    hire: [<Slider key="n" label="Personnes" value={i.hires} min={1} max={10} top={50} onChange={(v) => set({ hires: Math.round(v) })} />, <Slider key="c" label="Coût d'une heure, charges comprises" value={hour.cost} min={12} max={70} top={300} unit="€" onChange={(v) => setCost({ cost: v })} />, <Slider key="s" label="Heure vendue au client, HT" value={hour.sale} max={120} top={500} unit="€" onChange={(v) => setCost({ sale: v })} />, <Slider key="b" label="Temps facturé" value={hour.billed} max={100} top={100} step={5} unit="%" onChange={(v) => setCost({ billed: v })} />, when("Arrivée le", i.hireFrom, (d) => set({ hireFrom: d }))],
    machine: [money("Prix, HT", i.purchaseCents, 150_000, (c) => set({ purchaseCents: c })), money("Dont payé par un prêt", i.loanCents, 150_000, (c) => set({ loanCents: c })), <Slider key="m" label="Prêt sur" value={i.loanMonths} min={6} max={84} top={240} step={6} unit="mois" onChange={(v) => set({ loanMonths: Math.max(Math.round(v), 1) })} />, <Slider key="r" label="Taux par an" value={i.loanRatePercent} max={12} top={30} step={0.1} unit="%" onChange={(v) => set({ loanRatePercent: v })} />, when("Achat le", i.purchaseOn, (d) => set({ purchaseOn: d, loanOn: d }))],
    site: [money("Prix de vente, HT", i.siteSaleCents, 200_000, (c) => set({ siteSaleCents: c }), 1000), money("Ce qu'il vous coûte", i.siteCostCents, 200_000, (c) => set({ siteCostCents: c }), 1000), <Slider key="a" label="Acompte" value={i.siteDepositPercent} max={100} top={100} step={5} unit="%" onChange={(v) => set({ siteDepositPercent: v })} />, <Slider key="d" label="Durée" value={i.siteDays} min={7} max={240} top={730} unit="jours" onChange={(v) => set({ siteDays: Math.max(Math.round(v), 1) })} />, when("Début le", i.siteStart, (d) => set({ siteStart: d }))],
    late: [<Slider key="l" label="Retard de tous vos clients" value={i.lateDays} max={120} top={180} step={5} unit="jours" onChange={(v) => set({ lateDays: Math.round(v) })} />],
    drop: [<Slider key="a" label="Chantiers à venir, par rapport à d'habitude" value={i.activityPercent} max={150} top={300} step={5} unit="%" onChange={(v) => set({ activityPercent: v })} />, <Slider key="e" label="Vos dépenses, par rapport à d'habitude" value={i.expensesPercent} max={150} top={300} step={5} unit="%" onChange={(v) => set({ expensesPercent: v })} />],
  } satisfies Record<Key, React.ReactNode[]>;

  return (
    <div className="space-y-5">
      <div className="-mx-1 flex gap-2.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none] xl:flex-wrap" role="group" aria-label="Votre question">
        {IDEAS.map(({ key, label, icon: Icon }) => <button key={key} type="button" aria-pressed={on.includes(key)} onClick={() => pick(key)} className="press flex min-h-12 shrink-0 items-center gap-2.5 rounded-2xl border border-line-2 px-4 text-[15px] font-semibold hover:bg-soft aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-paper"><Icon size={19} aria-hidden />{label}</button>)}
        <label className="flex min-h-12 shrink-0 cursor-pointer items-center gap-2 px-2 text-[15px]"><input type="checkbox" checked={mix} onChange={(e) => { setMix(e.target.checked); if (!e.target.checked && on.length > 1) compose([on[0]]); }} className="h-5 w-5 accent-[var(--color-brand)]" />En choisir plusieurs</label>
      </div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 max-w-4xl" aria-live="polite">
          <h2 className="text-[2rem] font-semibold leading-tight tracking-[-0.04em] text-balance md:text-5xl">{title}</h2>
          <p className="mt-2.5 text-lg md:text-xl"><b className={`font-semibold ${verdict.tone}`}>{verdict.head}</b> <span className="text-ink-2">{verdict.text}</span></p>
        </div>
        <button type="button" onClick={() => askAssistant(`${title} Le simulateur répond : « ${verdict.head} ${verdict.text} » Explique-moi simplement pourquoi, et ce que je peux faire.`)} className="press flex min-h-12 items-center gap-2 rounded-2xl border border-line-2 bg-paper px-4 text-[15px] font-semibold hover:bg-soft"><Sparkles size={18} aria-hidden />M&apos;expliquer</button>
      </div>
      {!configured && <p className="rounded-xl border border-warn-line bg-warn-soft px-4 py-3 text-[15px]"><b className="font-semibold">Il me manque le solde de votre compte.</b> La courbe part de zéro et montre seulement ce qui change. <Link href="/finance/cash" className="font-semibold text-accent underline">Me le donner</Link></p>}
      <MoneyCurve title={configured ? "Votre argent en banque" : "Ce qui change sur votre compte"} relative={!configured} main={{ label: only?.with ?? "Tout en même temps", days: r.days }} compare={{ label: "Sans rien changer", days: now.days }} worse={{ label: "Si ça va moins bien", days: worse.days }} mark={mark} />
      <section aria-label="Vos réglages" className="card p-4 sm:p-6">
        <div className="grid gap-x-10 gap-y-6 sm:grid-cols-2 xl:grid-cols-4">
          {on.flatMap((k) => more[k].map((s, n) => <div key={`${k}${n}`}>{s}</div>))}
          <Slider label="Regarder sur" value={i.months} min={6} max={12} step={3} unit="mois" text={`${i.months} mois`} onChange={(v) => set({ months: v as 6 | 9 | 12 })} />
        </div>
        {on.includes("late") && risks.length > 0 && (
          <fieldset className="mt-6 border-t border-line pt-5"><legend className="sr-only">Clients qui ne paieraient pas du tout</legend>
            <p className="mb-3 text-[15px] font-semibold">Et si l&apos;un d&apos;eux ne payait pas du tout ?</p>
            <ul className="grid gap-2.5 lg:grid-cols-2">
              {risks.slice(0, 12).map((c) => (
                <li key={c.clientId}><label className="flex h-full cursor-pointer items-center gap-3 rounded-2xl border border-line p-3.5 has-checked:border-ink has-checked:bg-soft">
                  <input type="checkbox" checked={i.unpaidClients.includes(c.clientId)} onChange={(e) => set({ unpaidClients: e.target.checked ? [...i.unpaidClients, c.clientId] : i.unpaidClients.filter((x) => x !== c.clientId) })} className="h-5 w-5 shrink-0 accent-[var(--color-brand)]" />
                  <span className="min-w-0 flex-1"><b className="font-semibold">{c.name}</b><span className="block text-sm text-ink-2">{c.why.join(", ") || "rien à signaler"}</span></span>
                  <span className="shrink-0 text-right"><b className="block font-semibold tabular-nums">{eur(c.dueCents)}</b><Badge tone={RISK[c.level].tone}>{RISK[c.level].label}</Badge></span>
                </label></li>
              ))}
            </ul>
          </fieldset>
        )}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <label className="flex cursor-pointer items-center gap-2.5 text-[15px]"><input type="checkbox" checked={i.withQuotes} onChange={(e) => set({ withQuotes: e.target.checked })} className="h-5 w-5 accent-[var(--color-brand)]" />Compter les devis en attente, selon vos chances de signature</label>
          <AddPanel label="Garder cette simulation" variant="secondary">
            <ActionForm action={saveFinanceAction} offline={{ form: "finance_save", label: "Scénario financier" }} submit="Enregistrer pour comparer">
              <input type="hidden" name="inputs" value={JSON.stringify(i)} />
              <Field label="Nom" name="name" required maxLength={120} placeholder="Deux embauches en mars" />
            </ActionForm>
            <Link href="/simulations" className="mt-4 inline-block text-[15px] font-medium text-accent hover:underline">Voir les simulations gardées</Link>
          </AddPanel>
        </div>
        <p className="mt-3 text-sm text-ink-2">Les valeurs de départ sont des exemples, à régler. Rien n&apos;est modifié dans votre entreprise.</p>
      </section>
      <Card>
        <details><summary className="cursor-pointer text-[15px] font-semibold">Mois par mois</summary><div className="mt-3">
          <Table head={["Mois", "Entrées", "Sorties", "Résultat HT", "Solde"]}>
            {r.months.map((m) => <tr key={m.month}><Td className="font-medium capitalize">{dateFr(`${m.month}-01`, { month: "long", year: "numeric" })}</Td><Td className="tabular-nums">{eur(m.inCents)}</Td><Td className="tabular-nums">{eur(m.outCents)}</Td><Td className={`tabular-nums ${m.resultCents < 0 ? "text-danger" : ""}`}>{eur(m.resultCents)}</Td><Td className={`font-semibold tabular-nums ${configured && m.endCents < 0 ? "text-danger" : ""}`}>{eur(m.endCents)}</Td></tr>)}
          </Table>
          {configured && r.negative.length > 0 && <ul className="mt-4 space-y-1 text-sm">{r.negative.slice(0, 6).map((x) => <li key={x.from}><b className="font-semibold text-danger">Compte négatif</b> du {dateFr(x.from)} au {dateFr(x.to)}, jusqu&apos;à {eur(x.lowCents)}</li>)}</ul>}
        </div></details>
        <details className="mt-4 border-t border-line pt-4"><summary className="cursor-pointer text-[15px] font-semibold">D&apos;où viennent les chiffres</summary><ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm">{assumptions.map((a) => <li key={a}>{a}</li>)}<li>« Si ça va moins bien » : 20 % de chantiers et d&apos;heures vendues en moins, et des clients qui paient 30 jours plus tard</li><li>Une prévision, pas une garantie : elle vaut ce que valent les données enregistrées</li></ul></details>
      </Card>
    </div>
  );
}
