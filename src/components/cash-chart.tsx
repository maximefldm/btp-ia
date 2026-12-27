"use client";
import { useRef, useState } from "react";
import type { CashDay } from "@/lib/cash";
import { dateFr } from "@/lib/format";

/** Couleurs contrôlées pour rester distinctes, y compris en cas de daltonisme ; le trait (plein, tirets, pointillé) les double. */
export const CASH_COLORS = { likely: "var(--color-serie-1)", careful: "var(--color-serie-2)", signed: "var(--color-serie-4)" };
type Serie = { key: keyof typeof CASH_COLORS; label: string; days: CashDay[] };
const DASH = { likely: undefined, careful: "6 4", signed: "2 3" };
const eur = (c: number) => (c / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const short = (c: number) => `${new Intl.NumberFormat("fr-FR", { notation: "compact", maximumFractionDigits: 1 }).format(c / 100)} €`;

/** Graduations rondes (1, 2, 5 × 10ⁿ) qui encadrent les valeurs et passent par zéro. */
function ticks(min: number, max: number) {
  const raw = (max - min || 100_00) / 4;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let v = Math.floor(min / step) * step; v <= Math.ceil(max / step) * step + step / 2; v += step) out.push(v);
  return out;
}

export function CashChart({ series, relative }: { series: Serie[]; relative?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<number | null>(null);
  const H = 240, W = 1000;
  const n = series[0].days.length;
  const values = series.flatMap((s) => s.days.map((d) => d.balance));
  const t = ticks(Math.min(0, ...values), Math.max(0, ...values));
  const lo = t[0], hi = t[t.length - 1];
  const x = (i: number) => (i / (n - 1)) * W;
  const y = (v: number) => H - ((v - lo) / (hi - lo)) * H;
  const main = series[0].days;
  const low = main.reduce((b, d, i) => (d.balance < main[b].balance ? i : b), 0);
  const line = (days: CashDay[]) => days.map((d, i) => `${x(i).toFixed(1)},${y(d.balance).toFixed(1)}`).join(" ");
  const months = main.flatMap((d, i) => (i === 0 || d.date.endsWith("-01") ? [{ i, label: dateFr(d.date, i === 0 ? { day: "numeric", month: "short" } : { month: "long" }) }] : [])).filter((m, k, l) => k > 0 || !l[1] || l[1].i > 14);
  const move = (clientX: number) => {
    const r = box.current!.getBoundingClientRect();
    setAt(Math.round(Math.min(Math.max((clientX - r.left) / r.width, 0), 1) * (n - 1)));
  };
  return (
    <figure>
      <figcaption className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
        {series.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1.5">
            <svg width={22} height={6} aria-hidden><line x1={1} x2={21} y1={3} y2={3} stroke={CASH_COLORS[s.key]} strokeWidth={2.5} strokeDasharray={DASH[s.key]} /></svg>
            {s.label}
          </span>
        ))}
      </figcaption>
      <div className="flex gap-2">
        <div className="relative w-14 shrink-0 text-right text-[11px] tabular-nums text-muted" style={{ height: H }} aria-hidden>
          {t.map((v) => <span key={v} className="absolute right-0 -translate-y-1/2 whitespace-nowrap" style={{ top: y(v) }}>{short(v)}</span>)}
        </div>
        <div
          ref={box}
          className="relative min-w-0 flex-1 touch-pan-y"
          style={{ height: H }}
          tabIndex={0}
          role="img"
          aria-label={`Trésorerie sur ${Math.round(n / 7)} semaines. Point le plus bas : ${eur(main[low].balance)} le ${dateFr(main[low].date)}. Flèches gauche et droite pour lire chaque jour.`}
          onPointerMove={(e) => move(e.clientX)}
          onPointerDown={(e) => move(e.clientX)}
          onPointerLeave={() => setAt(null)}
          onBlur={() => setAt(null)}
          onKeyDown={(e) => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault();
            setAt((a) => Math.min(Math.max((a ?? 0) + (e.key === "ArrowRight" ? 1 : -1), 0), n - 1));
          }}
        >
          <svg width="100%" height={H} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="overflow-visible" aria-hidden>
            {lo < 0 && <rect x={0} width={W} y={y(0)} height={H - y(0)} fill="var(--color-danger)" opacity={0.08} />}
            {t.map((v) => <line key={v} x1={0} x2={W} y1={y(v)} y2={y(v)} stroke={v === 0 ? "var(--color-muted)" : "var(--color-line)"} strokeWidth={1} vectorEffect="non-scaling-stroke" />)}
            {[...series].reverse().map((s) => <polyline key={s.key} points={line(s.days)} fill="none" stroke={CASH_COLORS[s.key]} strokeWidth={s.key === "likely" ? 2.5 : 2} strokeDasharray={DASH[s.key]} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />)}
            {at != null && <line x1={x(at)} x2={x(at)} y1={0} y2={H} stroke="var(--color-ink-2)" strokeWidth={1} vectorEffect="non-scaling-stroke" />}
          </svg>
          <span className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-paper" style={{ left: `${(low / (n - 1)) * 100}%`, top: y(main[low].balance), background: main[low].balance < 0 && !relative ? "var(--color-danger)" : CASH_COLORS.likely }} />
          {at == null && (
            <span className="pointer-events-none absolute whitespace-nowrap rounded bg-paper/90 px-1 text-xs font-medium text-ink" style={{ top: Math.min(y(main[low].balance) + 8, H - 20), ...(low > n / 2 ? { right: `${100 - (low / (n - 1)) * 100}%` } : { left: `${(low / (n - 1)) * 100}%` }) }}>
              Plus bas : {eur(main[low].balance)}
            </span>
          )}
          {at != null && (
            <div className="pointer-events-none absolute top-0 z-10 rounded-lg border border-line bg-paper px-3 py-2 text-xs shadow-sm" style={at > n / 2 ? { right: `calc(${100 - (at / (n - 1)) * 100}% + 8px)` } : { left: `calc(${(at / (n - 1)) * 100}% + 8px)` }}>
              <div className="mb-1 font-medium">{dateFr(main[at].date, { weekday: "short", day: "numeric", month: "long" })}</div>
              {series.map((s) => (
                <div key={s.key} className="flex items-center justify-between gap-4 whitespace-nowrap">
                  <span className="inline-flex items-center gap-1.5 text-ink-2"><span className="h-2 w-2 rounded-full" style={{ background: CASH_COLORS[s.key] }} />{s.label}</span>
                  <span className="tabular-nums">{eur(s.days[at].balance)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="relative ml-16 mt-1.5 h-4 text-[11px] text-muted" aria-hidden>
        {months.map((m) => <span key={m.i} className="absolute whitespace-nowrap" style={{ left: `${(m.i / (n - 1)) * 100}%` }}>{m.label}</span>)}
      </div>
    </figure>
  );
}
