"use client";
import { useEffect, useRef, useState } from "react";
import Link from "@/components/link";
import { Minus, Plus } from "lucide-react";
import clsx from "clsx";

export type MapPoint = { id: string; name: string; lat: number; lon: number; href?: string; detail?: string; tone?: "red" | "amber" | "green" | "blue" | "gray" };

const T = 256;
const MIN = 4;
const MAX = 18;
/** Position dans le monde, en pixels, à un niveau de zoom (projection Web Mercator). */
const project = (lat: number, lon: number, z: number) => {
  const s = T * 2 ** z;
  const r = (lat * Math.PI) / 180;
  return { x: ((lon + 180) / 360) * s, y: ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * s };
};
const TONE = { red: "bg-danger", amber: "bg-warn", green: "bg-ok", blue: "bg-brand", gray: "bg-muted" };

/** Carte Plan IGN : glisser, zoomer, toucher un chantier. Au doigt, il faut toucher la carte d'abord, sinon elle bloquerait le défilement de la page. */
export function SiteMap({ points, className }: { points: MapPoint[]; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<{ x: number; y: number; z: number } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [touch, setTouch] = useState(false);
  const drag = useRef<{ px: number; py: number; x: number; y: number; moved: boolean } | null>(null);

  useEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const out = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setTouch(false);
    window.addEventListener("pointerdown", out);
    return () => window.removeEventListener("pointerdown", out);
  }, []);

  // Cadrage de départ : tous les points visibles.
  const fit = (() => {
    if (!size.w || !points.length) return null;
    for (let z = points.length === 1 ? 15 : 16; z >= MIN; z--) {
      const p = points.map((m) => project(m.lat, m.lon, z));
      const [x0, x1, y0, y1] = [Math.min(...p.map((a) => a.x)), Math.max(...p.map((a) => a.x)), Math.min(...p.map((a) => a.y)), Math.max(...p.map((a) => a.y))];
      if ((x1 - x0 <= size.w - 80 && y1 - y0 <= size.h - 100) || z === MIN) return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, z };
    }
    return null;
  })();
  const v = view ?? fit;

  const zoom = (d: number, at?: { x: number; y: number }) => {
    if (!v) return;
    const z = Math.min(MAX, Math.max(MIN, v.z + d));
    if (z === v.z) return;
    const k = 2 ** (z - v.z);
    // Le point sous le curseur reste en place.
    const [dx, dy] = at ? [at.x - size.w / 2, at.y - size.h / 2] : [0, 0];
    setView({ x: (v.x + dx) * k - dx, y: (v.y + dy) * k - dy, z });
  };
  const wheel = useRef(zoom);
  useEffect(() => {
    wheel.current = zoom;
  });
  useEffect(() => {
    // Ctrl + molette (ou pincement au pavé tactile), pour laisser défiler la page.
    const el = box.current!;
    let last = 0;
    const on = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      if (e.timeStamp - last < 120) return;
      last = e.timeStamp;
      const r = el.getBoundingClientRect();
      wheel.current(e.deltaY < 0 ? 1 : -1, { x: e.clientX - r.left, y: e.clientY - r.top });
    };
    el.addEventListener("wheel", on, { passive: false });
    return () => el.removeEventListener("wheel", on);
  }, []);

  const tiles: { k: string; z: number; x: number; y: number; left: number; top: number }[] = [];
  if (v) {
    const n = 2 ** v.z;
    const [left, top] = [v.x - size.w / 2, v.y - size.h / 2];
    for (let ty = Math.floor(top / T); ty <= Math.floor((top + size.h) / T); ty++)
      for (let tx = Math.floor(left / T); tx <= Math.floor((left + size.w) / T); tx++)
        if (ty >= 0 && ty < n && tx >= 0 && tx < n) tiles.push({ k: `${v.z}/${tx}/${ty}`, z: v.z, x: tx, y: ty, left: Math.round(tx * T - left), top: Math.round(ty * T - top) });
  }
  const current = points.find((p) => p.id === open);

  return (
    <div
      ref={box}
      role="group"
      aria-label="Carte des chantiers"
      className={clsx("relative select-none overflow-hidden rounded-xl border border-line bg-soft", touch ? "touch-none" : "touch-pan-y", className ?? "h-72")}
      onPointerDown={(e) => {
        if (!v || (e.target as HTMLElement).closest("a,button")) return;
        if (e.pointerType !== "mouse" && !touch) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { px: e.clientX, py: e.clientY, x: v.x, y: v.y, moved: false };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (d && v) setView({ x: d.x - (e.clientX - d.px), y: d.y - (e.clientY - d.py), z: v.z });
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
      onClick={(e) => {
        if (!(e.target as HTMLElement).closest("a,button")) setTouch(true);
      }}
    >
      <div aria-hidden className="absolute inset-0 dark-map">
        {tiles.map((t) => (
          // eslint-disable-next-line @next/next/no-img-element -- tuiles de carte, déjà à la bonne taille
          <img key={t.k} src={`/api/tiles/${t.k}`} alt="" width={T} height={T} draggable={false} className="absolute max-w-none" style={{ left: t.left, top: t.top }} />
        ))}
      </div>
      {v &&
        points.map((p) => {
          const at = project(p.lat, p.lon, v.z);
          const [left, top] = [at.x - v.x + size.w / 2, at.y - v.y + size.h / 2];
          if (left < -20 || top < -20 || left > size.w + 20 || top > size.h + 20) return null;
          return (
            <button key={p.id} type="button" aria-label={p.name} onClick={() => setOpen(open === p.id ? null : p.id)} className="absolute flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center" style={{ left, top, zIndex: open === p.id ? 2 : 1 }}>
              <span className={clsx("h-4.5 w-4.5 rounded-full border-[3px] border-white shadow-md", TONE[p.tone ?? "blue"], open === p.id && "ring-2 ring-brand")} />
            </button>
          );
        })}
      <div className="absolute right-2 top-2 z-3 flex flex-col overflow-hidden rounded-lg border border-line bg-paper">
        <button type="button" aria-label="Zoomer" onClick={() => zoom(1)} className="press p-2.5 hover:bg-soft"><Plus size={16} aria-hidden /></button>
        <button type="button" aria-label="Dézoomer" onClick={() => zoom(-1)} className="press border-t border-line p-2.5 hover:bg-soft"><Minus size={16} aria-hidden /></button>
      </div>
      {current && (
        <div className="absolute bottom-6 left-2 z-3 max-w-[calc(100%-1rem)] rounded-lg border border-line bg-paper px-3 py-2 text-sm">
          {current.href ? <Link href={current.href} className="font-semibold hover:underline">{current.name}</Link> : <span className="font-semibold">{current.name}</span>}
          {current.detail && <p className="text-[13px] text-ink-2">{current.detail}</p>}
          <a href={`https://www.google.com/maps/dir/?api=1&destination=${current.lat},${current.lon}`} target="_blank" rel="noopener noreferrer" className="text-[13px] text-accent">Itinéraire</a>
        </div>
      )}
      <span className="absolute bottom-0 right-0 z-3 rounded-tl bg-paper/85 px-1.5 text-[11px] text-muted">Plan IGN</span>
    </div>
  );
}
