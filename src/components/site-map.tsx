"use client";
import "maplibre-gl/dist/maplibre-gl.css";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Map as Carte, Marker } from "maplibre-gl";
import clsx from "clsx";
import { Box, HardHat, LocateFixed, MapPinned, Maximize, Minimize, Minus, Navigation, Plus, Radio, X } from "lucide-react";
import Link from "@/components/link";
import { groupSpots, mapStyle, toPixels, type Group, type MapLook } from "@/lib/map-style";
import type { Tone } from "@/lib/format";

export type MapPoint = { id: string; name: string; lat: number; lon: number; href?: string; detail?: string; /** État en un mot, sous le nom. */ status?: string; /** Avancement en %. */ progress?: number; tone?: Tone; kind?: "site" | "device" };

/** Couleurs franches : elles doivent se lire sur le plan sombre, le plan clair et la photo aérienne. */
export const PIN: Record<Tone, string> = { red: "#e5484d", amber: "#e58a1f", green: "#1a9c67", blue: "#5468f0", gray: "#6b7694" };
const FRENCH = { "CooperativeGesturesHandler.WindowsHelpText": "Ctrl + molette pour zoomer", "CooperativeGesturesHandler.MacHelpText": "⌘ + molette pour zoomer", "CooperativeGesturesHandler.MobileHelpText": "Deux doigts pour déplacer la carte", "Map.Title": "Carte" };
const tool = "press flex h-10 w-10 items-center justify-center text-ink hover:bg-soft";
const theme = (): MapLook => (document.documentElement.dataset.theme === "light" ? "light" : "dark");
/** Moins de 80 mètres d'écart : zoomer n'aiderait pas à les séparer. */
const together = (l: MapPoint[]) => l.every((p) => { const a = toPixels(p.lat, p.lon, 18), b = toPixels(l[0].lat, l[0].lon, 18); return Math.hypot(a.x - b.x, a.y - b.y) < 200; });

/**
 * Carte vectorielle dessinée avec les données de l'IGN : plan sombre ou clair, photo aérienne, bâtiments en volume.
 * `big` : carte principale d'une page, la molette et un seul doigt suffisent. Sinon elle laisse défiler la page.
 */
