"use client";
import { useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { Field, Select } from "@/components/ui";
import { saveCashAction } from "@/app/_actions/finance";
import type { CashSettings } from "@/server/db/schema";

const money = (c: number | null | undefined) => (c == null ? "" : (c / 100).toFixed(2).replace(".", ",").replace(",00", ""));
const IDEAS = ["Loyer", "Assurances", "Véhicules et crédits", "Téléphone et logiciels", "Expert-comptable", "Emprunt"];

export function CashSettingsForm({ initial, today, balanceCents, payrollHint, vatExempt }: { initial: CashSettings | null; today: string; balanceCents: number | null; payrollHint: string | null; vatExempt: boolean }) {
  const next = useRef(initial?.fixed.length ?? 0);
  const [rows, setRows] = useState(() => (initial?.fixed ?? []).map((f, i) => ({ key: i, label: f.label, amount: money(f.cents), day: String(f.day) })));
  const add = (label = "") => setRows((r) => [...r, { key: next.current++, label, amount: "", day: "5" }]);
  const cell = "w-full rounded-lg border border-line bg-paper px-2.5 py-2 text-sm";
  const free = IDEAS.filter((i) => !rows.some((r) => r.label === i));
  return (
    <ActionForm action={saveCashAction} submit="Enregistrer et recalculer" className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Solde de votre compte (€)" name="balance" inputMode="decimal" required defaultValue={money(balanceCents)} hint="Celui de votre banque, à la date indiquée" />
        <Field label="À la date du" name="balanceOn" type="date" max={today} required defaultValue={today} />
        <Field label="Salaires et cotisations par mois (€)" name="payroll" inputMode="decimal" defaultValue={money(initial?.payrollCents)} placeholder={payrollHint ?? undefined} hint={payrollHint ? `Vide : estimés à ${payrollHint} d'après les pointages` : "Montant total payé chaque mois"} />
        {vatExempt ? <input type="hidden" name="vatMode" value="none" /> : <Select label="Déclaration de TVA" name="vatMode" defaultValue={initial?.vat ?? "monthly"} options={[{ value: "monthly", label: "Chaque mois" }, { value: "quarterly", label: "Chaque trimestre" }, { value: "none", label: "Ne pas la compter" }]} />}
      </div>
      <fieldset>
        <legend className="mb-1.5 text-xs font-medium text-ink-2">Charges fixes, chaque mois</legend>
        <ul className="space-y-2">
          {rows.map((r, i) => {
            const set = (p: Partial<typeof r>) => setRows((l) => l.map((x) => (x.key === r.key ? { ...x, ...p } : x)));
            return (
              <li key={r.key} className="grid grid-cols-[minmax(0,1fr)_4.5rem_2rem] items-center gap-2 border-b border-line pb-2 last:border-0">
                <input name="fixedLabel" aria-label={`Charge ${i + 1}`} className={`${cell} col-span-full`} value={r.label} onChange={(e) => set({ label: e.target.value })} placeholder="Loyer" required maxLength={80} />
                <input name="fixedAmount" aria-label={`Montant, charge ${i + 1}`} className={cell} value={r.amount} onChange={(e) => set({ amount: e.target.value })} placeholder="€ TTC" inputMode="decimal" required />
                <input name="fixedDay" aria-label={`Jour du mois, charge ${i + 1}`} title="Jour du prélèvement" className={cell} value={r.day} onChange={(e) => set({ day: e.target.value })} type="number" min={1} max={31} required />
                <button type="button" onClick={() => setRows((l) => l.filter((x) => x.key !== r.key))} aria-label={`Retirer ${r.label || "cette charge"}`} className="press inline-flex h-9 w-8 items-center justify-center rounded-lg text-muted hover:text-danger"><Trash2 size={15} aria-hidden /></button>
              </li>
            );
          })}
        </ul>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {free.map((i) => <button key={i} type="button" onClick={() => add(i)} className="press rounded-full border border-line bg-paper px-2.5 py-1 text-xs hover:bg-soft">+ {i}</button>)}
          <button type="button" onClick={() => add()} className="press rounded-full border border-line bg-paper px-2.5 py-1 text-xs hover:bg-soft">+ Autre</button>
        </div>
        {rows.length > 0 && <p className="mt-2 text-xs text-muted">Le petit chiffre est le jour du prélèvement. Les dépenses « frais généraux » passées ne sont alors plus comptées dans la moyenne, pour ne pas les compter deux fois.</p>}
      </fieldset>
    </ActionForm>
  );
}
