import { ArrowDownRight, ArrowRight, ArrowUpRight } from "lucide-react";

/**
 * Petits visuels statiques (SVG rendu côté serveur, aucune animation) : mini-courbes, barres de progression,
 * jauge de budget, flèches de tendance, histogramme mensuel. Chaque visuel porte une description textuelle.
 */

/** Noir, gris et orange pour les séries ; vert, ambre et rouge pour les états. */
export const PALETTE = { revenue: "#1b1c1f", collected: "#9b9c99", expenses: "#ee7623", ok: "#2f7d4f", warn: "#c58a2c", danger: "#b3372f", neutral: "#a5a6a3" };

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
            <line key={t} x1={0} x2={100} y1={height * t + 0.5} y2={height * t + 0.5} stroke="#eceef2" strokeWidth={1} vectorEffect="non-scaling-stroke" />
          ))}
          <line x1={0} x2={100} y1={height - 0.5} y2={height - 0.5} stroke="#d4d4d8" strokeWidth={1} vectorEffect="non-scaling-stroke" />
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
