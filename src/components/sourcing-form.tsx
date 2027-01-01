"use client";
import { useState } from "react";
import { compareSuppliersAction } from "@/app/_actions/followup";
import { WEIGHT_PRESETS } from "@/lib/sourcing";
import { ActionForm } from "./action-form";
import { Field, Select } from "./ui";

type Line = { key: number; id: string; label: string; quantity: string };

/** Besoin à comparer : prérempli avec ce qu'il reste à acheter pour le chantier, modifiable ligne par ligne. */
export function SourcingForm({ items, needs, siteId, siteName }: { items: { id: string; label: string; unit: string }[]; needs: { priceItemId: string; label: string; quantity: number }[]; siteId: string | null; siteName: string | null }) {
  const [lines, setLines] = useState<Line[]>(() => (needs.length ? needs.map((n, i) => ({ key: i, id: n.priceItemId, label: n.label, quantity: String(n.quantity).replace(".", ",") })) : [{ key: 0, id: "", label: "", quantity: "" }]));
  const set = (key: number, change: Partial<Line>) => setLines((l) => l.map((x) => (x.key === key ? { ...x, ...change } : x)));
  const input = "w-full rounded-lg border border-line-2 bg-paper px-3 py-2 text-sm";
  return (
    <ActionForm action={compareSuppliersAction} submit="Comparer" className="space-y-3">
      {siteId && <input type="hidden" name="siteId" value={siteId} />}
      {siteName && <p className="text-sm">Pour <b className="font-semibold">{siteName}</b>{needs.length ? " : ce qu'il reste à commander." : ", rien à commander d'après le devis."}</p>}
      <datalist id="articles">{items.map((i) => <option key={i.id} value={i.label} />)}</datalist>
      <div className="space-y-2">
        {lines.map((l, n) => {
          const item = items.find((i) => i.id === l.id);
          return (
            <div key={l.key} className="grid grid-cols-[1fr_2.5rem] items-center gap-2 sm:grid-cols-[1fr_8rem_2.5rem]">
              <input list="articles" aria-label={`Article ${n + 1}`} placeholder="Article de votre base de prix" value={l.label} className={`${input} col-span-2 sm:col-span-1`} onChange={(e) => set(l.key, { label: e.target.value, id: items.find((i) => i.label === e.target.value)?.id ?? "" })} />
              <label className="flex items-center gap-1.5 text-sm">
                <input name={l.id ? "quantity" : undefined} inputMode="decimal" aria-label={`Quantité ${n + 1}`} value={l.quantity} onChange={(e) => set(l.key, { quantity: e.target.value })} className={input} />
                <span className="text-ink-2">{item?.unit}</span>
              </label>
              <button type="button" aria-label={`Retirer la ligne ${n + 1}`} onClick={() => setLines((x) => x.filter((y) => y.key !== l.key))} className="press rounded-md border border-line-2 py-1.5 text-sm">×</button>
              {l.id && <input type="hidden" name="priceItemId" value={l.id} />}
              {l.label && !l.id && <p className="col-span-full text-[13px] text-danger">Article inconnu : choisissez-le dans la liste.</p>}
            </div>
          );
        })}
      </div>
      <button type="button" onClick={() => setLines((l) => [...l, { key: Math.max(-1, ...l.map((x) => x.key)) + 1, id: "", label: "", quantity: "" }])} className="press rounded-md border border-line-2 px-2.5 py-1.5 text-[13px] font-medium">Ajouter une ligne</button>
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label="Besoin sur place le" name="neededOn" type="date" />
        <Select label="Ce qui compte le plus" name="preset" options={Object.entries(WEIGHT_PRESETS).map(([value, p]) => ({ value, label: p.label }))} />
      </div>
    </ActionForm>
  );
}
