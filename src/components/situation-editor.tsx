"use client";
import { useState } from "react";
import { ActionForm } from "@/components/action-form";
import { createSituationAction } from "@/app/_actions/finance";
import { computeSituation, lineHt, MAX_RETENTION, type ByRate, type MarketLine } from "@/lib/progress-billing";
import { parseNum } from "@/lib/forms";
import { euros } from "@/lib/format";

const shown = (n: number) => String(Math.round(n * 100) / 100).replace(".", ",");
const pct = (s: string) => { const n = parseNum(s || "0"); return Number.isFinite(n) ? n : NaN; };

/** Avancement cumulé ligne par ligne. Même calcul que le serveur (src/lib/progress-billing.ts), qui refait tout à l'enregistrement. */
export function SituationEditor({ quoteId, lines, billed, deposits, depositsUsed, retentionRate, siteProgress, reverseCharge, locked }: { quoteId: string; lines: MarketLine[]; billed: Record<string, number>; deposits: ByRate; depositsUsed: ByRate; retentionRate: number; siteProgress: number | null; reverseCharge: boolean; locked: boolean }) {
  const before = (l: MarketLine) => (lineHt(l) ? ((billed[l.id] ?? 0) / lineHt(l)) * 100 : 0);
  const [text, setText] = useState<Record<string, string>>(() => Object.fromEntries(lines.map((l) => [l.id, shown(before(l))])));
  const [all, setAll] = useState(siteProgress ? String(siteProgress) : "");
  const [rate, setRate] = useState(String(retentionRate));
  const typed = (l: MarketLine) => text[l.id] !== shown(before(l));
  // Une ligne non touchée garde exactement son avancement déjà facturé (pas la valeur arrondie affichée).
  const percents = Object.fromEntries(lines.map((l) => [l.id, typed(l) ? pct(text[l.id]) : before(l)]));
  const bad = (l: MarketLine) => typed(l) && !(percents[l.id] >= 0 && percents[l.id] <= 100 && percents[l.id] >= before(l) - 0.005);
  const safe = Object.fromEntries(lines.map((l) => [l.id, bad(l) ? before(l) : percents[l.id]]));
  const c = computeSituation({ lines, billed, percents: safe, deposits, depositsUsed, retentionRate: Number(rate) });
  const apply = (v: number) => setText(Object.fromEntries(lines.map((l) => [l.id, shown(Math.max(before(l), Math.min(v, 100)))])));
  const allValue = pct(all);
  const sum = (label: string, v: string, strong?: boolean) => <div className={`flex justify-between gap-4 ${strong ? "border-t border-line pt-1.5 text-base font-semibold" : ""}`}><dt>{label}</dt><dd className="tabular-nums">{v}</dd></div>;
  const table = (
    <>
      {!locked && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg bg-soft px-3 py-2 text-sm">
          <label htmlFor="all">Tout le chantier est à</label>
          <input id="all" value={all} onChange={(e) => setAll(e.target.value)} inputMode="decimal" className="w-16 rounded-md border border-line bg-paper px-2 py-1.5 text-right" /> %
          <button type="button" disabled={!(allValue >= 0 && allValue <= 100) || !all} onClick={() => apply(allValue)} className="press rounded-lg border border-line bg-paper px-3 py-1.5 disabled:opacity-50">Appliquer</button>
          {siteProgress != null && siteProgress > 0 && <span className="text-xs text-muted">Avancement du chantier dans l&apos;application : {siteProgress} %</span>}
        </div>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)_6rem_6rem_7rem] gap-3 border-b border-line pb-2 text-xs text-muted max-sm:hidden"><span>Travaux</span><span className="text-right">Déjà facturé</span><span className="text-right">Fait à ce jour</span><span className="text-right">{locked ? "Montant HT" : "À facturer HT"}</span></div>
      <ul className="divide-y divide-line">
        {c.rows.map((r) => (
          <li key={r.line.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-2.5 text-sm sm:grid-cols-[minmax(0,1fr)_6rem_6rem_7rem]">
            <span className="max-sm:col-span-2"><span className="font-medium">{r.line.label}</span><span className="block text-xs text-muted">{r.line.section ? `${r.line.section} · ` : ""}{euros(r.market)} HT</span></span>
            <span className="tabular-nums sm:text-right"><span className="text-xs text-muted sm:hidden">Déjà facturé </span>{shown(before(r.line))} %</span>
            <span className="flex items-center justify-end gap-1">
              {locked ? `${shown(before(r.line))} %` : <><input aria-label={`Avancement à ce jour, ${r.line.label}`} aria-invalid={bad(r.line)} inputMode="decimal" value={text[r.line.id]} onChange={(e) => setText({ ...text, [r.line.id]: e.target.value })} className={`w-16 rounded-md border bg-paper px-2 py-1.5 text-right tabular-nums ${bad(r.line) ? "border-danger" : "border-line"}`} /> %</>}
            </span>
            <span className="text-right font-medium tabular-nums max-sm:col-span-2">{euros(locked ? r.already : r.amount)}</span>
            {bad(r.line) && <span role="alert" className="col-span-full text-xs text-danger">Entre {shown(before(r.line))} et 100 %. Pour revenir en arrière, il faut faire un avoir.</span>}
          </li>
        ))}
      </ul>
    </>
  );
  if (locked) return table;
  return (
    <ActionForm action={createSituationAction} submit="Préparer la situation">
      <input type="hidden" name="quoteId" value={quoteId} />
      <input type="hidden" name="percents" value={JSON.stringify(Object.fromEntries(lines.filter(typed).map((l) => [l.id, Number.isFinite(percents[l.id]) ? percents[l.id] : -1])))} />
      {table}
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <label className="block text-sm">
          <span className="mb-1 block text-xs font-medium text-ink-2">Retenue de garantie</span>
          <select name="retentionRate" value={rate} onChange={(e) => setRate(e.target.value)} className="w-full rounded-lg border border-line bg-paper px-3 py-2 text-sm">
            {[...new Set([0, 3, MAX_RETENTION, retentionRate])].sort((a, b) => a - b).map((v) => <option key={v} value={v}>{v ? `${shown(v)} %` : "Aucune"}</option>)}
          </select>
          <span className="mt-1 block text-xs text-muted">Seulement si votre contrat la prévoit. La loi la limite à {MAX_RETENTION} %, rendus un an après la réception.</span>
        </label>
        <dl className="space-y-1.5 text-sm">
          {sum("Travaux de cette situation HT", euros(c.rows.reduce((s, r) => s + r.amount, 0)))}
          {c.deposits.map((d) => <div key={d.rate}>{sum(`Reprise d'acompte HT${c.deposits.length > 1 ? ` (TVA ${shown(d.rate)} %)` : ""}`, `− ${euros(d.amountCents)}`)}</div>)}
          {sum(reverseCharge ? "TVA (autoliquidation)" : "TVA", euros(c.vat))}
          {sum("Total TTC", euros(c.ttc))}
          {c.retention > 0 && sum("Retenue de garantie", `− ${euros(c.retention)}`)}
          {sum("À payer maintenant", euros(c.payable), true)}
        </dl>
      </div>
      <p className="mt-3 text-xs text-muted">Enregistrée en brouillon : vous la relisez avant de l&apos;émettre.</p>
    </ActionForm>
  );
}