export function SiteMap({ points, className, big, label = "Carte des chantiers", selected, onSelect, placing, onPlace, side }: { points: MapPoint[]; className?: string; big?: boolean; label?: string; /** Repère choisi, quand une liste à côté pilote la carte. */ selected?: string | null; onSelect?: (id: string | null) => void; /** La personne doit toucher un endroit. */ placing?: boolean; onPlace?: (at: { lat: number; lon: number }) => void; /** Place prise à gauche par un panneau, en pixels. */ side?: number }) {
  const frame = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<Carte | null>(null);
  const [failed, setFailed] = useState(false);
  const [blank, setBlank] = useState(false);
  const [photo, setPhoto] = useState(false);
  const [tilted, setTilted] = useState(false);
  const [full, setFull] = useState(false);
  const [step, setStep] = useState(8);
  const [own, setOwn] = useState<string | null>(null);
  const [stack, setStack] = useState<MapPoint[] | null>(null);
  const [me, setMe] = useState<{ lat: number; lon: number } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const open = selected === undefined ? own : selected;
  const choose = useCallback((id: string | null) => { setStack(null); setOwn(id); onSelect?.(id); }, [onSelect]);
  /** Petite carte d'un seul lieu : la fiche est déjà à côté. */
  const alone = points.length === 1 && !big;

  const padding = useCallback((m: Carte) => {
    const { clientWidth: w, clientHeight: h } = m.getContainer(), left = side && w > 900 ? side : 0;
    return { top: Math.min(80, h / 4), bottom: Math.min(70, h / 5), left: left + Math.min(60, (w - left) / 6), right: Math.min(70, (w - left) / 6) };
  }, [side]);
  /** Tous les repères visibles. */
  const fit = useCallback((m: Carte, l: MapPoint[], calm = false) => {
    if (!l.length) return;
    const lons = l.map((p) => p.lon), lats = l.map((p) => p.lat);
    m.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding: padding(m), maxZoom: 15.8, pitch: m.getPitch(), bearing: m.getBearing(), duration: calm ? 0 : 700 });
  }, [padding]);

  const placed = useEffectEvent((m: Carte, lat: number, lon: number) => {
    if (!placing) return choose(null);
    // De trop loin, un chantier serait posé au hasard : le premier geste rapproche.
    if (m.getZoom() < 14) m.flyTo({ center: [lon, lat], zoom: Math.min(16.5, m.getZoom() + 4), duration: 700 });
    else onPlace?.({ lat, lon });
  });
  const begin = useEffectEvent((m: Carte) => fit(m, points, true));
  useEffect(() => {
    const el = host.current!;
    let made: Carte | null = null, stop = false;
    const start = async () => {
      const gl = await import("maplibre-gl");
      if (stop) return;
      gl.setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).href);
      const m = new gl.Map({ container: el, style: mapStyle(theme(), location.origin), center: [2.6, 46.6], zoom: 4.6, minZoom: 3, maxZoom: 19.5, maxPitch: 70, attributionControl: false, cooperativeGestures: !big, locale: FRENCH, canvasContextAttributes: { antialias: true }, fadeDuration: 150 });
      made = m;
      begin(m);
      if (alone) { m.jumpTo({ pitch: 52, bearing: -18, zoom: 16 }); setTilted(true); }
      setStep(Math.round(m.getZoom() * 2) / 2);
      m.on("zoom", () => setStep(Math.round(m.getZoom() * 2) / 2));
      m.on("click", (e) => placed(m, e.lngLat.lat, e.lngLat.lng));
      m.on("error", (e) => { if ("sourceId" in e) setBlank(true); });
      m.on("sourcedata", (e) => { if (e.tile) setBlank(false); });
      setMap(m);
    };
    // Rien n'est téléchargé tant que la carte n'est pas à l'écran.
    const seen = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      seen.disconnect();
      start().catch((e) => { console.error("[carte]", e); setFailed(true); });
    }, { rootMargin: "200px" });
    seen.observe(el);
    return () => { stop = true; seen.disconnect(); setMap(null); made?.remove(); };
  }, [big, alone]);

  // Mode sombre, mode clair ou photo aérienne : le fond change, les repères restent.
  useEffect(() => {
    if (!map) return;
    const paint = () => map.setStyle(mapStyle(photo ? "satellite" : theme(), location.origin));
    paint();
    const o = new MutationObserver(paint);
    o.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => o.disconnect();
  }, [map, photo]);

  const fly = useEffectEvent((id: string) => {
    const p = points.find((x) => x.id === id);
    if (p && map) map.flyTo({ center: [p.lon, p.lat], zoom: Math.max(map.getZoom(), 14), padding: padding(map), duration: 900 });
  });
  // Une liste filtrée recadre la carte sur ce qui reste.
  const ids = points.map((p) => p.id).join();
  const refit = useEffectEvent(() => { if (!map) return; if (selected && points.some((p) => p.id === selected)) fly(selected); else fit(map, points); });
  const first = useRef(ids);
  useEffect(() => { if (first.current !== ids) { first.current = ids; refit(); } }, [ids]);
  useEffect(() => { if (map && selected) fly(selected); }, [map, selected]);
  // Sur téléphone la liste est sous la carte : choisir un chantier ramène la carte à l'écran.
  useEffect(() => { if (selected || placing) frame.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [selected, placing]);
  useEffect(() => { if (map) map.getCanvas().style.cursor = placing ? "crosshair" : ""; }, [map, placing]);
  useEffect(() => {
    if (!full) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && setFull(false);
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [full]);

  const groups = useMemo(() => groupSpots(points, step), [points, step]);
  /** Le nom s'écrit sous un repère quand il a la place. */
  const roomy = useMemo(() => {
    const at = groups.map((g) => toPixels(g.lat, g.lon, step));
    return new Set(groups.filter((_, i) => at.every((o, j) => i === j || Math.abs(o.x - at[i].x) > 150 || Math.abs(o.y - at[i].y) > 62)).map((g) => g.key));
  }, [groups, step]);
  const touch = (g: Group<MapPoint>) => {
    if (g.points.length === 1) return choose(open === g.points[0].id ? null : g.points[0].id);
    if (together(g.points)) { choose(null); setStack(g.points); } else if (map) fit(map, g.points);
  };
  const locate = () => {
    setNote("Recherche de votre position…");
    navigator.geolocation.getCurrentPosition(({ coords: c }) => {
      setNote(null);
      setMe({ lat: c.latitude, lon: c.longitude });
      map?.flyTo({ center: [c.longitude, c.latitude], zoom: Math.max(map.getZoom(), 13), duration: 900 });
    }, () => setNote("Position indisponible : autorisez-la pour ce site, puis réessayez."), { enableHighAccuracy: true, timeout: 12_000 });
  };
  const tilt = () => { map?.easeTo({ pitch: tilted ? 0 : 58, bearing: tilted ? 0 : -18, duration: 600 }); setTilted(!tilted); };
  const current = points.find((p) => p.id === open);

  return (
    <div ref={frame} role="group" aria-label={label} className={clsx("select-none overflow-hidden bg-soft", full ? "fixed inset-0 z-50 !m-0" : clsx("relative rounded-2xl border border-line", className ?? "h-72"))}>
      <div ref={host} className="!absolute inset-0" />
      {!map && !failed && <p role="status" className="absolute inset-0 flex items-center justify-center text-sm text-muted">Ouverture de la carte…</p>}
      {failed && (
        <div className="absolute inset-0 overflow-y-auto p-5 text-sm">
          <p className="mb-3 text-ink-2">La carte ne s&apos;affiche pas sur cet appareil. Voici les adresses :</p>
          <ul className="space-y-2">{points.map((p) => <li key={p.id}>{p.href ? <Link href={p.href} className="font-semibold hover:underline">{p.name}</Link> : <b>{p.name}</b>} · <a href={route(p)} target="_blank" rel="noopener noreferrer" className="text-accent">Itinéraire</a></li>)}</ul>
        </div>
      )}
      {map && groups.map((g) => (
        <Pin key={g.key} map={map} at={g} front={g.points.some((p) => p.id === open)}>
          {g.points.length > 1 ? <Cluster group={g} onClick={() => touch(g)} /> : <Spot point={g.points[0]} on={open === g.points[0].id} named={roomy.has(g.key) || open === g.points[0].id} quiet={!!placing} onClick={() => touch(g)} />}
        </Pin>
      ))}
      {map && me && <Pin map={map} at={me}><span role="img" aria-label="Vous êtes ici" className="block h-4.5 w-4.5 rounded-full border-[3px] border-white bg-[#2f8bff] shadow-[0_0_0_7px_#2f8bff40]" /></Pin>}
      {map && (
        <>
          <div className={clsx("absolute top-3 z-3 flex gap-2", side ? "left-3 lg:left-[21.5rem]" : "left-3", full && "top-[max(0.75rem,var(--safe-top))]")}>
            <div role="group" aria-label="Fond de carte" className="flex overflow-hidden rounded-xl border border-line bg-paper/95 p-0.5 text-[13px] font-medium shadow-lg">
              {([[false, "Plan"], [true, "Satellite"]] as const).map(([on, name]) => <button key={name} type="button" aria-pressed={photo === on} onClick={() => setPhoto(on)} className={clsx("press rounded-[9px] px-3 py-1.5", photo === on ? "bg-brand text-white" : "text-ink-2 hover:text-ink")}>{name}</button>)}
            </div>
            <button type="button" aria-pressed={tilted} onClick={tilt} className={clsx("press flex items-center gap-1.5 rounded-xl border border-line px-3 text-[13px] font-medium shadow-lg", tilted ? "bg-brand text-white" : "bg-paper/95 text-ink-2 hover:text-ink")}><Box size={15} aria-hidden />3D</button>
          </div>
          <div className={clsx("absolute right-3 z-3 flex flex-col divide-y divide-line overflow-hidden rounded-xl border border-line bg-paper/95 shadow-lg", full ? "top-[max(0.75rem,var(--safe-top))]" : "top-3")}>
            <button type="button" aria-label="Zoomer" title="Zoomer" onClick={() => map.zoomIn()} className={tool}><Plus size={18} aria-hidden /></button>
            <button type="button" aria-label="Dézoomer" title="Dézoomer" onClick={() => map.zoomOut()} className={tool}><Minus size={18} aria-hidden /></button>
            {points.length > 1 && <button type="button" aria-label="Tout voir" title="Tout voir" onClick={() => { choose(null); fit(map, points); }} className={tool}><MapPinned size={17} aria-hidden /></button>}
            {big && <button type="button" aria-label="Ma position" title="Ma position" onClick={locate} className={tool}><LocateFixed size={17} aria-hidden /></button>}
            <button type="button" aria-label={full ? "Quitter le plein écran" : "Plein écran"} title={full ? "Quitter le plein écran" : "Plein écran"} onClick={() => setFull(!full)} className={tool}>{full ? <Minimize size={17} aria-hidden /> : <Maximize size={17} aria-hidden />}</button>
          </div>
        </>
      )}
      {(note || blank || placing) && <p role="status" className="pointer-events-none absolute inset-x-3 top-16 z-3 mx-auto w-fit max-w-md rounded-xl bg-paper/95 px-3.5 py-2 text-center text-sm shadow-lg">{placing ? step < 14 ? "Touchez la zone du chantier pour vous en approcher." : "Touchez l'endroit exact du chantier." : note ?? "Fond de carte indisponible pour l'instant. Les repères restent justes."}</p>}
      {(current && !alone || stack) && map && (
        <div className={clsx("absolute bottom-3 left-3 right-3 z-4 rounded-2xl border border-line-2 bg-paper p-4 shadow-2xl sm:right-auto sm:w-80", side && "lg:left-[21.5rem]")}>
          <button type="button" aria-label="Fermer" onClick={() => choose(null)} className="press absolute right-2 top-2 rounded-lg p-2 text-muted hover:bg-soft"><X size={16} aria-hidden /></button>
          {current ? <Detail point={current} /> : (
            <>
              <p className="pr-8 font-semibold">{stack!.length} au même endroit</p>
              <ul className="mt-2 max-h-44 divide-y divide-line overflow-y-auto">{stack!.map((p) => <li key={p.id}><button type="button" onClick={() => choose(p.id)} className="flex w-full items-center gap-2.5 py-2 text-left text-sm font-medium hover:underline"><span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: PIN[p.tone ?? "blue"] }} />{p.name}</button></li>)}</ul>
            </>
          )}
        </div>
      )}
      {alone && map && <a href={route(points[0])} target="_blank" rel="noopener noreferrer" className="press absolute bottom-3 left-3 z-3 flex items-center gap-1.5 rounded-xl bg-brand px-3 py-2 text-[13px] font-medium text-white shadow-lg"><Navigation size={14} aria-hidden />Itinéraire</a>}
      <span className="pointer-events-none absolute bottom-0 right-0 z-3 rounded-tl-lg bg-paper/80 px-1.5 text-[11px] text-muted">© IGN</span>
    </div>
  );
}

