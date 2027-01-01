import Link from "@/components/link";
import clsx from "clsx";
import { Camera, Ear, Glasses, Headphones, MapPin, Mic, Router, Ruler, ScanEye, ScanLine, Siren, Thermometer, Volume2, Wind, type LucideIcon } from "lucide-react";
import type { DeviceCategory } from "@/lib/connect";
import type { Product } from "@/lib/connect-catalog";
import { metricLabel, metricText, type DeviceRule } from "@/lib/connect";
import { dateTimeFr } from "@/lib/format";
import { PALETTE } from "./charts";

const BY_CATEGORY: Record<DeviceCategory, LucideIcon> = { hub: Router, sensor: Thermometer, tracker: MapPin, camera: Camera, measure: Ruler, safety: Siren, voice: Mic, glasses: Glasses };
const BY_PRODUCT: Record<string, LucideIcon> = { "moa-patch": Ear, "peltor-ws-alert-xpv": Headphones, "peltor-ws-alert-x": Headphones, "3m-worktunes-connect": Headphones, "meta-quest-3s": ScanEye, "milesight-ws302": Volume2, "milesight-am319": Wind, "milesight-am308l": Wind, "flir-one-edge-pro": ScanLine, "hikmicro-mini2-plus-v2": ScanLine };

export function DeviceIcon({ category, product, size = 18 }: { category: DeviceCategory; product?: string | null; size?: number }) {
  const Icon = (product && BY_PRODUCT[product]) || BY_CATEGORY[category] || Router;
  return <Icon size={size} strokeWidth={1.7} aria-hidden />;
}

/** Photo d'un produit sur fond clair, illustration toujours annoncée, ou son icône tant que nous n'avons pas de photo autorisée. */
export function ProductImage({ p, priority, small, className }: { p: Pick<Product, "key" | "name" | "category" | "photo">; priority?: boolean; small?: boolean; className?: string }) {
  if (!p.photo)
    return (
      <span className={clsx("tile flex flex-col items-center justify-center gap-2", className)}>
        <DeviceIcon category={p.category} product={p.key} size={small ? 22 : 52} />
        {!small && <span className="text-xs text-muted">Photo à venir</span>}
      </span>
    );
  return (
    <span className={clsx("relative block overflow-hidden bg-[#f1f3f5]", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element -- déjà réduite en WebP, servie telle quelle */}
      <img src={p.photo.src} alt={p.photo.illustration ? `Illustration : ${p.name}` : p.name} loading={priority ? undefined : "lazy"} decoding="async" className={clsx("absolute inset-0 h-full w-full", p.photo.scene ? "object-cover" : small ? "object-contain p-1" : "object-contain p-6")} />
      {p.photo.illustration && !small && <span className="absolute bottom-2 left-2 rounded-md bg-white/90 px-1.5 py-0.5 text-[11px] font-medium text-[#3d434b]">Illustration</span>}
    </span>
  );
}

/** Onglets de l'espace Connect : seulement ceux auxquels la personne a droit. */
export function ConnectTabs({ current, see }: { current: string; see: { devices: boolean; orders: boolean; measure: boolean } }) {
  const tabs = [
    { href: "/connect", label: "Catalogue", on: true },
    { href: "/connect/devices", label: "Mes appareils", on: see.devices },
    { href: "/connect/control", label: "Centre de contrôle", on: see.devices },
    { href: "/connect/measure", label: "Mesures", on: see.measure },
    { href: "/connect/orders", label: "Commandes", on: see.orders },
  ].filter((t) => t.on);
  return (
    <nav aria-label="BTP IA Connect" className="-mx-4 mb-4 flex gap-1.5 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0">
      {tabs.map((t) => (
        <Link key={t.href} href={t.href} aria-current={t.href === current ? "page" : undefined} className={clsx("press shrink-0 whitespace-nowrap rounded-full border px-3.5 py-2 text-sm", t.href === current ? "border-transparent bg-brand font-semibold text-white" : "border-line bg-paper text-ink-2 hover:bg-soft")}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

/** Évolution d'une mesure dans le temps, avec les limites réglées. */
export function MetricChart({ metric, points, rule, height = 150 }: { metric: string; points: { at: Date; v: number }[]; rule?: DeviceRule; height?: number }) {
  if (points.length < 2) return null;
  const vs = points.map((p) => p.v), limits = [rule?.min, rule?.max].filter((x): x is number => x != null);
  const [lo, hi] = [Math.min(...vs, ...limits), Math.max(...vs, ...limits)];
  const pad = (hi - lo || Math.abs(hi) || 1) * 0.12;
  const [min, max] = [lo - pad, hi + pad];
  const [t0, t1] = [points[0].at.getTime(), points[points.length - 1].at.getTime()];
  const x = (t: number) => ((t - t0) / (t1 - t0 || 1)) * 100;
  const y = (v: number) => (1 - (v - min) / (max - min)) * height;
  const out = (v: number) => (rule?.max != null && v > rule.max) || (rule?.min != null && v < rule.min);
  const worst = points.filter((p) => out(p.v)).length;
  return (
    <figure>
      <figcaption className="mb-2 flex flex-wrap items-baseline justify-between gap-2 text-sm">
        <span className="font-semibold">{metricLabel(metric)}</span>
        <span className="text-xs text-muted">de {metricText(metric, Math.min(...vs))} à {metricText(metric, Math.max(...vs))}{worst > 0 && `, ${worst} relevé(s) hors limites`}</span>
      </figcaption>
      <div className="relative" style={{ height }} role="img" aria-label={`${metricLabel(metric)}, dernière valeur ${metricText(metric, vs[vs.length - 1])}`}>
        <svg aria-hidden className="absolute inset-0 h-full w-full overflow-visible" viewBox={`0 0 100 ${height}`} preserveAspectRatio="none">
          {limits.map((l) => <line key={l} x1="0" x2="100" y1={y(l)} y2={y(l)} stroke={PALETTE.danger} strokeWidth="1.25" strokeDasharray="5 4" vectorEffect="non-scaling-stroke" />)}
          <polyline points={points.map((p) => `${x(p.at.getTime()).toFixed(2)},${y(p.v).toFixed(2)}`).join(" ")} fill="none" stroke={PALETTE.revenue} strokeWidth="2.25" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </svg>
        {limits.map((l) => <span key={l} aria-hidden className="absolute right-0 -translate-y-full text-[11px] text-danger" style={{ top: y(l) }}>limite {metricText(metric, l)}</span>)}
      </div>
      <div aria-hidden className="mt-1.5 flex justify-between text-[11px] text-muted"><span>{dateTimeFr(points[0].at)}</span><span>{dateTimeFr(points[points.length - 1].at)}</span></div>
    </figure>
  );
}
