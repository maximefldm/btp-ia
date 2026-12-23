import { ArrowDownRight, ArrowRight, ArrowUpRight } from "lucide-react";
import Link from "next/link";

/**
 * Petits visuels statiques (SVG rendu côté serveur, aucune animation) : mini-courbes, barres de progression,
 * jauge de budget, flèches de tendance, histogramme mensuel. Chaque visuel porte une description textuelle.
 */

/** Les couleurs viennent du thème (globals.css) : ne pas en écrire ici. */
export const PALETTE = { revenue: "var(--color-serie-1)", expenses: "var(--color-serie-2)", collected: "var(--color-serie-3)", neutral: "var(--color-serie-4)", ok: "var(--color-ok)", warn: "var(--color-warn)", danger: "var(--color-danger)" };

export function Sparkline({ values, color = PALETTE.revenue, width = 96, height = 28, label }: { values: number[]; color?: string; width?: number; height?: number; label?: string }) {
  if (values.length < 2) return null;
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const span = max - min || 1;
  const pts = values.map((v, i) => [(i / (values.length - 1)) * (width - 4) + 2, height - 3 - ((v - min) / span) * (height - 6)] as const);
  const line = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const area = `2,${height - 1} ${line} ${width - 2},${height - 1}`;
  const [lx, ly] = pts[pts.length - 1];
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label ?? "Évolution"}>
      <polygon points={area} fill={color} opacity={0.1} />
      <polyline points={line} fill="none" stroke={color} strokeWidth={1.8} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={lx} cy={ly} r={2.4} fill={color} />
    </svg>
  );
}

/** Variation par rapport à la période précédente. `invert` : une hausse est mauvaise (dépenses, retards). */
export function Trend({ current, previous, invert, suffix = "vs mois dernier" }: { current: number; previous: number; invert?: boolean; suffix?: string }) {
  if (!previous) return <span className="text-xs text-muted">{suffix ? "Pas d'historique" : "—"}</span>;
  const pct = Math.round(((current - previous) / Math.abs(previous)) * 100);
  const flat = Math.abs(pct) < 2;
  const good = flat ? null : (pct > 0) !== !!invert;
  const color = flat ? "text-muted" : good ? "text-ok" : "text-danger";
  const Icon = flat ? ArrowRight : pct > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={`inline-flex items-center gap-0.5 text-xs font-medium ${color}`}>
      <Icon size={13} strokeWidth={2.4} aria-hidden />
      {flat ? "stable" : `${pct > 0 ? "+" : ""}${pct} %`}
      {suffix && <span className="ml-1 font-normal text-muted">{suffix}</span>}
    </span>
  );
}

export function Progress({ value, color, label, className }: { value: number; color?: string; label?: string; className?: string }) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  const c = color ?? (v >= 100 ? PALETTE.ok : PALETTE.revenue);
  return (
    <div className={`h-1.5 overflow-hidden rounded-full bg-track ${className ?? "w-20"}`} role="progressbar" aria-valuenow={v} aria-valuemin={0} aria-valuemax={100} aria-label={label ?? `Avancement ${v} %`}>
      <div className="h-full rounded-full" style={{ width: `${v}%`, background: c }} />
    </div>
  );
}

/** Couleur d'un chantier selon avancement et retard. */
export const siteColor = (s: { status: string; progress: number }) => (s.status === "delayed" ? PALETTE.danger : s.progress >= 100 ? PALETTE.ok : s.status === "paused" ? PALETTE.neutral : PALETTE.revenue);

/** Jauge en demi-cercle : part du budget consommée (vert < 80 %, orange < 100 %, rouge au-delà). */
export function Gauge({ ratio, label, size = 120 }: { ratio: number | null; label: string; size?: number }) {
  const r = (size - 14) / 2;
  const cx = size / 2;
  const cy = size / 2 + 2;
  const v = ratio == null ? 0 : Math.max(0, Math.min(ratio, 1.2));
  const color = ratio == null ? PALETTE.neutral : ratio >= 1 ? PALETTE.danger : ratio >= 0.8 ? PALETTE.warn : PALETTE.ok;
  const arc = (t: number) => {
    const a = Math.PI * (1 - Math.min(t, 1));
    return [cx + r * Math.cos(a), cy - r * Math.sin(a)] as const;
  };
  const [ex, ey] = arc(v);
  const pct = ratio == null ? "—" : `${Math.round(ratio * 100)} %`;
  return (
    <svg width={size} height={size / 2 + 18} viewBox={`0 0 ${size} ${size / 2 + 18}`} role="img" aria-label={`${label} : ${pct}`}>
      <path d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`} fill="none" stroke="var(--color-track)" strokeWidth={10} strokeLinecap="round" />
      {v > 0 && <path d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${ex.toFixed(2)} ${ey.toFixed(2)}`} fill="none" stroke={color} strokeWidth={10} strokeLinecap="round" />}
      <text x={cx} y={cy - 4} textAnchor="middle" fontSize={size / 6} fontWeight={600} fill="currentColor">{pct}</text>
      <text x={cx} y={cy + 14} textAnchor="middle" fontSize={10} fill="var(--color-muted)">{label}</text>
    </svg>
  );
}

