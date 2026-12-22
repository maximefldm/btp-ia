"use client";
import { useMemo, useState } from "react";

export type EditorLine = { label: string; unit: string; quantity: number; unitPriceCents: number; unitCostCents?: number | null; vatRate: number; section?: string | null; priceItemId?: string | null; priceStatus?: "confirmed" | "estimate" | "missing" };
type Price = { id: string; label: string; unit: string; salePriceCents: number; purchasePriceCents: number | null; vatRate: number; category: string | null };

const eur = (c: number) => (c / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR" });

/** Éditeur de lignes : insertion depuis la base de prix ou saisie libre. Les totaux affichés sont recalculés côté serveur. */
export function QuoteEditor({ initial = [], prices }: { initial?: EditorLine[]; prices: Price[] }) {
  const [lines, setLines] = useState<EditorLine[]>(initial.length ? initial : [{ label: "", unit: "u", quantity: 1, unitPriceCents: 0, vatRate: 20, priceStatus: "missing" }]);
  const [pick, setPick] = useState("");
  const set = (i: number, patch: Partial<EditorLine>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const totals = useMemo(() => {
    let ht = 0, vat = 0;
    for (const l of lines) {
      const lh = Math.round(l.quantity * l.unitPriceCents);
      ht += lh;
      vat += Math.round((lh * l.vatRate) / 100);
    }
    return { ht, vat, ttc: ht + vat };
  }, [lines]);

  function addPrice() {
    const p = prices.find((x) => x.id === pick);
    if (!p) return;
    setLines((ls) => [...ls.filter((l) => l.label.trim()), { label: p.label, unit: p.unit, quantity: 1, unitPriceCents: p.salePriceCents, unitCostCents: p.purchasePriceCents, vatRate: p.vatRate, priceItemId: p.id, priceStatus: "confirmed" }]);
    setPick("");
  }

  const cell = "w-full rounded-md border border-line px-2 py-1.5 text-sm";
  return (
    <div>
      <input type="hidden" name="lines" value={JSON.stringify(lines)} />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="py-1 font-medium">Désignation</th>
              <th className="w-20 font-medium">Unité</th>
              <th className="w-20 font-medium">Qté</th>
              <th className="w-28 font-medium">PU HT (€)</th>
              <th className="w-20 font-medium">TVA %</th>
              <th className="w-28 text-right font-medium">Total HT</th>
              <th className="w-8" />
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i} className="align-top">
                <td className="py-1 pr-1">
                  <input aria-label="Désignation" className={cell} value={l.label} onChange={(e) => set(i, { label: e.target.value })} />
                  {l.priceStatus && l.priceStatus !== "confirmed" && <span className="text-[11px] text-warn">{l.priceStatus === "estimate" ? "Prix estimé, à vérifier" : "Prix à compléter"}</span>}
                </td>
                <td className="pr-1"><input aria-label="Unité" className={cell} value={l.unit} onChange={(e) => set(i, { unit: e.target.value })} /></td>
                <td className="pr-1"><input aria-label="Quantité" className={cell} inputMode="decimal" defaultValue={l.quantity} onChange={(e) => set(i, { quantity: Number(e.target.value.replace(",", ".")) || 0 })} /></td>
                <td className="pr-1"><input aria-label="Prix unitaire" className={cell} inputMode="decimal" defaultValue={l.unitPriceCents / 100} onChange={(e) => set(i, { unitPriceCents: Math.round((Number(e.target.value.replace(",", ".")) || 0) * 100), priceStatus: l.priceItemId ? l.priceStatus : "confirmed" })} /></td>
                <td className="pr-1">
                  <select aria-label="TVA" className={cell} value={l.vatRate} onChange={(e) => set(i, { vatRate: Number(e.target.value) })}>
                    {[20, 10, 5.5, 0].map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                </td>
                <td className="py-2 text-right tabular-nums">{eur(Math.round(l.quantity * l.unitPriceCents))}</td>
                <td className="text-right">
                  <button type="button" aria-label="Supprimer la ligne" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} className="px-1 py-1.5 text-muted hover:text-danger">×</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setLines((ls) => [...ls, { label: "", unit: "u", quantity: 1, unitPriceCents: 0, vatRate: 20, priceStatus: "confirmed" }])} className="press rounded-md border border-line px-2.5 py-1.5 text-xs">
          + Ligne libre
        </button>
        {prices.length > 0 && (
          <>
            <select aria-label="Base de prix" value={pick} onChange={(e) => setPick(e.target.value)} className="rounded-md border border-line px-2 py-1.5 text-xs">
              <option value="">Base de prix…</option>
              {prices.map((p) => <option key={p.id} value={p.id}>{p.category ? `${p.category} · ` : ""}{p.label} ({eur(p.salePriceCents)}/{p.unit})</option>)}
            </select>
            <button type="button" onClick={addPrice} disabled={!pick} className="press rounded-md border border-line px-2.5 py-1.5 text-xs disabled:opacity-50">Ajouter</button>
          </>
        )}
        <div className="ml-auto text-right text-sm tabular-nums">
          <div>Total HT {eur(totals.ht)}</div>
          <div className="text-muted">TVA {eur(totals.vat)}</div>
          <div className="font-semibold">TTC {eur(totals.ttc)}</div>
        </div>
      </div>
    </div>
  );
}
