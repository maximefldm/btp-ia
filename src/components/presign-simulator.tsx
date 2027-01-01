"use client";
import Link from "@/components/link";
import { useMemo, useState } from "react";
import { savePresignAction } from "@/app/_actions/insights";
import type { PresignSetup } from "@/server/services/presign";
import { SCENARIOS, simulatePresign, type PresignInputs, type ScenarioKey } from "@/lib/presign";
import { dateFr } from "@/lib/format";
import { addDays } from "@/lib/workdays";
import { ActionForm } from "./action-form";
import { Slider } from "./slider";
import { Badge, Card, Field, KeyPoints } from "./ui";

const eur = (c: number) => `${Math.round(c / 100).toLocaleString("fr-FR").replace("-", "−")} €`;
const LEVEL = { good: { tone: "green" as const, label: "Bonne" }, medium: { tone: "amber" as const, label: "Moyenne" }, low: { tone: "red" as const, label: "Faible" } };

/** Trois scénarios recalculés à chaque frappe. Rien n'est modifié dans le devis ni dans le planning. */
export function PresignSimulator({ setup }: { setup: PresignSetup }) {
  const [i, setI] = useState<PresignInputs>(setup.inputs);
  const set = (p: Partial<PresignInputs>) => setI((x) => ({ ...x, ...p }));
  const factor = (k: ScenarioKey, p: Partial<{ hours: number; purchases: number }>) => setI((x) => ({ ...x, factors: { ...x.factors, [k]: { ...x.factors[k], ...p } } }));
  const r = useMemo(() => simulatePresign(i, setup.free), [i, setup.free]);
  // Le curseur de date part du premier des deux : aujourd'hui, ou le début prévu au devis.
  const [first] = useState(() => { const now = new Date().toISOString().slice(0, 10); return setup.inputs.startDate < now ? setup.inputs.startDate : now; });
  const weeks = Math.max(Math.round((Date.parse(i.startDate) - Date.parse(first)) / 604_800_000), 0);
  const money = (label: string, cents: number, max: number, change: (c: number) => void, step = 500) => <Slider label={label} value={cents / 100} max={max} step={step} unit="€" top={100_000_000} onChange={(v) => change(Math.round(v * 100))} />;
  const rows: [string, (s: (typeof r.scenarios)[number]) => string][] = [
    ["Jours ouvrés", (s) => `${s.days} j`], ["Fin", (s) => dateFr(s.end).replace(/\/20(\d\d)$/, "/$1")], ["Heures", (s) => `${Math.round(s.hours).toLocaleString("fr-FR")} h`],
    ["Main-d'œuvre", (s) => eur(s.laborCents)], ["Achats", (s) => eur(s.purchasesCents)], ["Sous-traitance", (s) => eur(s.subcontractCents)], ["Matériel", (s) => eur(s.equipmentCents)], ["Frais généraux", (s) => eur(s.overheadCents)],
    ["Coût total", (s) => eur(s.costCents)], ["Argent à avancer", (s) => eur(s.advanceCents)], ["Une semaine de retard", (s) => `−${eur(s.weekDelayCents)}`],
  ];
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[380px_1fr]">
      <Card title="Vos réglages">
        <div className="space-y-5">
          {money("Prix de vente, HT", i.saleCents, 200_000, (c) => set({ saleCents: c }))}
          <Slider label="Heures prévues" unit="h" max={1000} top={100_000} value={i.laborHours} onChange={(n) => set({ laborHours: n })} />
          <Slider label="Personnes" min={1} max={12} top={200} value={i.crew} onChange={(n) => set({ crew: Math.round(n) })} />
          {money("Achats", i.purchasesCents, 100_000, (c) => set({ purchasesCents: c }))}
          <Slider label="Début" max={40} value={weeks} text={dateFr(i.startDate, { day: "numeric", month: "short" })} onChange={(w) => set({ startDate: addDays(first, w * 7) })} />
        </div>
        <details className="mt-5 border-t border-line pt-4">
          <summary className="cursor-pointer text-[15px] font-semibold">Affiner</summary>
          <div className="mt-4 space-y-5">
            {money("Coût d'une heure", i.hourlyCostCents, 80, (c) => set({ hourlyCostCents: c }), 1)}
            {money("Sous-traitance", i.subcontractCents, 100_000, (c) => set({ subcontractCents: c }))}
            {money("Matériel, location", i.equipmentCents, 20_000, (c) => set({ equipmentCents: c }), 100)}
            <Slider label="Frais généraux" unit="%" max={50} top={80} value={i.overheadPercent} onChange={(n) => set({ overheadPercent: n })} />
            <Slider label="Acompte" unit="%" max={100} top={100} step={5} value={i.depositPercent} onChange={(n) => set({ depositPercent: n })} />
            <Slider label="Jours d'attente (séchage, intempéries, autres corps d'état)" max={60} top={365} value={i.idleDays} onChange={(n) => set({ idleDays: Math.round(n) })} />
            {money("Pénalité par jour de retard", i.delayDayCents, 1000, (c) => set({ delayDayCents: c }), 10)}
            {SCENARIOS.map((s) => (
              <div key={s.key} className="space-y-5 border-t border-line pt-4">
                <Slider label={`${s.label} : heures`} unit="%" min={30} max={200} top={500} step={5} value={Math.round(i.factors[s.key].hours * 100)} onChange={(n) => factor(s.key, { hours: n / 100 })} />
                <Slider label={`${s.label} : achats`} unit="%" min={30} max={200} top={500} step={5} value={Math.round(i.factors[s.key].purchases * 100)} onChange={(n) => factor(s.key, { purchases: n / 100 })} />
              </div>
            ))}
          </div>
        </details>
      </Card>

      <div className="space-y-4">
        <p role="status" className={`rounded-xl border px-5 py-4 text-lg font-semibold sm:text-xl ${{ ok: "border-ok-line bg-ok-soft", warn: "border-warn-line bg-warn-soft", bad: "border-danger-line bg-danger-soft" }[r.verdict.tone]}`}>{r.verdict.text}</p>
        <Card title="Trois scénarios">
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            {r.scenarios.map((s, k) => (
              <div key={s.key} className={`min-w-0 rounded-xl border p-2.5 sm:p-3.5 ${s.key === "central" ? "border-accent-line bg-accent-soft" : "border-line"}`}>
                <h3 className="text-sm font-semibold tracking-normal">{SCENARIOS[k].label}</h3>
                <p className="hidden text-xs text-ink-2 sm:block">{SCENARIOS[k].hint}</p>
                <p className={`mt-2 text-lg font-semibold leading-tight tabular-nums sm:text-2xl ${s.marginCents < 0 ? "text-danger" : ""}`}>{eur(s.marginCents)}</p>
                <p className="text-xs text-ink-2">de marge{s.marginRate != null ? `, ${Math.round(s.marginRate * 100)} %` : ""}</p>
              </div>
            ))}
          </div>
          <details className="mt-4"><summary className="cursor-pointer text-[15px] font-semibold">Voir le détail</summary><div className="mt-2 overflow-x-auto">
            <table className="w-full text-[13px] sm:text-sm">
              <thead className="sr-only"><tr><th>Ligne</th>{SCENARIOS.map((s) => <th key={s.key}>{s.label}</th>)}</tr></thead>
              <tbody className="divide-y divide-line">
                {rows.map(([label, f]) => <tr key={label}><th scope="row" className="py-2 pr-2 text-left font-normal text-ink-2">{label}</th>{r.scenarios.map((s) => <td key={s.key} className="py-2 pl-2 text-right font-medium tabular-nums">{f(s)}</td>)}</tr>)}
              </tbody>
            </table>
          </div></details>
        </Card>
        {r.risks.length > 0 && <KeyPoints points={r.risks.map((x) => ({ tone: x.tone, title: x.title, detail: x.detail }))} />}
        {r.bestStart && (
          <Card title="Une meilleure date">
            <p className="text-sm">L&apos;équipe suffit à partir du <b className="font-semibold">{dateFr(r.bestStart)}</b>.</p>
            <button type="button" onClick={() => set({ startDate: r.bestStart! })} className="press mt-2 rounded-lg border border-line-2 px-3 py-1.5 text-sm font-medium">Essayer cette date</button>
          </Card>
        )}
        <div className="grid items-start gap-4 md:grid-cols-2">
          <Card title="Fiabilité" actions={<Badge tone={LEVEL[setup.reliability.level].tone}>{LEVEL[setup.reliability.level].label}</Badge>}>
            <ul className="space-y-1.5 text-sm">{setup.reliability.checks.map((c) => <li key={c.label} className="flex gap-2"><span aria-hidden className={c.ok ? "text-ok" : "text-danger"}>{c.ok ? "✓" : "✗"}</span><span><span className="sr-only">{c.ok ? "Oui : " : "Non : "}</span>{c.label}</span></li>)}</ul>
            <h3 className="mt-3 text-sm font-semibold tracking-normal">Ce qui manque</h3>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">{setup.missing.map((m) => <li key={m}>{m}</li>)}</ul>
            <details className="mt-3 text-sm"><summary className="cursor-pointer font-medium text-accent">D&apos;où viennent les chiffres</summary><ul className="mt-1 list-disc space-y-1 pl-5">{setup.basis.map((m) => <li key={m}>{m}</li>)}<li>7 h par jour et par personne, jours fériés exclus</li></ul></details>
          </Card>
          <div className="space-y-4">
            {setup.similar.length > 0 && (
              <Card title="Chantiers comparables">
                <ul className="divide-y divide-line text-sm">{setup.similar.map((s) => <li key={s.id} className="py-2"><Link href={`/sites/${s.id}`} className="font-medium hover:underline">{s.name}</Link><span className="block text-ink-2">{s.actualDays ? `${s.actualDays} jours${s.plannedDays ? ` pour ${s.plannedDays} prévus` : ""}` : "durée inconnue"}{s.actualHours ? `, ${Math.round(s.actualHours)} h${s.plannedHours ? ` pour ${Math.round(s.plannedHours)} prévues` : ""}` : ""}</span></li>)}</ul>
              </Card>
            )}
            <Card title="Garder ce scénario">
              <ActionForm action={savePresignAction} offline={{ form: "presign_save", label: "Scénario avant signature" }} submit="Enregistrer pour comparer" variant="secondary">
                <input type="hidden" name="inputs" value={JSON.stringify(i)} />
                <Field label="Nom" name="name" required maxLength={120} defaultValue={i.title.slice(0, 120)} />
              </ActionForm>
              <Link href="/simulations" className="mt-2 inline-block text-sm font-medium text-accent hover:underline">Voir les scénarios enregistrés</Link>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