const route = (p: { lat: number; lon: number }) => `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}`;

function Detail({ point: p }: { point: MapPoint }) {
  return (
    <>
      <p className="pr-8 text-base font-semibold leading-snug">{p.name}</p>
      {p.status && <p className="mt-1 flex items-center gap-2 text-[13px] font-medium"><span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: PIN[p.tone ?? "blue"] }} />{p.status}</p>}
      {p.detail && <p className="mt-1 text-[13px] text-ink-2">{p.detail}</p>}
      {p.progress != null && <div className="mt-2.5 flex items-center gap-2.5 text-xs font-semibold tabular-nums"><span className="h-1.5 flex-1 overflow-hidden rounded-full bg-track"><span className="block h-full rounded-full" style={{ width: `${p.progress}%`, background: PIN[p.tone ?? "blue"] }} /></span>{p.progress} %</div>}
      <div className="mt-3.5 flex gap-2 text-sm font-medium">
        {p.href && <Link href={p.href} className="press flex-1 rounded-lg bg-brand px-3 py-2 text-center text-white">{p.kind === "device" ? "Voir l'appareil" : "Ouvrir le chantier"}</Link>}
        <a href={route(p)} target="_blank" rel="noopener noreferrer" className="press flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-line-2 px-3 py-2"><Navigation size={14} aria-hidden />Itinéraire</a>
      </div>
    </>
  );
}

