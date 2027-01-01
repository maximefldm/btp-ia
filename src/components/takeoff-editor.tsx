"use client";
import { useRef, useState } from "react";
import { LaserButton } from "./laser-button";
import { TAKEOFF_KINDS, computeItem, sameUnit, type TakeoffItem } from "@/lib/takeoff";

type Price = { id: string; label: string; unit: string; salePriceCents: number; category: string | null };
const eur = (c: number) => (c / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
const qty = (n: number) => n.toLocaleString("fr-FR", { maximumFractionDigits: 2 });
const box = "w-full rounded-md border border-line bg-paper px-2 py-1.5 text-sm";

/** Saisie des ouvrages : le résultat s'affiche pendant la frappe, le serveur refait le même calcul. */
export function TakeoffEditor({ initial = [], prices }: { initial?: TakeoffItem[]; prices: Price[] }) {
  const [items, setItems] = useState<TakeoffItem[]>(initial);
  const [kind, setKind] = useState("wall");
  // Dernière case en mètres touchée : c'est elle que le télémètre remplit.
  const target = useRef<HTMLInputElement | null>(null);
  const [aim, setAim] = useState<string | null>(null);
  const fill = (m: number) => {
    const el = target.current;
    if (!el?.isConnected) return setAim(null);
    // Écriture par le navigateur : la case réagit comme à une saisie au clavier.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, String(m).replace(".", ","));
    el.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const set = (id: string, patch: Partial<TakeoffItem>) => setItems((l) => l.map((i) => (i.id === id ? { ...i, ...patch } : i)));
  const add = () =>
    setItems((l) => [...l, { id: crypto.randomUUID(), kind, label: `${TAKEOFF_KINDS[kind].label.split(",")[0]} ${l.filter((i) => i.kind === kind).length + 1}`, values: Object.fromEntries(TAKEOFF_KINDS[kind].fields.filter((f) => f.default != null).map((f) => [f.key, f.default!])) }]);

  const cards = items.map((item) => {
    const r = computeItem(item);
    const lines = r.lines.map((l) => ({ ...l, on: !item.skip?.includes(l.key), price: prices.find((p) => p.id === item.prices?.[l.key]) }));
    return { item, error: r.error, lines };
  });
  const total = cards.flatMap((c) => c.lines).reduce((s, l) => s + (l.on && l.price ? Math.round(l.quantity * l.price.salePriceCents) : 0), 0);

  return (
    <div>
      <input type="hidden" name="items" value={JSON.stringify(items)} />
      <div className="space-y-3">
        {items.length === 0 && <p className="rounded-lg border border-dashed border-line px-4 py-6 text-center text-sm text-muted">Ajoutez un premier ouvrage : BTP IA calcule les quantités.</p>}
        {cards.map(({ item, error, lines }) => {
          const def = TAKEOFF_KINDS[item.kind];
          if (!def) return null;
          return (
            <fieldset key={item.id} className="rounded-lg border border-line p-3">
              <legend className="px-1 text-xs text-muted">{def.label}</legend>
              <div className="flex items-end gap-2">
                <label className="flex-1">
                  <span className="mb-1 block text-xs font-medium text-ink-2">Nom de l&apos;ouvrage</span>
                  <input className={box} value={item.label} maxLength={200} required onChange={(e) => set(item.id, { label: e.target.value })} />
                </label>
                <button type="button" onClick={() => setItems((l) => l.filter((i) => i.id !== item.id))} aria-label={`Supprimer ${item.label}`} className="press rounded-md border border-line px-2.5 py-1.5 text-sm text-muted hover:text-danger">×</button>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                {def.fields.map((f) => (
                  <label key={f.key}>
                    <span className="mb-1 block text-xs text-muted">{f.label}{f.unit && ` (${f.unit})`}</span>
                    <input
                      className={box}
                      inputMode={f.signed ? "text" : "decimal"}
                      onFocus={(e) => {
                        target.current = f.unit === "m" ? e.currentTarget : null;
                        setAim(f.unit === "m" ? `${item.label}, ${f.label.toLowerCase()}` : null);
                      }}
                      defaultValue={item.values[f.key] != null ? String(item.values[f.key]).replace(".", ",") : ""}
                      onChange={(e) => {
                        const raw = e.target.value.trim().replace(/\s/g, "").replace(",", ".");
                        const values = { ...item.values };
                        // Champ facultatif vidé = zéro, pas la valeur proposée au départ.
                        if (raw === "") values[f.key] = 0;
                        else if (Number.isFinite(Number(raw))) values[f.key] = Number(raw);
                        else return;
                        set(item.id, { values });
                      }}
                    />
                  </label>
                ))}
                {item.kind === "count" && (
                  <label>
                    <span className="mb-1 block text-xs text-muted">Unité</span>
                    <input className={box} value={item.unit ?? "u"} maxLength={20} onChange={(e) => set(item.id, { unit: e.target.value })} />
                  </label>
                )}
              </div>
              {item.check && (
                <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md bg-soft px-2.5 py-1.5 text-xs">
                  <span className="min-w-0 flex-1 text-warn">À vérifier sur le plan : {item.check}</span>
                  <button type="button" onClick={() => set(item.id, { check: null })} className="press rounded-md border border-line bg-paper px-2.5 py-1">C&apos;est vérifié</button>
                </div>
              )}
              {error ? (
                <p className="mt-2 text-xs text-warn">{error}</p>
              ) : (
                <ul className="mt-3 divide-y divide-line border-t border-line">
                  {lines.map((l) => {
                    const fits = prices.filter((p) => sameUnit(p.unit, l.unit));
                    return (
                      <li key={l.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                        <label className="flex min-w-48 flex-1 items-center gap-2">
                          <input type="checkbox" checked={l.on} onChange={(e) => set(item.id, { skip: e.target.checked ? (item.skip ?? []).filter((k) => k !== l.key) : [...(item.skip ?? []), l.key] })} />
                          <span className={l.on ? "" : "text-muted line-through"}>{l.label || item.label}</span>
                        </label>
                        <span className="w-28 text-right font-medium tabular-nums">{qty(l.quantity)} {l.unit}</span>
                        <select
                          aria-label={`Prix pour ${l.label || item.label}`}
                          className="w-full rounded-md border border-line px-2 py-1 text-xs sm:w-64"
                          value={l.price?.id ?? ""}
                          disabled={!l.on || !fits.length}
                          onChange={(e) => {
                            const next = { ...item.prices };
                            if (e.target.value) next[l.key] = e.target.value;
                            else delete next[l.key];
                            set(item.id, { prices: next });
                          }}
                        >
                          <option value="">{fits.length ? "Prix à compléter dans le devis" : `Aucun prix en ${l.unit} dans la base`}</option>
                          {fits.map((p) => <option key={p.id} value={p.id}>{p.label} ({eur(p.salePriceCents)}/{p.unit})</option>)}
                        </select>
                        <span className="w-24 text-right tabular-nums text-muted">{l.on && l.price ? eur(Math.round(l.quantity * l.price.salePriceCents)) : "—"}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </fieldset>
          );
        })}
      </div>
      {items.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted">
          <LaserButton onMeters={fill} />
          <span>{aim ? `La mesure ira dans : ${aim}` : "Touchez une case en mètres, puis mesurez."}</span>
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <select aria-label="Type d'ouvrage" value={kind} onChange={(e) => setKind(e.target.value)} className="rounded-md border border-line px-2 py-1.5 text-sm">
          {Object.entries(TAKEOFF_KINDS).map(([k, d]) => <option key={k} value={k}>{d.label}</option>)}
        </select>
        <button type="button" onClick={add} className="press rounded-md border border-line px-2.5 py-1.5 text-sm">+ Ajouter</button>
        <span className="text-xs text-muted">{TAKEOFF_KINDS[kind].hint}</span>
        {total > 0 && <span className="ml-auto text-sm font-semibold tabular-nums">{eur(total)} HT</span>}
      </div>
    </div>
  );
}
