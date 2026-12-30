"use client";
import { useState } from "react";
import { parseNum } from "@/lib/forms";

const show = (n: number) => (Math.round(n * 100) / 100).toLocaleString("fr-FR", { useGrouping: true, maximumFractionDigits: 2 });
/** Un curseur et son chiffre. Le chiffre se tape aussi, pour une valeur précise ou plus grande que le curseur. */
export function Slider({ label, value, onChange, min = 0, max, step = 1, unit, text, top }: { label: string; value: number; onChange: (n: number) => void; min?: number; max: number; step?: number; unit?: string; /** Valeur en mots (une date) : elle ne se tape pas. */ text?: string; /** Plus grande valeur acceptée au clavier. */ top?: number }) {
  const [draft, setDraft] = useState<string | null>(null);
  const end = Math.max(max, value), fill = end > min ? ((value - min) / (end - min)) * 100 : 0;
  return (
    <div className="min-w-0">
      <div className="flex min-h-10 items-center justify-between gap-3">
        <span className="text-[15px] leading-tight text-ink-2">{label}</span>
        {text ? <b className="whitespace-nowrap text-xl font-semibold">{text}</b> : (
          <label className="flex shrink-0 items-baseline gap-1.5 whitespace-nowrap text-2xl font-semibold tabular-nums">
            <input
              inputMode="decimal" aria-label={`${label}, valeur exacte`} value={draft ?? show(value)} size={Math.max((draft ?? show(value)).length, 1)}
              className="slider-value w-auto border-b border-dashed border-line-2 bg-transparent p-0 text-right text-2xl font-semibold tabular-nums"
              onFocus={(e) => e.target.select()} onBlur={() => setDraft(null)}
              onChange={(e) => { setDraft(e.target.value); const n = parseNum(e.target.value || "0"); if (Number.isFinite(n)) onChange(Math.min(Math.max(n, min), top ?? Infinity)); }}
            />{unit && <span className="text-lg">{unit}</span>}
          </label>
        )}
      </div>
      <input type="range" className="slider mt-2 w-full" min={min} max={end} step={step} value={value} aria-label={label} aria-valuetext={text ?? `${show(value)} ${unit ?? ""}`} onChange={(e) => onChange(Number(e.target.value))} style={{ "--fill": `${Math.min(Math.max(fill, 0), 100)}%` } as React.CSSProperties} />
    </div>
  );
}
