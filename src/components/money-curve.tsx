"use client";
import { useId, useRef, useState } from "react";
import type { CashDay } from "@/lib/cash";
import { dateFr } from "@/lib/format";

const eur = (c: number) => `${Math.round(c / 100).toLocaleString("fr-FR").replace("-", "−")} €`;
type Line = { label: string; days: CashDay[] };

/** Graduations rondes (1, 2, 5 × 10ⁿ) qui encadrent les valeurs et passent par zéro. */
function ticks(min: number, max: number) {
  const raw = (max - min || 100_00) / 4;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let v = Math.floor(min / step) * step; v <= Math.ceil(max / step) * step + step / 2; v += step) out.push(v);
  return out;
}

/**
 * L'argent en banque, jour par jour, en grand : la courbe, son point le plus bas, ce qui se passerait sans rien changer (pointillé)
 * et si ça va moins bien (zone teintée). Se lit au doigt, à la souris ou aux flèches du clavier.
 */
export function MoneyCurve({ title, main, compare, worse, mark, relative }: { title: string; main: Line; compare?: Line; worse?: Line; mark?: { i: number; label: string }; /** Solde inconnu : seules les variations ont un sens. */ relative?: boolean }) {
  const id = useId(), box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<number | null>(null);
  const W = 1000, H = 1000, days = main.days, n = days.length;
  const values = [main, compare, worse].flatMap((l) => l?.days.map((d) => d.balance) ?? []);
  const t = ticks(Math.min(0, ...values), Math.max(0, ...values)), lo = t[0], hi = t[t.length - 1];
  const x = (i: number) => (i / (n - 1)) * W, y = (v: number) => H - ((v - lo) / (hi - lo)) * H;
  const pct = (i: number) => `${(i / (n - 1)) * 100}%`, top = (v: number) => `${y(v) / 10}%`;
  const pts = (d: CashDay[]) => d.map((p, i) => `${x(i).toFixed(1)},${y(p.balance).toFixed(1)}`);
  const low = days.reduce((b, d, i) => (d.balance < days[b].balance ? i : b), 0), under = !relative && days[low].balance < 0;
  const months = days.flatMap((d, i) => (d.date.endsWith("-01") && i < n - 6 ? [{ i, label: dateFr(d.date, { month: "short" }) }] : []));
  const every = Math.ceil(months.length / 6);
  const move = (clientX: number) => { const r = box.current!.getBoundingClientRect(); setAt(Math.round(Math.min(Math.max((clientX - r.left) / r.width, 0), 1) * (n - 1))); };
  const end = days[n - 1].balance, other = compare?.days[n - 1].balance;
  // Les deux montants de fin ne se chevauchent pas : 9 % d'écart au moins.
  const gap = other == null ? 0 : (y(other) - y(end)) / 10, push = other != null && Math.abs(gap) < 9 ? (gap >= 0 ? 1 : -1) * (9 - Math.abs(gap)) : 0;
  const legend = [{ l: main, k: "main" }, ...(compare ? [{ l: compare, k: "compare" }] : []), ...(worse ? [{ l: worse, k: "worse" }] : [])];
  return (
    <figure className="card curve-stage overflow-hidden p-4 sm:p-6">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <span className="text-lg font-semibold sm:text-xl">{title}</span>
        <span className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-ink-2">
          {legend.map(({ l, k }) => (
            <span key={k} className="inline-flex items-center gap-2">
              {k === "worse" ? <span aria-hidden className="curve-worse h-3.5 w-6 rounded" /> : k === "main" ? <span aria-hidden className="curve-main h-1.5 w-6 rounded-full" /> : <span aria-hidden className="w-6 border-t-2 border-dotted border-ink" />}{l.label}
            </span>
          ))}
        </span>
      </figcaption>
      <div className="mt-6 flex gap-3">
        <div
          ref={box} tabIndex={0} role="img"
          aria-label={`${title}. Au plus bas : ${eur(days[low].balance)} le ${dateFr(days[low].date)}. À la fin : ${eur(end)}. Flèches gauche et droite pour lire chaque jour.`}
          className="relative h-64 min-w-0 flex-1 touch-pan-y sm:h-80 xl:h-96"
          onPointerMove={(e) => move(e.clientX)} onPointerDown={(e) => move(e.clientX)} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)}
          onKeyDown={(e) => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault();
            setAt((a) => Math.min(Math.max((a ?? 0) + (e.key === "ArrowRight" ? 1 : -1), 0), n - 1));
          }}
        >
          {t.map((v) => <span key={v} aria-hidden className={`absolute inset-x-0 border-t ${v === 0 ? "border-muted" : "border-line"}`} style={{ top: top(v) }}><span className="absolute bottom-0.5 left-0 text-[13px] tabular-nums text-ink-2">{eur(v)}</span></span>)}
          <svg width="100%" height="100%" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 overflow-visible" aria-hidden>
            <defs>
              <linearGradient id={`${id}s`} gradientUnits="userSpaceOnUse" x1="0" x2={W} y1="0" y2="0"><stop offset="0" stopColor="var(--curve-a)" /><stop offset=".5" stopColor="var(--curve-b)" /><stop offset="1" stopColor="var(--curve-c)" /></linearGradient>
              <linearGradient id={`${id}f`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--curve-b)" stopOpacity=".42" /><stop offset="1" stopColor="var(--curve-b)" stopOpacity="0" /></linearGradient>
            </defs>
            {lo < 0 && !relative && <rect x={0} width={W} y={y(0)} height={H - y(0)} fill="var(--color-danger)" opacity={0.1} />}
            <polygon points={`0,${H} ${pts(days).join(" ")} ${W},${H}`} fill={`url(#${id}f)`} />
            {worse && <polygon points={[...pts(days), ...pts(worse.days).reverse()].join(" ")} fill="var(--curve-c)" opacity={0.24} />}
            {compare && <polyline points={pts(compare.days).join(" ")} fill="none" stroke="var(--color-ink)" strokeWidth={2} strokeDasharray="1 6" strokeLinecap="round" vectorEffect="non-scaling-stroke" opacity={0.85} />}
          </svg>
          <svg width="100%" height="100%" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="curve-glow absolute inset-0 overflow-visible" aria-hidden>
            <polyline points={pts(days).join(" ")} fill="none" stroke={`url(#${id}s)`} strokeWidth={4} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          </svg>
          {mark && (
            <span className="pointer-events-none absolute bottom-0 border-l border-dashed border-ok" style={{ left: pct(mark.i), top: 0 }}>
              <span className="absolute -left-2 h-4 w-4 -translate-y-1/2 rounded-full border-[3px] border-paper bg-ok" style={{ top: top(days[mark.i].balance) }} />
              {at == null && <span className={`absolute -top-3 whitespace-nowrap rounded-xl bg-ink px-3 py-1.5 text-sm font-semibold text-paper ${mark.i > n * 0.6 ? "right-0" : mark.i < n * 0.3 ? "left-0" : "-translate-x-1/2"}`}><span className="block text-xs font-medium opacity-75">{dateFr(days[mark.i].date, { day: "numeric", month: "long" })}</span>{mark.label}</span>}
            </span>
          )}
          <span className={`pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-paper ${under ? "bg-danger" : "bg-warn"}`} style={{ left: pct(low), top: top(days[low].balance) }} />
          {at == null && <span className={`curve-tag pointer-events-none absolute whitespace-nowrap rounded-lg px-2 py-0.5 text-[15px] font-semibold ${under ? "text-danger" : "text-warn"}`} style={{ top: `min(calc(${top(days[low].balance)} + 12px), calc(100% - 28px))`, ...(low > n / 2 ? { right: `${100 - (low / (n - 1)) * 100}%` } : { left: `min(${pct(low)}, 60%)` }) }}>Au plus bas : {eur(days[low].balance)}</span>}
          {at != null && (
            <>
              <span aria-hidden className="pointer-events-none absolute inset-y-0 border-l border-ink-2" style={{ left: pct(at) }} />
              <div className="pointer-events-none absolute top-0 z-10 min-w-44 rounded-xl bg-ink px-3.5 py-2.5 text-sm text-paper" style={at > n / 2 ? { right: `calc(${100 - (at / (n - 1)) * 100}% + 10px)` } : { left: `calc(${pct(at)} + 10px)` }}>
                <div className="mb-1 font-semibold">{dateFr(days[at].date, { day: "numeric", month: "long", year: "numeric" })}</div>
                {legend.map(({ l, k }) => <div key={k} className="flex justify-between gap-4"><span className="opacity-80">{l.label}</span><b className="whitespace-nowrap font-semibold tabular-nums">{eur(l.days[at].balance)}</b></div>)}
              </div>
            </>
          )}
        </div>
        <div aria-hidden className="relative hidden w-24 shrink-0 text-[17px] font-semibold tabular-nums sm:block">
          <span className="absolute -translate-y-1/2 whitespace-nowrap" style={{ top: `${y(end) / 10}%`, color: "var(--curve-c)" }}>{eur(end)}</span>
          {other != null && other !== end && <span className="absolute -translate-y-1/2 whitespace-nowrap font-medium text-ink-2" style={{ top: `${y(other) / 10 + push}%` }}>{eur(other)}</span>}
        </div>
      </div>
      <div className="relative mt-3 h-5 text-sm text-ink-2 sm:mr-27" aria-hidden>
        {months.map((m, k) => <span key={m.i} className={`absolute whitespace-nowrap ${k % every ? "max-sm:hidden" : ""}`} style={{ left: pct(m.i) }}>{m.label}</span>)}
      </div>
    </figure>
  );
}
