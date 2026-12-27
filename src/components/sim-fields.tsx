"use client";
import { useState } from "react";
import { parseNum } from "@/lib/forms";

const input = "w-full rounded-lg border border-line-2 bg-paper px-3 py-2 text-sm tabular-nums focus:border-accent focus:ring-2 focus:ring-accent-soft";
/** Champ chiffré : le calcul suit chaque frappe, la saisie n'est jamais réécrite pendant qu'on tape. */
export function NumField({ label, value, onChange, unit, scale = 1, min = 0, max }: { label: string; value: number; onChange: (n: number) => void; unit?: string; scale?: number; min?: number; max?: number }) {
  const show = (n: number) => String(Math.round((n / scale) * 100) / 100).replace(".", ",");
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-xs font-medium text-ink-2">{label}{unit ? ` (${unit})` : ""}</span>
      <input
        inputMode="decimal"
        className={input}
        value={draft ?? show(value)}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          setDraft(e.target.value);
          const n = parseNum(e.target.value || "0");
          if (Number.isFinite(n)) onChange(Math.min(Math.max(scale === 1 ? n : Math.round(n * scale), min), max ?? Infinity));
        }}
        onBlur={() => setDraft(null)}
      />
    </label>
  );
}
export function DateField({ label, value, onChange }: { label: string; value: string; onChange: (d: string) => void }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-xs font-medium text-ink-2">{label}</span>
      <input type="date" className={input} value={value} onChange={(e) => { if (/^20\d\d-\d\d-\d\d$/.test(e.target.value)) onChange(e.target.value); }} />
    </label>
  );
}
