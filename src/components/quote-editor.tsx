"use client";
import { roundCents } from "@/lib/format";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import { Trash2 } from "lucide-react";
import { parseNum } from "@/lib/forms";
import { LINE_KINDS, kindLabel, marginByKind } from "@/lib/quote-lines";

export type EditorLine = { label: string; unit: string; quantity: number; unitPriceCents: number; unitCostCents?: number | null; vatRate: number; section?: string | null; kind?: string | null; priceItemId?: string | null; priceStatus?: "confirmed" | "estimate" | "missing" };
type Price = { id: string; label: string; unit: string; salePriceCents: number; purchasePriceCents: number | null; vatRate: number; category: string | null };
/** Quantité et prix restent en texte pendant la saisie (« 12, » est une étape normale vers « 12,5 »). */
type Row = EditorLine & { key: number; qty: string; price: string; cost: string };

const eur = (c: number) => (c / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
const shown = (n: number) => String(n).replace(".", ",");
const VAT = [20, 10, 5.5, 0];

const pct = (sale: number, cost: number) => (sale > 0 ? `${Math.round(((sale - cost) / sale) * 100)} %` : "—");

/**
 * Éditeur de lignes : saisie libre avec suggestions de la base de prix. Les totaux affichés sont recalculés côté serveur.
 * Nature, lot, coût et marge restent internes ; le lot seul paraît sur le devis du client.
 */
export function QuoteEditor({ initial: given = [], prices, vatExempt = false, defaultVat = 20, showCosts = false, withDetails = true }: { initial?: (Omit<EditorLine, "unit" | "vatRate"> & { unit?: string; vatRate?: number })[]; prices: Price[]; vatExempt?: boolean; defaultVat?: number; showCosts?: boolean; withDetails?: boolean }) {
  const initial = given.map((l): EditorLine => ({ ...l, unit: l.unit ?? "u", vatRate: l.vatRate ?? defaultVat }));
  const listId = useId();
  const nextKey = useRef(initial.length + 1);
  const toRow = (l: EditorLine, key: number): Row => ({ ...l, vatRate: vatExempt ? 0 : l.vatRate, key, qty: shown(l.quantity), price: l.unitPriceCents || l.priceItemId ? shown(l.unitPriceCents / 100) : "", cost: l.unitCostCents != null ? shown(l.unitCostCents / 100) : "" });
  const [details, setDetails] = useState(false);
  const [target, setTarget] = useState("30");
  const blank = (vatRate = defaultVat): EditorLine => ({ label: "", unit: "u", quantity: 1, unitPriceCents: 0, vatRate, priceStatus: "missing" });
  const [rows, setRows] = useState<Row[]>(() => (initial.length ? initial : [blank()]).map((l, i) => toRow(l, i)));
  // Saisie refusée à l'envoi puis rouverte pour être corrigée (action-form-client.tsx) : les lignes reviennent aussi.
  const hidden = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const f = hidden.current?.form;
    const back = (e: Event) => {
      const l = JSON.parse((e as CustomEvent<{ lines?: string }>).detail.lines ?? "[]") as EditorLine[];
      if (!l.length) return;
      nextKey.current = l.length + 1;
      setRows(l.map((x, i) => toRow(x, i)));
    };
    f?.addEventListener("btp:refill", back);
    return () => f?.removeEventListener("btp:refill", back);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- lignes relues une fois, au retour de la saisie
  const set = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const fromPrice = (p: Price): EditorLine => ({ label: p.label, unit: p.unit, quantity: 1, unitPriceCents: p.salePriceCents, unitCostCents: p.purchasePriceCents, vatRate: p.vatRate, priceItemId: p.id, priceStatus: "confirmed" });
  const kinds = useMemo(() => marginByKind(rows), [rows]);
  const hasCost = rows.some((r) => r.unitCostCents != null);
  const costTotal = kinds.reduce((n, k) => n + k.costCents, 0);
  const missing = kinds.reduce((n, k) => n + k.missing, 0);

  /** Prix de vente recalculé depuis le coût, pour obtenir la marge voulue sur le prix de vente. */
  function applyMargin() {
    const m = parseNum(target);
    if (!(m >= 0 && m < 95)) return;
    setRows((rs) => rs.map((r) => {
      if (!r.unitCostCents) return r;
      const unitPriceCents = Math.round(r.unitCostCents / (1 - m / 100));
      return { ...r, unitPriceCents, price: shown(unitPriceCents / 100), priceStatus: "confirmed" };
    }));
  }

  const totals = useMemo(() => {
    // Même calcul que le serveur : HT arrondi par ligne, TVA par taux.
    const byRate = new Map<number, number>();
    for (const r of rows) byRate.set(r.vatRate, (byRate.get(r.vatRate) ?? 0) + roundCents(r.quantity * r.unitPriceCents));
    const ht = [...byRate.values()].reduce((s, v) => s + v, 0);
    const vat = [...byRate].reduce((s, [rate, base]) => s + roundCents((base * rate) / 100), 0);
    return { ht, vat, ttc: ht + vat };
  }, [rows]);

  function rename(r: Row, label: string) {
    // Suggestion choisie dans la liste : unité, prix et TVA suivent.
    const p = prices.find((x) => x.label === label);
    if (p && p.id !== r.priceItemId) {
      const l = fromPrice(p);
      set(r.key, { ...toRow({ ...l, quantity: r.quantity }, r.key), qty: r.qty, section: r.section, kind: r.kind });
    } else set(r.key, { label });
  }
  const add = (l: EditorLine) => {
    const key = nextKey.current++;
    setRows((rs) => [...rs.filter((r) => r.label.trim() || r.price), toRow(l, key)]);
  };

  const cell = "w-full rounded-md border border-line bg-paper px-2 py-1.5 text-sm";
  const small = "mb-0.5 block text-[11px] text-muted sm:hidden";
  const cols = vatExempt ? "sm:grid-cols-[minmax(0,1fr)_4.5rem_4.5rem_6.5rem_7rem_2rem]" : "sm:grid-cols-[minmax(0,1fr)_4.5rem_4.5rem_6.5rem_5rem_7rem_2rem]";
  const lines = rows.map((r) => ({ label: r.label, unit: r.unit, quantity: r.quantity, unitPriceCents: r.unitPriceCents, unitCostCents: r.unitCostCents, vatRate: r.vatRate, section: r.section, kind: r.kind, priceItemId: r.priceItemId, priceStatus: r.priceStatus }));
  const unnamed = rows.some((r) => !r.label.trim() && r.unitPriceCents !== 0);
  return (
    <div>
      <input ref={hidden} type="hidden" name="lines" value={JSON.stringify(lines)} />
      <datalist id={listId}>
        {prices.map((p) => <option key={p.id} value={p.label}>{`${eur(p.salePriceCents)} / ${p.unit}`}</option>)}
      </datalist>
      <datalist id={`${listId}u`}>
        {["u", "m²", "ml", "m³", "h", "jour", "forfait", "kg", "sac"].map((u) => <option key={u} value={u} />)}
      </datalist>
      <div aria-hidden className={clsx("hidden gap-1.5 pb-1 text-xs font-medium text-muted sm:grid", cols)}>
        <span>Désignation</span><span>Unité</span><span>Qté</span><span>PU HT (€)</span>{!vatExempt && <span>TVA %</span>}<span className="text-right">Total HT</span><span />
      </div>
      <ul className="space-y-3 sm:space-y-1.5">
        {rows.map((r, i) => (
          <li key={r.key} className={clsx("grid grid-cols-6 gap-1.5 border-b border-line pb-3 sm:items-start sm:border-0 sm:pb-0", cols)}>
            <div className="col-span-6 sm:col-span-1">
              <input aria-label={`Désignation, ligne ${i + 1}`} list={listId} className={cell} placeholder={prices.length ? "Tapez, ou choisissez dans vos prix" : "Désignation"} value={r.label} onChange={(e) => rename(r, e.target.value)} />
              {r.priceStatus && r.priceStatus !== "confirmed" && r.label.trim() && <span className="text-[11px] text-warn">{r.priceStatus === "estimate" ? "Prix estimé, à vérifier" : "Prix à compléter"}</span>}
            </div>
            <label className="col-span-2 sm:col-span-1"><span className={small}>Unité</span><input aria-label={`Unité, ligne ${i + 1}`} list={`${listId}u`} className={cell} value={r.unit} onChange={(e) => set(r.key, { unit: e.target.value })} /></label>
            <label className="col-span-2 sm:col-span-1"><span className={small}>Quantité</span><input aria-label={`Quantité, ligne ${i + 1}`} className={cell} inputMode="decimal" value={r.qty} onChange={(e) => set(r.key, { qty: e.target.value, quantity: parseNum(e.target.value) || 0 })} /></label>
            <label className="col-span-2 sm:col-span-1"><span className={small}>PU HT (€)</span><input aria-label={`Prix unitaire HT, ligne ${i + 1}`} className={cell} inputMode="decimal" value={r.price} onChange={(e) => set(r.key, { price: e.target.value, unitPriceCents: Math.round((parseNum(e.target.value) || 0) * 100), priceStatus: e.target.value.trim() ? "confirmed" : "missing" })} /></label>
            {!vatExempt && (
              <label className="col-span-2 sm:col-span-1">
                <span className={small}>TVA %</span>
                <select aria-label={`TVA, ligne ${i + 1}`} className={cell} value={r.vatRate} onChange={(e) => set(r.key, { vatRate: Number(e.target.value) })}>
                  {(VAT.includes(r.vatRate) ? VAT : [r.vatRate, ...VAT]).map((v) => <option key={v} value={v}>{shown(v)}</option>)}
                </select>
              </label>
            )}
            <div className={clsx("self-end py-1.5 text-right text-sm font-medium tabular-nums sm:col-span-1 sm:self-auto sm:font-normal", vatExempt ? "col-span-5" : "col-span-3")}>{eur(roundCents(r.quantity * r.unitPriceCents))}</div>
            <button type="button" aria-label={`Supprimer la ligne ${i + 1}`} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))} className="flex items-center justify-center self-end py-2 text-muted hover:text-danger sm:self-auto">
              <Trash2 size={16} aria-hidden />
            </button>
            {details && (
              <div className={clsx("col-span-6 grid grid-cols-2 gap-1.5 rounded-lg bg-soft p-2 sm:col-span-full", showCosts ? "sm:grid-cols-4" : "sm:grid-cols-2")}>
                <label><span className="mb-0.5 block text-[11px] text-muted">Nature</span>
                  <select aria-label={`Nature, ligne ${i + 1}`} className={cell} value={r.kind ?? ""} onChange={(e) => set(r.key, { kind: e.target.value || null })}>
                    <option value="">Ouvrage complet</option>
                    {Object.entries(LINE_KINDS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
                  </select>
                </label>
                <label><span className="mb-0.5 block text-[11px] text-muted">Lot, sur le devis</span><input aria-label={`Lot, ligne ${i + 1}`} className={cell} maxLength={200} value={r.section ?? ""} onChange={(e) => set(r.key, { section: e.target.value || null })} placeholder="Plomberie" /></label>
                {showCosts && (
                  <>
                    <label><span className="mb-0.5 block text-[11px] text-muted">Coût unitaire (€)</span><input aria-label={`Coût unitaire, ligne ${i + 1}`} className={cell} inputMode="decimal" value={r.cost} onChange={(e) => set(r.key, { cost: e.target.value, unitCostCents: e.target.value.trim() ? Math.round((parseNum(e.target.value) || 0) * 100) : null })} /></label>
                    <div><span className="mb-0.5 block text-[11px] text-muted">Marge</span><span className={clsx("block py-1.5 text-sm tabular-nums", r.unitCostCents != null && r.unitCostCents > r.unitPriceCents && "font-semibold text-danger")}>{r.unitCostCents == null ? "coût à saisir" : `${eur(roundCents(r.quantity * (r.unitPriceCents - r.unitCostCents)))} · ${pct(r.unitPriceCents, r.unitCostCents)}`}</span></div>
                  </>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      {unnamed && <p role="alert" className="mt-2 text-sm text-danger">Une ligne a un prix mais pas de désignation : elle ne sera pas enregistrée.</p>}
      <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-wrap gap-2">
          <button type="button" onClick={() => setRows((rs) => [...rs, toRow(blank(rs.at(-1)?.vatRate), nextKey.current++)])} className="press rounded-md border border-line px-2.5 py-1.5 text-sm">
            + Ajouter une ligne
          </button>
          {prices.length > 0 && (
            <select aria-label="Ajouter depuis la base de prix" value="" onChange={(e) => { const p = prices.find((x) => x.id === e.target.value); if (p) add(fromPrice(p)); }} className="w-56 max-w-full rounded-md border border-line bg-paper px-2 py-1.5 text-sm">
              <option value="">+ Depuis ma base de prix</option>
              {prices.map((p) => <option key={p.id} value={p.id}>{p.category ? `${p.category} · ` : ""}{p.label} ({eur(p.salePriceCents)}/{p.unit})</option>)}
            </select>
          )}
        </div>
        {withDetails && (
          <button type="button" aria-expanded={details} onClick={() => setDetails(!details)} className="press rounded-md border border-line px-2.5 py-1.5 text-sm">
            {details ? "Masquer" : "Voir"} {showCosts ? "lots, coûts et marges" : "lots et natures"}
          </button>
        )}
        <div className="ml-auto text-right text-sm tabular-nums">
          <div>Total HT {eur(totals.ht)}</div>
          {vatExempt ? <div className="text-muted">TVA non applicable</div> : <div className="text-muted">TVA {eur(totals.vat)}</div>}
          <div className="font-semibold">Total {vatExempt ? "à payer" : "TTC"} {eur(totals.ttc)}</div>
          {showCosts && hasCost && <div className={totals.ht < costTotal ? "text-danger" : "text-ok"}>Marge {eur(totals.ht - costTotal)} · {pct(totals.ht, costTotal)}</div>}
        </div>
      </div>
      {details && (
        <div className="mt-3 rounded-lg border border-line p-3 text-sm">
          {showCosts && (
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-2">Marge voulue <input aria-label="Marge voulue en %" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} className="w-16 rounded-md border border-line bg-paper px-2 py-1.5 text-sm" /> %</label>
              <button type="button" onClick={applyMargin} disabled={!hasCost} className="press rounded-md border border-line px-2.5 py-1.5 text-sm disabled:opacity-50">Calculer les prix depuis les coûts</button>
              {!hasCost && <span className="text-[13px] text-muted">Saisissez d&apos;abord des coûts.</span>}
            </div>
          )}
          <ul className="space-y-1">
            {kinds.filter((k) => k.saleCents || k.costCents).map((k) => (
              <li key={k.kind ?? ""} className="flex flex-wrap justify-between gap-x-4 tabular-nums">
                <span className="font-medium">{kindLabel(k.kind)}</span>
                <span className="text-ink-2">{eur(k.saleCents)}{showCosts && k.costCents > 0 ? `, coût ${eur(k.costCents)}, marge ${pct(k.saleCents, k.costCents)}` : ""}</span>
              </li>
            ))}
          </ul>
          {showCosts && missing > 0 && hasCost && <p className="mt-2 text-[13px] text-warn">{missing} ligne{missing > 1 ? "s" : ""} sans coût : la marge affichée est trop haute.</p>}
        </div>
      )}
    </div>
  );
}
