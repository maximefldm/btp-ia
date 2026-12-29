"use client";
import Link from "@/components/link";
import { useMemo, useState } from "react";
import { savePresignAction } from "@/app/_actions/insights";
import type { PresignSetup } from "@/server/services/presign";
import { SCENARIOS, simulatePresign, type PresignInputs, type ScenarioKey } from "@/lib/presign";
import { dateFr } from "@/lib/format";
import { ActionForm } from "./action-form";
import { DateField, NumField } from "./sim-fields";
import { Badge, Card, Field, KeyPoints } from "./ui";

const eur = (c: number) => `${Math.round(c / 100).toLocaleString("fr-FR").replace("-", "−")} €`;
const LEVEL = { good: { tone: "green" as const, label: "Bonne" }, medium: { tone: "amber" as const, label: "Moyenne" }, low: { tone: "red" as const, label: "Faible" } };

/** Trois scénarios recalculés à chaque frappe. Rien n'est modifié dans le devis ni dans le planning. */
export function PresignSimulator({ setup }: { setup: PresignSetup }) {
  const [i, setI] = useState<PresignInputs>(setup.inputs);
  const set = (p: Partial<PresignInputs>) => setI((x) => ({ ...x, ...p }));
  const factor = (k: ScenarioKey, p: Partial<{ hours: number; purchases: number }>) => setI((x) => ({ ...x, factors: { ...x.factors, [k]: { ...x.factors[k], ...p } } }));
  const r = useMemo(() => simulatePresign(i, setup.free), [i, setup.free]);
  const rows: [string, (s: (typeof r.scenarios)[number]) => string][] = [
    ["Jours ouvrés", (s) => `${s.days} j`], ["Fin", (s) => dateFr(s.end).replace(/\/20(\d\d)$/, "/$1")], ["Heures", (s) => `${Math.round(s.hours).toLocaleString("fr-FR")} h`],
    ["Main-d'œuvre", (s) => eur(s.laborCents)], ["Achats", (s) => eur(s.purchasesCents)], ["Sous-traitance", (s) => eur(s.subcontractCents)], ["Matériel", (s) => eur(s.equipmentCents)], ["Frais généraux", (s) => eur(s.overheadCents)],
    ["Coût total", (s) => eur(s.costCents)], ["Argent à avancer", (s) => eur(s.advanceCents)], ["Une semaine de retard", (s) => `−${eur(s.weekDelayCents)}`],
  ];
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[340px_1fr]">
      <Card title="Hypothèses">
        <div className="grid grid-cols-2 gap-3">
          <NumField label="Prix de vente HT" unit="€" scale={100} value={i.saleCents} onChange={(n) => set({ saleCents: n })} />
          <NumField label="Heures prévues" unit="h" value={i.laborHours} onChange={(n) => set({ laborHours: n })} />
          <NumField label="Coût d'une heure" unit="€" scale={100} value={i.hourlyCostCents} onChange={(n) => set({ hourlyCostCents: n })} />
          <NumField label="Personnes" min={1} max={200} value={i.crew} onChange={(n) => set({ crew: Math.round(n) })} />
          <NumField label="Achats" unit="€" scale={100} value={i.purchasesCents} onChange={(n) => set({ purchasesCents: n })} />
          <NumField label="Sous-traitance" unit="€" scale={100} value={i.subcontractCents} onChange={(n) => set({ subcontractCents: n })} />
          <NumField label="Matériel, location" unit="€" scale={100} value={i.equipmentCents} onChange={(n) => set({ equipmentCents: n })} />
          <NumField label="Frais généraux" unit="%" max={80} value={i.overheadPercent} onChange={(n) => set({ overheadPercent: n })} />
          <DateField label="Début" value={i.startDate} onChange={(d) => set({ startDate: d })} />
          <NumField label="Jours d'attente" max={365} value={i.idleDays} onChange={(n) => set({ idleDays: Math.round(n) })} />
          <NumField label="Acompte" unit="%" max={100} value={i.depositPercent} onChange={(n) => set({ depositPercent: n })} />
          <NumField label="Pénalité par jour" unit="€" scale={100} value={i.delayDayCents} onChange={(n) => set({ delayDayCents: n })} />
        </div>
        <p className="mt-2 text-xs text-muted">Jours d&apos;attente : séchage, accès, intempéries, autres corps d&apos;état.</p>
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-medium text-accent">Écarts entre scénarios</summary>
          <div className="mt-2 space-y-2">
            {SCENARIOS.map((s) => (
              <div key={s.key} className="grid grid-cols-2 gap-3">
                <NumField label={`${s.label} : heures`} unit="%" scale={0.01} min={0.3} max={5} value={i.factors[s.key].hours} onChange={(n) => factor(s.key, { hours: n })} />
                <NumField label="achats" unit="%" scale={0.01} min={0.3} max={5} value={i.factors[s.key].purchases} onChange={(n) => factor(s.key, { purchases: n })} />
              </div>
            ))}
          </div>
        </details>
      </Card>

      <div className="space-y-4">
        <p role="status" className={`rounded-xl border px-4 py-3 text-sm font-semibold ${{ ok: "border-ok-line bg-ok-soft", warn: "border-warn-line bg-warn-soft", bad: "border-danger-line bg-danger-soft" }[r.verdict.tone]}`}>{r.verdict.text}</p>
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
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-[13px] sm:text-sm">
              <thead className="sr-only"><tr><th>Ligne</th>{SCENARIOS.map((s) => <th key={s.key}>{s.label}</th>)}</tr></thead>
              <tbody className="divide-y divide-line">
                {rows.map(([label, f]) => <tr key={label}><th scope="row" className="py-2 pr-2 text-left font-normal text-ink-2">{label}</th>{r.scenarios.map((s) => <td key={s.key} className="py-2 pl-2 text-right font-medium tabular-nums">{f(s)}</td>)}</tr>)}
              </tbody>
            </table>
          </div>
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
