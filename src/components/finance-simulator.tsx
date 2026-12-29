"use client";
import Link from "@/components/link";
import { useMemo, useState } from "react";
import { saveFinanceAction } from "@/app/_actions/insights";
import { defaultFinance, simulateFinance, type FinanceBase, type FinanceInputs } from "@/lib/finance-sim";
import { dateFr } from "@/lib/format";
import { ActionForm } from "./action-form";
import { CashChart } from "./cash-chart";
import { DateField, NumField } from "./sim-fields";
import { Badge, Card, Empty, Field, Stat, Table, Td } from "./ui";

const eur = (c: number) => `${Math.round(c / 100).toLocaleString("fr-FR").replace("-", "−")} €`;
const RISK = { high: { tone: "red" as const, label: "Élevé" }, medium: { tone: "amber" as const, label: "À surveiller" }, low: { tone: "green" as const, label: "Faible" } };
type Risk = { clientId: string; name: string; dueCents: number; overdueCents: number; level: keyof typeof RISK; why: string[] };

const PRESETS: { label: string; hint: string; make: (d: FinanceInputs, risks: Risk[]) => Partial<FinanceInputs> }[] = [
  { label: "Activité en baisse", hint: "30 % de chantiers en moins", make: () => ({ activityPercent: 70 }) },
  { label: "Clients en retard", hint: "30 jours de plus", make: () => ({ lateDays: 30 }) },
  { label: "Un client ne paie pas", hint: "le plus risqué", make: (_, r) => ({ unpaidClients: r[0] ? [r[0].clientId] : [] }) },
  { label: "Prix en hausse", hint: "dépenses + 10 %", make: () => ({ expensesPercent: 110 }) },
];