/** Accroche un élément à un endroit de la carte. */
function Pin({ map, at: { lat, lon }, front, children }: { map: Carte; at: { lat: number; lon: number }; front?: boolean; children: React.ReactNode }) {
  const [el] = useState(() => document.createElement("div"));
  const marker = useRef<Marker | null>(null);
  const stackUp = useEffectEvent(() => marker.current?.getElement().style.setProperty("z-index", front ? "2" : "1"));
  useEffect(() => {
    let stop = false;
    void import("maplibre-gl").then((gl) => {
      if (stop) return;
      marker.current = new gl.Marker({ element: el, anchor: "center" }).setLngLat([lon, lat]).addTo(map);
      stackUp();
    });
    return () => { stop = true; marker.current?.remove(); marker.current = null; };
  }, [map, el, lat, lon]);
  useEffect(() => stackUp(), [front]);
  return createPortal(children, el);
}

function Spot({ point: p, on, named, quiet, onClick }: { point: MapPoint; on: boolean; named: boolean; quiet: boolean; onClick: () => void }) {
  const color = PIN[p.tone ?? "blue"], Icon = p.kind === "device" ? Radio : HardHat;
  return (
    <div className={clsx("relative", quiet && "pointer-events-none opacity-50")}>
      <button type="button" aria-label={p.name} aria-pressed={on} onClick={(e) => { e.stopPropagation(); onClick(); }} className={clsx("relative flex h-10 w-10 items-center justify-center rounded-full border-[3px] border-white text-white shadow-[0_4px_14px_#0009] transition-transform duration-150", on ? "scale-125" : "hover:scale-110")} style={{ background: color }}>
        <Icon size={18} strokeWidth={2.2} aria-hidden />
      </button>
      {named && <span aria-hidden className={clsx("pointer-events-none absolute left-1/2 max-w-36 -translate-x-1/2 truncate rounded-md bg-paper/95 px-1.5 py-0.5 text-xs font-semibold text-ink shadow-md", on ? "top-[3.1rem]" : "top-11")}>{p.name}</span>}
    </div>
  );
}

/** Plusieurs repères proches : leur nombre, et la part de chaque état autour. */
function Cluster({ group, onClick }: { group: Group<MapPoint>; onClick: () => void }) {
  const n = group.points.length, tones = (["red", "amber", "green", "blue", "gray"] as const).map((t) => [t, group.points.filter((p) => (p.tone ?? "blue") === t).length] as const).filter(([, k]) => k);
  const stops = tones.map(([t, k], i) => { const from = tones.slice(0, i).reduce((s, [, x]) => s + x, 0); return `${PIN[t]} ${(from / n) * 100}% ${((from + k) / n) * 100}%`; });
  return (
    <button type="button" aria-label={`${n} repères ici : ${group.points.slice(0, 4).map((p) => p.name).join(", ")}`} onClick={(e) => { e.stopPropagation(); onClick(); }} className="flex h-12 w-12 items-center justify-center rounded-full shadow-[0_4px_16px_#0009] transition-transform duration-150 hover:scale-110" style={{ background: `conic-gradient(${stops.join(",")})` }}>
      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-paper text-[15px] font-bold tabular-nums text-ink">{n}</span>
    </button>
  );
}