const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
export const monthLabel = (ym: string) => MONTHS[Number(ym.slice(5, 7)) - 1] ?? ym;

/** Histogramme groupé par mois (montants en centimes), avec légende. */
export function MonthBars({ data, series, height = 160 }: { data: { month: string; values: Record<string, number> }[]; series: { key: string; label: string; color: string }[]; height?: number }) {
  const max = Math.max(1, ...data.flatMap((d) => series.map((s) => d.values[s.key] ?? 0)));
  const groupW = 100 / data.length;
  const barW = (groupW * 0.7) / series.length;
  const fmt = (c: number) => new Intl.NumberFormat("fr-FR", { notation: "compact", maximumFractionDigits: 1 }).format(c / 100) + " €";
  const summary = data.map((d) => `${monthLabel(d.month)} : ${series.map((s) => `${s.label} ${fmt(d.values[s.key] ?? 0)}`).join(", ")}`).join(" ; ");
  return (
    <figure>
      <div className="flex gap-2">
        <div className="flex flex-col justify-between py-0.5 text-right text-[10px] text-muted" style={{ height }}>
          <span>{fmt(max)}</span>
          <span>{fmt(max / 2)}</span>
          <span>0</span>
        </div>
        <svg className="flex-1" height={height} viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" role="img" aria-label={summary}>
          {[0, 0.5].map((t) => (
            <line key={t} x1={0} x2={100} y1={height * t + 0.5} y2={height * t + 0.5} stroke="var(--color-line)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
          ))}
          <line x1={0} x2={100} y1={height - 0.5} y2={height - 0.5} stroke="var(--color-line-2)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
          {data.map((d, i) =>
            series.map((s, j) => {
              const v = d.values[s.key] ?? 0;
              const h = (v / max) * (height - 4);
              return <rect key={`${d.month}-${s.key}`} x={i * groupW + groupW * 0.15 + j * barW} y={height - h} width={barW * 0.9} height={h} rx={0.6} fill={s.color} />;
            }),
          )}
        </svg>
      </div>
      <div className="ml-10 mt-1 flex justify-around text-[10px] text-muted">
        {data.map((d) => (
          <span key={d.month}>{monthLabel(d.month)}</span>
        ))}
      </div>
      <figcaption className="mt-2 flex flex-wrap gap-3 text-xs text-ink-2">
        {series.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />
            {s.label}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

/** Barre empilée « répartition » (ex. statuts des factures) avec légende. */
export function SplitBar({ parts }: { parts: { label: string; value: number; color: string }[] }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  if (!total) return null;
  return (
    <div>
      <div className="flex h-2 overflow-hidden rounded-full bg-track" role="img" aria-label={parts.map((p) => `${p.label} ${p.value}`).join(", ")}>
        {parts.filter((p) => p.value > 0).map((p) => (
          <div key={p.label} style={{ width: `${(p.value / total) * 100}%`, background: p.color }} />
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-3 text-xs text-ink-2">
        {parts.map((p) => (
          <span key={p.label} className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: p.color }} />
            {p.label} <span className="text-muted">{p.value}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

/** Courbe lissée passant par chaque point, sans dépasser les valeurs réelles. */
const smooth = (pts: (readonly [number, number])[]) =>
  pts.map(([x, y], i) => {
    if (!i) return `M${x.toFixed(2)},${y.toFixed(2)}`;
    const [px, py] = pts[i - 1];
    const m = ((px + x) / 2).toFixed(2);
    return `C${m},${py.toFixed(2)} ${m},${y.toFixed(2)} ${x.toFixed(2)},${y.toFixed(2)}`;
  }).join("");

/** Plafond d'axe rond : 20 600 € → 24 000 €. */
const niceMax = (v: number) => {
  const p = 10 ** Math.floor(Math.log10(Math.max(v, 1)));
  return ([1, 1.2, 1.5, 1.8, 2.1, 2.4, 3, 4.5, 6, 7.5, 9].find((k) => k * p >= v) ?? 10) * p;
};
const compactEuros = (c: number) => `${new Intl.NumberFormat("fr-FR", { notation: "compact", maximumFractionDigits: 1 }).format(c / 100)} €`;

/** Courbes mensuelles (centimes). La première série est remplie ; le détail d'un mois s'affiche au survol, au toucher ou au clavier. */
export function AreaChart({ data, series, height = 220 }: { data: { month: string; values: Record<string, number> }[]; series: { key: string; label: string; color: string }[]; height?: number }) {
  if (data.length < 2) return null;
  const max = niceMax(Math.max(100, ...data.flatMap((d) => series.map((s) => d.values[s.key] ?? 0))));
  const x = (i: number) => (i / (data.length - 1)) * 100;
  const y = (v: number) => (1 - Math.max(v, 0) / max) * height;
  return (
    <figure className="pl-12">
      <div className="relative" style={{ height }}>
        {[1, 2 / 3, 1 / 3, 0].map((t) => (
          <div key={t} aria-hidden className="absolute inset-x-0 border-t border-line" style={{ top: height * (1 - t) }}>
            {t > 0 && <span className="absolute right-full top-0 -translate-y-1/2 whitespace-nowrap pr-2 text-[11px] tabular-nums text-muted">{compactEuros(max * t)}</span>}
          </div>
        ))}
        <svg aria-hidden className="absolute inset-0 h-full w-full overflow-visible" viewBox={`0 0 100 ${height}`} preserveAspectRatio="none">
          {series.map((s, k) => {
            const path = smooth(data.map((d, i) => [x(i), y(d.values[s.key] ?? 0)] as const));
            return (
              <g key={s.key}>
                {k === 0 && <path d={`${path}L100,${height}L0,${height}Z`} fill={s.color} opacity={0.12} />}
                <path d={path} fill="none" stroke={s.color} strokeWidth={k === 0 ? 2.5 : 2} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
              </g>
            );
          })}
        </svg>
        <ul className="absolute inset-0">
          {data.map((d, i) => (
            <li key={d.month} tabIndex={0} aria-label={`${monthLabel(d.month)} : ${series.map((s) => `${s.label} ${compactEuros(d.values[s.key] ?? 0)}`).join(", ")}`} className="group absolute inset-y-0 -translate-x-1/2 outline-none" style={{ left: `${x(i)}%`, width: `${100 / data.length}%` }}>
              <span className="absolute inset-y-0 left-1/2 hidden border-l border-dashed border-line-2 group-hover:block group-focus:block" />
              {series.map((s) => <span key={s.key} className="absolute left-1/2 hidden h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-paper group-hover:block group-focus:block" style={{ top: y(d.values[s.key] ?? 0), background: s.color }} />)}
              <span className={`pointer-events-none absolute top-1 z-10 hidden whitespace-nowrap rounded-lg bg-ink px-3 py-2 text-xs text-white shadow-lg group-hover:block group-focus:block ${i < data.length / 2 ? "left-1/2 ml-3" : "right-1/2 mr-3"}`}>
                <span className="mb-1 block font-semibold first-letter:uppercase">{monthLabel(d.month)}</span>
                {series.map((s) => <span key={s.key} className="flex items-center gap-2 tabular-nums"><i className="h-2 w-2 rounded-sm" style={{ background: s.color }} />{s.label}<b className="ml-auto pl-3 font-semibold">{compactEuros(d.values[s.key] ?? 0)}</b></span>)}
              </span>
            </li>
          ))}
        </ul>
      </div>
      <div aria-hidden className="mt-2 flex justify-between text-xs text-muted">
        {data.map((d) => <span key={d.month} className="first-letter:uppercase">{monthLabel(d.month)}</span>)}
      </div>
    </figure>
  );
}

export function Legend({ series }: { series: { label: string; color: string }[] }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
      {series.map((s) => <span key={s.label} className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />{s.label}</span>)}
    </div>
  );
}

const DAY = 86_400_000;
const at = (d: string) => Date.parse(`${d}T12:00:00Z`);
export type TimelineRow = { id: string; name: string; detail?: string; href?: string; start: string | null; end: string | null; progress: number; late?: boolean; note?: string };

/**
 * Barres sur un calendrier. La partie pleine est ce qui est fait, le rouge signale un retard.
 * Par défaut six semaines autour d'aujourd'hui ; `fit` cale le calendrier sur les dates des lignes.
 */
export function Timeline({ rows, today, fit }: { rows: TimelineRow[]; today: string; fit?: boolean }) {
  const dated = rows.filter((r) => r.start || r.end);
  if (!dated.length) return null;
  const monday = (t: number) => t - ((new Date(t).getUTCDay() + 6) % 7) * DAY;
  const starts = dated.map((r) => at(r.start ?? r.end!));
  const ends = dated.map((r) => at(r.end ?? r.start!));
  const from = monday(fit ? Math.min(...starts, at(today)) : at(today) - 7 * DAY);
  const weeks = fit ? Math.max(2, Math.ceil((Math.max(...ends, at(today)) + DAY - from) / (7 * DAY))) : 6;
  const span = weeks * 7 * DAY;
  const pos = (t: number) => Math.max(0, Math.min(100, ((t - from) / span) * 100));
  const step = Math.ceil(weeks / 6);
  const now = pos(at(today));
  return (
    <div className="relative">
      <div aria-hidden className="mb-1.5 flex text-xs text-muted sm:ml-48">
        {Array.from({ length: weeks }, (_, i) => <span key={i} className="min-w-0 flex-1 whitespace-nowrap">{i % step === 0 && Math.abs((i / weeks) * 100 + 3 - now) > 7 ? new Date(from + i * 7 * DAY).toLocaleDateString("fr-FR", { timeZone: "UTC", day: "numeric", month: "short" }) : ""}</span>)}
      </div>
      <ul className="border-t border-line">
        {dated.map((r) => {
          const s = at(r.start ?? r.end!);
          const e = Math.max(at(r.end ?? r.start!) + DAY, s + DAY);
          const [l, w] = [pos(s), Math.max(pos(e) - pos(s), 1.2)];
          const done = Math.max(0, Math.min(100, ((pos(s + (e - s) * (Math.min(r.progress, 100) / 100)) - l) / w) * 100));
          const color = r.late ? PALETTE.danger : r.progress >= 100 ? PALETTE.ok : PALETTE.revenue;
          const label = r.note ?? `${r.progress} %`;
          const inside = w > 22 && (done < 60 || done >= 100);
          const body = (
            <>
              <span className="block min-w-0 sm:w-48 sm:shrink-0 sm:pr-3">
                <span className="block truncate text-sm font-semibold">{r.name}</span>
                {r.detail && <span className="block truncate text-xs text-ink-2">{r.detail}</span>}
              </span>
              <span className="relative mt-1.5 block h-7 flex-1 sm:mt-0" role="img" aria-label={`${r.name} : ${r.progress} % fait${r.late ? ", en retard" : ""}`}>
                <span className="absolute inset-y-0 overflow-hidden rounded-md" style={{ left: `${l}%`, width: `${w}%`, background: `color-mix(in srgb, ${color} 16%, var(--color-paper))` }}>
                  <span className="absolute inset-y-0 left-0" style={{ width: `${done}%`, background: color }} />
                </span>
                <span className="absolute inset-y-0 flex items-center whitespace-nowrap text-xs font-semibold tabular-nums" style={inside ? { right: `${100 - l - w}%`, paddingRight: 8, color: done >= 100 ? "#fff" : color } : l + w > 70 ? { right: `${100 - l}%`, paddingRight: 6, color } : { left: `${l + w}%`, paddingLeft: 6, color }}>{label}</span>
              </span>
            </>
          );
          const cls = "py-2.5 sm:flex sm:items-center";
          return <li key={r.id} className="border-b border-line last:border-0">{r.href ? <Link href={r.href} className={`block hover:bg-soft ${cls}`}>{body}</Link> : <div className={cls}>{body}</div>}</li>;
        })}
      </ul>
      <div aria-hidden className="pointer-events-none absolute inset-y-0 left-0 right-0 sm:left-48">
        <span className="absolute bottom-0 top-6 border-l-2 border-ink/70" style={{ left: `${now}%` }} />
        <span className="absolute top-0 -translate-x-1/2 rounded bg-ink px-1.5 py-0.5 text-[11px] font-semibold text-white" style={{ left: `${now}%` }}>Auj.</span>
      </div>
    </div>
  );
}

/** Une mesure face à son repère (budget, avancement attendu). `parts` s'additionnent. */
export function Measure({ parts, max, mark, markLabel, label }: { parts: { label: string; value: number; color: string }[]; max: number; mark?: number | null; markLabel?: string; label: string }) {
  const pct = (v: number) => Math.max(0, Math.min(100, (v / (max || 1)) * 100));
  return (
    <div role="img" aria-label={label} className={mark != null ? "pt-5" : undefined}>
      <div className="relative">
        <div className="flex h-3.5 overflow-hidden rounded-full bg-track">
          {parts.map((p) => <span key={p.label} style={{ width: `${pct(p.value)}%`, background: p.color }} />)}
        </div>
        {mark != null && (
          <span aria-hidden className="absolute -top-1 h-5.5 border-l-2 border-ink" style={{ left: `${pct(mark)}%` }}>
            <span className={`absolute -top-5 whitespace-nowrap text-xs text-ink-2 ${pct(mark) > 60 ? "right-0" : "left-0"}`}>{markLabel}</span>
          </span>
        )}
      </div>
    </div>
  );
}