/** La trésorerie réelle, plus des hypothèses. Rien n'est modifié dans l'entreprise. */
export function FinanceSimulator({ base, risks, hireMonthlyCents, configured, assumptions }: { base: FinanceBase; risks: Risk[]; hireMonthlyCents: number; configured: boolean; assumptions: string[] }) {
  const start = useMemo(() => ({ ...defaultFinance(base.plan.start), hireMonthlyCents }), [base, hireMonthlyCents]);
  const [i, setI] = useState<FinanceInputs>(start);
  const set = (p: Partial<FinanceInputs>) => setI((x) => ({ ...x, ...p }));
  const now = useMemo(() => simulateFinance(base, { ...start, months: i.months }), [base, start, i.months]);
  const r = useMemo(() => simulateFinance(base, i), [base, i]);
  const changed = JSON.stringify({ ...i, months: 0 }) !== JSON.stringify({ ...start, months: 0 });
  const diff = (a: number, b: number) => (changed && a !== b ? `${a > b ? "+" : ""}${eur(a - b)} par rapport à aujourd'hui` : undefined);
  const pill = "press rounded-full border border-line-2 px-3 py-1.5 text-sm font-medium hover:bg-soft aria-pressed:border-brand aria-pressed:bg-brand aria-pressed:text-white";
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {([6, 9, 12] as const).map((m) => <button key={m} type="button" aria-pressed={i.months === m} onClick={() => set({ months: m })} className={pill}>{m} mois</button>)}
        <span aria-hidden className="mx-1 h-6 border-l border-line-2" />
        {PRESETS.filter((p) => p.label !== "Un client ne paie pas" || risks.length).map((p) => <button key={p.label} type="button" title={p.hint} onClick={() => setI({ ...start, months: i.months, ...p.make(start, risks) })} className={pill}>{p.label}</button>)}
        {changed && <button type="button" onClick={() => setI({ ...start, months: i.months })} className="text-sm font-medium text-accent hover:underline">Tout remettre à zéro</button>}
      </div>
      {!configured && <p className="rounded-xl border border-warn-line bg-warn-soft px-4 py-3 text-sm"><b className="font-semibold">Le solde de votre compte manque.</b> La courbe montre seulement les variations. <Link href="/finance/cash" className="font-medium text-accent hover:underline">Le renseigner</Link></p>}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Point le plus bas" value={eur(r.low.balance)} tone={configured && r.low.balance < 0 ? "danger" : undefined} hint={`le ${dateFr(r.low.date)}`} />
        <Stat label={`Dans ${i.months} mois`} value={eur(r.end)} hint={diff(r.end, now.end)} />
        <Stat label="Financement à trouver" value={configured ? eur(r.needCents) : "—"} tone={configured && r.needCents ? "danger" : undefined} hint={!configured ? "solde à renseigner" : r.cushionCents ? `${eur(r.cushionCents)} avec un mois de charges d'avance` : "un mois de charges d'avance assuré"} />
        <Stat label="Résultat HT" value={eur(r.resultCents)} tone={r.resultCents < 0 ? "danger" : undefined} hint={diff(r.resultCents, now.resultCents) ?? "encaissements moins dépenses"} />
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[1fr_340px]">
        <div className="space-y-4">
          <Card title="Trésorerie">
            <CashChart relative={!configured} series={[{ key: "likely", label: changed ? "Avec vos hypothèses" : "Situation actuelle", days: r.days }, ...(changed ? [{ key: "careful" as const, label: "Situation actuelle", days: now.days }] : [])]} />
            {configured && r.negative.length > 0 && (
              <ul className="mt-4 space-y-1 text-sm">{r.negative.slice(0, 6).map((n) => <li key={n.from}><b className="font-semibold text-danger">Compte négatif</b> du {dateFr(n.from)} au {dateFr(n.to)}, jusqu&apos;à {eur(n.lowCents)}</li>)}</ul>
            )}
          </Card>
          <Card title="Mois par mois">
            <Table head={["Mois", "Entrées", "Sorties", "Résultat HT", "Solde"]}>
              {r.months.map((m) => <tr key={m.month}><Td className="font-medium capitalize">{dateFr(`${m.month}-01`, { month: "long", year: "numeric" })}</Td><Td className="tabular-nums">{eur(m.inCents)}</Td><Td className="tabular-nums">{eur(m.outCents)}</Td><Td className={`tabular-nums ${m.resultCents < 0 ? "text-danger" : ""}`}>{eur(m.resultCents)}</Td><Td className={`font-semibold tabular-nums ${m.endCents < 0 ? "text-danger" : ""}`}>{eur(m.endCents)}</Td></tr>)}
            </Table>
          </Card>
          <Card title="Risque d'impayé">
            {risks.length ? (
              <ul className="divide-y divide-line text-sm">
                {risks.slice(0, 12).map((c) => (
                  <li key={c.clientId} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
                    <Badge tone={RISK[c.level].tone}>{RISK[c.level].label}</Badge>
                    <span className="min-w-0 flex-1 basis-48"><Link href={`/clients/${c.clientId}`} className="font-semibold hover:underline">{c.name}</Link><span className="block text-ink-2">{c.why.join(", ") || "rien à signaler"}</span></span>
                    <b className="font-semibold tabular-nums">{eur(c.dueCents)}</b>
                    <label className="flex items-center gap-1.5"><input type="checkbox" checked={i.unpaidClients.includes(c.clientId)} onChange={(e) => set({ unpaidClients: e.target.checked ? [...i.unpaidClients, c.clientId] : i.unpaidClients.filter((x) => x !== c.clientId) })} className="h-4 w-4 accent-[var(--color-brand)]" />ne paie pas</label>
                  </li>
                ))}
              </ul>
            ) : <Empty>Personne ne vous doit d&apos;argent.</Empty>}
          </Card>
        </div>
        <div className="space-y-4">
          <Card title="Hypothèses">
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <NumField label="Chantiers à venir" unit="% de l'habitude" max={300} value={i.activityPercent} onChange={(n) => set({ activityPercent: n })} />
                <NumField label="Dépenses" unit="%" max={300} value={i.expensesPercent} onChange={(n) => set({ expensesPercent: n })} />
                <NumField label="Clients en retard" unit="jours de plus" max={180} value={i.lateDays} onChange={(n) => set({ lateDays: Math.round(n) })} />
              </div>
              <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={i.withQuotes} onChange={(e) => set({ withQuotes: e.target.checked })} className="mt-0.5 h-4 w-4 accent-[var(--color-brand)]" />Compter les devis en attente, selon vos chances de signature</label>
              <details open={i.siteSaleCents > 0 || undefined}><summary className="cursor-pointer text-sm font-medium text-accent">Ajouter un chantier</summary>
                <div className="mt-2 grid grid-cols-2 gap-3">
                  <NumField label="Prix HT" unit="€" scale={100} value={i.siteSaleCents} onChange={(n) => set({ siteSaleCents: n })} />
                  <NumField label="Coûts" unit="€" scale={100} value={i.siteCostCents} onChange={(n) => set({ siteCostCents: n })} />
                  <DateField label="Début" value={i.siteStart} onChange={(d) => set({ siteStart: d })} />
                  <NumField label="Durée" unit="jours" min={1} max={730} value={i.siteDays} onChange={(n) => set({ siteDays: Math.round(n) })} />
                  <NumField label="Acompte" unit="%" max={100} value={i.siteDepositPercent} onChange={(n) => set({ siteDepositPercent: n })} />
                </div>
              </details>
              <details><summary className="cursor-pointer text-sm font-medium text-accent">Embaucher</summary>
                <div className="mt-2 grid grid-cols-2 gap-3">
                  <NumField label="Personnes" max={50} value={i.hires} onChange={(n) => set({ hires: Math.round(n) })} />
                  <DateField label="À partir du" value={i.hireFrom} onChange={(d) => set({ hireFrom: d })} />
                  <NumField label="Coût par mois" unit="€" scale={100} value={i.hireMonthlyCents} onChange={(n) => set({ hireMonthlyCents: n })} />
                  <NumField label="Facturé par mois" unit="€ HT" scale={100} value={i.hireRevenueCents} onChange={(n) => set({ hireRevenueCents: n })} />
                </div>
              </details>
              <details><summary className="cursor-pointer text-sm font-medium text-accent">Emprunter ou acheter du matériel</summary>
                <div className="mt-2 grid grid-cols-2 gap-3">
                  <NumField label="Prêt" unit="€" scale={100} value={i.loanCents} onChange={(n) => set({ loanCents: n })} />
                  <DateField label="Reçu le" value={i.loanOn} onChange={(d) => set({ loanOn: d })} />
                  <NumField label="Sur" unit="mois" min={1} max={240} value={i.loanMonths} onChange={(n) => set({ loanMonths: Math.round(n) })} />
                  <NumField label="Taux" unit="% par an" max={30} value={i.loanRatePercent} onChange={(n) => set({ loanRatePercent: n })} />
                  <NumField label="Achat" unit="€ HT" scale={100} value={i.purchaseCents} onChange={(n) => set({ purchaseCents: n })} />
                  <DateField label="Payé le" value={i.purchaseOn} onChange={(d) => set({ purchaseOn: d })} />
                </div>
              </details>
            </div>
          </Card>
          <Card title="Garder ce scénario">
            <ActionForm action={saveFinanceAction} offline={{ form: "finance_save", label: "Scénario financier" }} submit="Enregistrer pour comparer" variant="secondary">
              <input type="hidden" name="inputs" value={JSON.stringify(i)} />
              <Field label="Nom" name="name" required maxLength={120} placeholder="Ex. deux embauches en mars" />
            </ActionForm>
            <Link href="/simulations" className="mt-2 inline-block text-sm font-medium text-accent hover:underline">Voir les scénarios enregistrés</Link>
          </Card>
          <Card title="D'où viennent les chiffres"><ul className="list-disc space-y-1.5 pl-5 text-sm">{assumptions.map((a) => <li key={a}>{a}</li>)}<li>Une prévision, pas une garantie : elle vaut ce que valent les données enregistrées</li></ul></Card>
        </div>
      </div>
    </div>
  );
}
