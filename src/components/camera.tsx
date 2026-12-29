"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import clsx from "clsx";
import { Camera as CameraIcon, Check, ChevronDown, Images, MapPin, Square, SwitchCamera, X, Zap, ZapOff } from "lucide-react";
import { CameraMissing, CameraRefused, cameraEngine, videoRate, type Engine, type Flash, type Lens, type Mode } from "@/lib/camera";
import { isNative } from "@/lib/native";
import { currentOwner } from "@/lib/offline/owner";
import { kvGet, kvSet } from "@/lib/offline/store";
import { flush } from "@/lib/offline/sync";
import { lighten, queueShot, type Prepared } from "@/lib/photo";
import { useOverlay } from "./overlay";

export interface CameraPlace { siteId: string; zoneId?: string | null; ghostId?: string | null }
interface SitePhotos { zones: { id: string; name: string }[]; photos: { id: string; at: string; zoneId: string | null }[]; maxFileBytes: number }
interface Props {
  sites: { id: string; name: string }[];
  place: CameraPlace;
  /** Le chantier ne se change pas (appareil ouvert depuis sa page). */
  fixed?: boolean;
  onClose: (taken: number) => void;
  /** Reçoit la photo au lieu de l'envoyer au chantier (fiche « Montrer et dire »). */
  onShot?: (shot: Prepared) => void;
}

const clock = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(Math.floor(s) % 60).padStart(2, "0")}`;
const label = (z: number) => String(z).replace(".", ",");
const round = "press flex h-12 w-12 items-center justify-center rounded-full bg-white/12 text-white disabled:opacity-40";
const FLASH: Record<Flash, string> = { off: "Flash éteint", auto: "Flash automatique", on: "Flash allumé" };
const FULL = "btp-photo-48", UHD = "btp-video-4k";
const saved = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const save = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch {} };
/** 4K seulement si le stockage accepte des fichiers assez lourds pour une vidéo utile. */
const ROOM_FOR_4K = 300 * 1024 * 1024;

/** Appareil photo plein écran : photo, vidéo avec le son, et « Même cadrage » pour refaire la même vue plus tard. */
export function CameraScreen({ sites, place, fixed, onClose, onShot }: Props) {
  const view = useRef<HTMLVideoElement>(null), stage = useRef<HTMLDivElement>(null), engine = useRef<Engine | null>(null);
  const [mode, setMode] = useState<Mode>("photo");
  const [ghost, setGhost] = useState<string | null>(place.ghostId ?? null);
  const [picking, setPicking] = useState(!!place.ghostId);
  const [veil, setVeil] = useState(45);
  const [siteId, setSiteId] = useState(place.siteId);
  const [zoneId, setZoneId] = useState(place.zoneId ?? null);
  const [where, setWhere] = useState(false);
  const [info, setInfo] = useState<SitePhotos | null>(null);
  const [front, setFront] = useState(false);
  const [lens, setLens] = useState<Lens | null>(null);
  const [zoom, setZoom] = useState(1);
  const [flash, setFlash] = useState<Flash>("off");
  const [full, setFull] = useState(() => saved(FULL) !== "24");
  const [uhd, setUhd] = useState<boolean | null>(() => (saved(UHD) ? saved(UHD) === "1" : null));
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [ratio, setRatio] = useState<number | null>(null);
  const [state, setState] = useState<"starting" | "ready" | "refused" | "missing">("starting");
  const [blink, setBlink] = useState(false);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [last, setLast] = useState<{ url: string; count: number } | null>(null);
  const [turn, setTurn] = useState(0);
  const native = isNative();
  const taken = useRef(0), locked = useRef(false);
  const maxBytes = info?.maxFileBytes ?? 50 * 1024 * 1024;
  const video4k = uhd ?? maxBytes >= ROOM_FOR_4K;

  const site = sites.find((s) => s.id === siteId), zone = info?.zones.find((z) => z.id === zoneId);
  const placeName = [site?.name, zone?.name].filter(Boolean).join(" · ") || "Chantier";
  const close = useCallback(() => { if (!locked.current) onClose(taken.current); }, [onClose]);
  useOverlay(close);

  // Endroits et photos du chantier : gardés sur l'appareil, pour choisir l'endroit même sans réseau.
  useEffect(() => {
    let on = true;
    const key = `camera:${siteId}`;
    void (async () => {
      const known = await kvGet<SitePhotos>(key).catch(() => undefined);
      if (on && known) setInfo(known);
      const res = await fetch(`/api/sites/${siteId}/photos`, { cache: "no-store" }).catch(() => null);
      if (!res?.ok) return;
      const fresh = (await res.json()) as SitePhotos;
      if (on) setInfo(fresh);
      await kvSet(key, fresh).catch(() => {});
    })();
    return () => { on = false; };
  }, [siteId]);

  // L'application montre la caméra derrière la page : tout le reste devient invisible.
  useEffect(() => {
    if (!native) return;
    document.documentElement.classList.add("camera-on");
    return () => document.documentElement.classList.remove("camera-on");
  }, [native]);

  // Cadre de l'image : le plus grand possible dans la place libre, aux proportions de la prise de vue.
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const fit = () => {
      const { width: W, height: H } = el.getBoundingClientRect();
      const up = H >= W * 0.9, r = ratio ?? (mode === "photo" ? 4 / 3 : 16 / 9), k = ratio ? 1 / ratio : up ? r : 1 / r; // hauteur pour une largeur de 1
      const width = Math.min(W, H / k);
      setBox({ width: Math.round(width), height: Math.round(width * k) });
    };
    fit();
    const o = new ResizeObserver(fit);
    o.observe(el);
    return () => o.disconnect();
  }, [mode, ratio]);
  const rect = useCallback(() => {
    const r = stage.current!.getBoundingClientRect();
    return { x: r.x + (r.width - box.width) / 2, y: r.y + (r.height - box.height) / 2, width: box.width, height: box.height };
  }, [box]);
  useEffect(() => { if (state === "ready" && box.width) engine.current?.place(rect()); }, [rect, box, state]);

  const sized = box.width > 0;
  useEffect(() => {
    if (!sized || !view.current) return;
    let on = true;
    const e = (engine.current ??= cameraEngine(view.current));
    void (async () => {
      setState("starting");
      try {
        const l = await e.start({ mode, front, rect: rect(), maxMegapixels: full ? 48 : 24, video4k });
        if (!on) return;
        setLens(l);
        setZoom(1);
        setFlash("off");
        setState("ready");
      } catch (x) {
        if (!on) return;
        setLens(null);
        setState(x instanceof CameraRefused ? "refused" : "missing");
        if (!(x instanceof CameraRefused) && !(x instanceof CameraMissing)) console.error("[caméra]", x);
      }
    })();
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- un simple changement de cadre ne relance pas la caméra (voir place)
  }, [mode, front, full, video4k, sized, turn]);
  useEffect(() => () => { void engine.current?.stop(); engine.current = null; }, []);

  const preview = useRef<string | null>(null);
  useEffect(() => () => { if (preview.current) URL.revokeObjectURL(preview.current); }, []);

  const keep = useCallback(async (shot: Prepared) => {
    const url = URL.createObjectURL(shot.file);
    if (preview.current) URL.revokeObjectURL(preview.current);
    preview.current = url;
    taken.current++;
    setLast({ url, count: taken.current });
    if (onShot) return onShot(shot);
    const owner = currentOwner();
    if (!owner) throw new Error("Reconnectez-vous pour envoyer vos photos.");
    await queueShot({ owner, siteId, zoneId, shot, label: `${shot.original?.video ? "Vidéo" : "Photo"} : ${placeName}`, at: shot.original?.takenAt ? new Date(shot.original.takenAt) : undefined });
    if (navigator.onLine) void flush(owner).catch(() => {});
  }, [onShot, siteId, zoneId, placeName]);

  async function shoot() {
    if (busy || state !== "ready") return;
    setBusy(true);
    setNote(null);
    setBlink(true);
    setTimeout(() => setBlink(false), 90);
    try {
      await keep(await engine.current!.photo());
    } catch (e) {
      setNote(e instanceof Error && e.name === "Error" ? e.message : "La photo n'a pas pu être gardée. Recommencez.");
    } finally {
      setBusy(false);
    }
  }

  const finish = useCallback(async () => {
    if (!locked.current) return;
    setRecording(false);
    setBusy(true);
    try {
      const shot = await engine.current!.finish();
      if (shot) await keep(shot);
      else setNote("La vidéo n'a pas pu être gardée. Recommencez.");
    } catch (e) {
      console.error("[vidéo]", e);
      setNote("La vidéo n'a pas pu être gardée. Recommencez.");
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }, [keep]);
  async function record() {
    if (busy || state !== "ready") return;
    setNote(null);
    setSeconds(0);
    const e = engine.current!;
    e.onCut = () => { setNote("Vidéo arrêtée et gardée."); void finish(); };
    try {
      locked.current = true;
      await e.record(maxBytes);
      setRecording(true);
    } catch (x) {
      locked.current = false;
      setNote(x instanceof Error && x.message ? x.message : "La vidéo n'a pas démarré.");
    }
  }

  // Durée, écran allumé, et arrêt propre si l'application passe derrière une autre.
  useEffect(() => {
    if (!recording) return;
    const from = Date.now(), t = setInterval(() => setSeconds((Date.now() - from) / 1000), 250);
    let lock: { release: () => Promise<void> } | null = null;
    void navigator.wakeLock?.request("screen").then((l) => (lock = l), () => {});
    return () => { clearInterval(t); void lock?.release().catch(() => {}); };
  }, [recording]);
  useEffect(() => {
    const seen = () => {
      if (document.hidden) void finish();
      else if (engine.current && !engine.current.alive()) setTurn((n) => n + 1);
    };
    document.addEventListener("visibilitychange", seen);
    return () => document.removeEventListener("visibilitychange", seen);
  }, [finish]);

  // Écarter ou rapprocher deux doigts : zoom. Un appui : mise au point.
  const fingers = useRef(new Map<number, { x: number; y: number }>()), pinch = useRef<{ gap: number; zoom: number } | null>(null);
  const setLevel = (z: number) => { setZoom(z); void engine.current?.zoom(z).catch(() => {}); };
  const gap = () => { const [a, b] = [...fingers.current.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  const down = (e: React.PointerEvent) => {
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.current.size === 2) pinch.current = { gap: gap(), zoom };
  };
  const move = (e: React.PointerEvent) => {
    if (!fingers.current.has(e.pointerId)) return;
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && fingers.current.size === 2 && lens) setLevel(Math.round(Math.min(lens.max, Math.max(lens.min, (pinch.current.zoom * gap()) / pinch.current.gap)) * 10) / 10);
  };
  const up = (e: React.PointerEvent) => {
    const tap = fingers.current.size === 1 && !pinch.current;
    fingers.current.delete(e.pointerId);
    if (!fingers.current.size) pinch.current = null;
    if (tap && e.type === "pointerup" && state === "ready") {
      const r = e.currentTarget.getBoundingClientRect();
      engine.current?.focus((e.clientX - r.x) / r.width, (e.clientY - r.y) / r.height);
    }
  };

  async function fromLibrary(files: File[]) {
    setBusy(true);
    setNote(null);
    try {
      for (const f of files.slice(0, 30)) await keep(await lighten(f));
    } catch (e) {
      setNote(e instanceof Error && e.name === "Error" ? e.message : "Ce fichier n'a pas pu être gardé.");
    } finally {
      setBusy(false);
    }
  }

  // Photos à refaire : celles de l'endroit d'abord.
  const models = useMemo(() => {
    const all = info?.photos ?? [];
    return [...all.filter((p) => zoneId && p.zoneId === zoneId), ...all.filter((p) => !zoneId || p.zoneId !== zoneId)].slice(0, 30);
  }, [info, zoneId]);
  const tab = picking ? "ghost" : mode;
  const go = (t: "video" | "photo" | "ghost") => {
    setPicking(t === "ghost");
    setGhost(t === "ghost" ? (ghost ?? models[0]?.id ?? null) : null);
    setRatio(null);
    setMode(t === "video" ? "video" : "photo");
  };
  const nextFlash = () => {
    if (!lens?.flash.length) return;
    const f = lens.flash[(lens.flash.indexOf(flash) + 1) % lens.flash.length];
    setFlash(f);
    void engine.current?.flash(f, mode);
  };
  const left = maxBytes / videoRate(video4k) - seconds;

  return createPortal(
    <div data-camera role="dialog" aria-modal="true" aria-label="Appareil photo" className={clsx("fixed inset-0 z-[60] flex select-none flex-col text-white landscape:flex-row", native ? "bg-transparent" : "bg-black")}>
      <div className="relative z-10 flex items-center justify-between gap-2 bg-black px-3 pb-2 pt-[calc(0.5rem+var(--safe-top))] landscape:flex-col landscape:py-3">
        <button type="button" onClick={close} disabled={recording || busy} aria-label="Fermer l'appareil photo" className={round}><X size={22} /></button>
        {recording ? (
          <span role="timer" className="rounded-full bg-danger-fill px-4 py-2 text-[17px] font-semibold tabular-nums">{clock(seconds)}</span>
        ) : (
          <button type="button" onClick={() => setWhere(true)} aria-label={`Photos rangées dans ${placeName}. Changer`} className="press flex min-h-10 min-w-0 items-center gap-1.5 rounded-full bg-white/12 px-4 text-[15px] font-semibold landscape:max-w-44">
            <MapPin size={16} aria-hidden className="shrink-0" /><span className="truncate">{placeName}</span><ChevronDown size={16} aria-hidden className="shrink-0 opacity-70" />
          </button>
        )}
        <button type="button" onClick={nextFlash} disabled={!lens?.flash.length || (recording && native)} aria-label={FLASH[flash]} className={clsx(round, "relative", flash === "on" && "!bg-white !text-black")}>
          {flash === "off" ? <ZapOff size={20} /> : <Zap size={20} fill={flash === "on" ? "currentColor" : "none"} />}
          {flash === "auto" && <span aria-hidden className="absolute bottom-1.5 right-2 text-[10px] font-bold">A</span>}
        </button>
      </div>

      <div ref={stage} className={clsx("relative flex min-h-0 min-w-0 flex-1 items-center justify-center", state !== "ready" && "bg-black")}>
        {/* Dans l'application, les bandes noires autour de l'image sont dessinées ici : le centre laisse voir la caméra. */}
        {native && state === "ready" && <span aria-hidden className="pointer-events-none absolute shadow-[0_0_0_100vmax_#000]" style={box} />}
        <div onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} className="relative touch-none overflow-hidden rounded-xl" style={box}>
          <video ref={view} muted playsInline aria-label="Image de la caméra" onLoadedMetadata={(e) => setRatio(e.currentTarget.videoWidth / e.currentTarget.videoHeight || null)} onResize={(e) => setRatio(e.currentTarget.videoWidth / e.currentTarget.videoHeight || null)} className={clsx("h-full w-full object-cover", native && "hidden", front && "-scale-x-100")} />
          {tab === "ghost" && ghost && state === "ready" && (
            /* eslint-disable-next-line @next/next/no-img-element -- photo privée posée en transparence */
            <img src={`/api/documents/${ghost}?size=view`} alt="" draggable={false} className="pointer-events-none absolute inset-0 h-full w-full object-cover" style={{ opacity: veil / 100 }} />
          )}
          {blink && <span aria-hidden className="absolute inset-0 bg-black" />}
          {recording && <p className="absolute inset-x-0 top-3 text-center"><span className="rounded-full bg-black/55 px-3 py-1.5 text-[13px] font-medium">Son enregistré · {video4k ? "4K" : "HD"}{left < 120 && left >= 1 ? ` · encore ${Math.round(left)} s` : ""}</span></p>}
          {state === "ready" && lens && lens.zooms.length > 1 && (
            <div role="group" aria-label="Zoom" className="absolute inset-x-0 bottom-4 flex justify-center gap-2">
              {lens.zooms.map((z, i) => {
                const on = zoom >= z && (i === lens.zooms.length - 1 || zoom < lens.zooms[i + 1]);
                return <button key={z} type="button" aria-pressed={on} onPointerDown={(e) => e.stopPropagation()} onClick={() => setLevel(z)} className={clsx("press flex items-center justify-center rounded-full bg-black/55 font-semibold tabular-nums", on ? "h-11 min-w-11 px-2 text-[15px]" : "h-9 w-9 self-center text-[13px]")}>{on ? `${label(zoom)}×` : label(z)}</button>;
              })}
            </div>
          )}
        </div>
        {state !== "ready" && state !== "starting" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black px-8 text-center">
            <CameraIcon size={40} aria-hidden className="opacity-60" />
            <p role="alert" className="max-w-sm text-[17px] font-semibold">{state === "refused" ? "BTP IA n'a pas accès à la caméra" : "Pas de caméra disponible"}</p>
            <p className="max-w-sm text-[15px] text-white/75">{state === "refused" ? "Autorisez-la dans les réglages de votre téléphone ou de votre navigateur, à la ligne Appareil photo. En attendant, choisissez une photo déjà prise." : "Choisissez une photo ou une vidéo déjà prise : elle sera envoyée dans sa qualité d'origine."}</p>
            <Library disabled={busy} onFiles={fromLibrary} className="press flex min-h-12 cursor-pointer items-center gap-2 rounded-full bg-white px-6 text-[15px] font-semibold text-black"><Images size={18} aria-hidden />Choisir dans mes photos</Library>
            {state === "refused" && <button type="button" onClick={() => setTurn((n) => n + 1)} className="press min-h-11 px-4 text-[15px] font-semibold">Réessayer</button>}
          </div>
        )}
      </div>

      {/* Au-dessus du cadre noir, dessiné par une ombre qui déborde. */}
      <div className="relative z-10 bg-black px-5 pb-[calc(1rem+var(--safe-bottom))] pt-3 landscape:flex landscape:w-64 landscape:flex-col landscape:justify-center landscape:py-3">
        {note && <p role="alert" className="mb-2 text-center text-sm font-medium">{note}</p>}
        {tab === "ghost" && (models.length ? (
          <div className="mb-3 space-y-2.5">
            <label className="flex items-center gap-3 text-[13px] font-medium"><span className="shrink-0">Photo d&apos;avant</span><input type="range" min={0} max={90} value={veil} onChange={(e) => setVeil(Number(e.target.value))} aria-label="Transparence de la photo d'avant" className="h-8 w-full accent-white" /></label>
            <ul aria-label="Photo à refaire" className="flex gap-2 overflow-x-auto pb-1">{models.map((p) => (
              <li key={p.id} className="shrink-0"><button type="button" aria-pressed={ghost === p.id} aria-label={`Photo du ${new Date(p.at).toLocaleDateString("fr-FR")}`} onClick={() => setGhost(p.id)} className={clsx("press block overflow-hidden rounded-lg border-2", ghost === p.id ? "border-white" : "border-transparent")}>
                {/* eslint-disable-next-line @next/next/no-img-element -- miniature privée */}
                <img src={`/api/documents/${p.id}?size=thumb`} alt="" className="h-12 w-12 object-cover" />
              </button></li>
            ))}</ul>
          </div>
        ) : <p className="mb-3 text-center text-sm text-white/75">Prenez une première photo : vous pourrez ensuite refaire exactement la même vue.</p>)}
        {!recording && (
          <div role="tablist" aria-label="Mode" className="mb-3 flex items-center justify-center gap-1">
            {([["video", "Vidéo"], ["photo", "Photo"], ["ghost", "Même cadrage"]] as const).map(([k, l]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} disabled={busy} onClick={() => go(k)} className={clsx("press min-h-10 rounded-full px-4 text-[15px] font-semibold", tab === k ? "bg-white/18 text-white" : "text-white/65")}>{l}</button>
            ))}
          </div>
        )}
        <div className="flex items-center justify-between">
          {last ? (
            <button type="button" onClick={close} disabled={recording || busy} aria-label={`${last.count} prise${last.count > 1 ? "s" : ""}. Terminer`} className="press relative h-14 w-14">
              {/* eslint-disable-next-line @next/next/no-img-element -- aperçu local */}
              <img src={last.url} alt="" className="h-14 w-14 rounded-xl border-2 border-white/70 object-cover" />
              <span className="absolute -right-2 -top-2 flex h-6 min-w-6 items-center justify-center rounded-full bg-brand px-1.5 text-xs font-bold tabular-nums">{last.count}</span>
            </button>
          ) : <Library disabled={recording || busy} onFiles={fromLibrary} className="press flex h-14 w-14 cursor-pointer items-center justify-center rounded-xl bg-white/12"><Images size={22} aria-hidden /><span className="sr-only">Choisir dans mes photos</span></Library>}
          {mode === "video" ? (
            <button type="button" onClick={() => void (recording ? finish() : record())} disabled={busy || state !== "ready"} aria-label={recording ? "Arrêter la vidéo" : "Filmer"} className="press flex h-[78px] w-[78px] items-center justify-center rounded-full border-4 border-white disabled:opacity-40">
              {recording ? <Square size={30} fill="currentColor" className="text-danger-fill" /> : <span className="h-[62px] w-[62px] rounded-full bg-danger-fill" />}
            </button>
          ) : (
            <button type="button" onClick={() => void shoot()} disabled={busy || state !== "ready"} aria-label="Prendre la photo" className="press flex h-[78px] w-[78px] items-center justify-center rounded-full border-4 border-white disabled:opacity-60">
              <span className="brand-fill h-[62px] w-[62px] rounded-full" />
            </button>
          )}
          <button type="button" onClick={() => { setRatio(null); setFront((f) => !f); }} disabled={recording || busy || state !== "ready"} aria-label="Changer de caméra" className="press flex h-14 w-14 items-center justify-center rounded-full bg-white/12 disabled:opacity-40"><SwitchCamera size={24} /></button>
        </div>
        {!recording && state === "ready" && (mode === "video" || native) && (
          <p className="mt-3 flex items-center justify-center gap-3 text-[13px] text-white/75">
            {mode === "video"
              ? <><button type="button" onClick={() => { setUhd(!video4k); save(UHD, video4k ? "0" : "1"); }} className="press rounded-full border border-white/30 px-3 py-1.5 font-semibold text-white">{video4k ? "4K" : "HD"}</button><span>{maxBytes / videoRate(video4k) < 600 ? `${clock(maxBytes / videoRate(video4k))} au plus par vidéo` : "Avec le son"}</span></>
              : <button type="button" onClick={() => { save(FULL, full ? "24" : "48"); setFull(!full); }} className="press rounded-full border border-white/30 px-3 py-1.5 font-semibold text-white">{full ? "Qualité maximale" : "Qualité 24 Mpx"}</button>}
          </p>
        )}
      </div>

      {where && (
        <div className="absolute inset-0 flex items-end justify-center bg-black/60 sm:items-center" onClick={() => setWhere(false)}>
          <div role="dialog" aria-label="Où ranger les photos" onClick={(e) => e.stopPropagation()} className="w-full max-w-md space-y-3 rounded-t-3xl bg-paper p-5 pb-[calc(1.25rem+var(--safe-bottom))] text-ink sm:rounded-3xl">
            <h2 className="text-lg font-semibold">Où ranger les photos ?</h2>
            {!fixed && sites.length > 1 && <label className="block text-sm"><span className="mb-1 block text-xs font-medium text-ink-2">Chantier</span><select value={siteId} onChange={(e) => { setSiteId(e.target.value); setZoneId(null); setInfo(null); setGhost(null); }} className="w-full rounded-lg border border-line-2 bg-paper px-3 py-3">{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
            <ul className="max-h-72 overflow-auto">
              {[{ id: null, name: "Tout le chantier" }, ...(info?.zones ?? [])].map((z) => (
                <li key={z.id ?? "tout"}><button type="button" aria-pressed={zoneId === z.id} onClick={() => { setZoneId(z.id); setWhere(false); }} className="press flex min-h-12 w-full items-center gap-3 rounded-lg px-3 text-left text-[15px] font-medium aria-pressed:bg-accent-soft"><MapPin size={17} aria-hidden className="shrink-0 text-accent" /><span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{z.name}</span>{zoneId === z.id && <Check size={18} aria-hidden />}</button></li>
              ))}
            </ul>
            {!info?.zones.length && <p className="text-sm text-ink-2">Les endroits (cuisine, façade nord…) se créent dans la page Photos du chantier.</p>}
            <button type="button" onClick={() => setWhere(false)} className="press min-h-12 w-full rounded-xl bg-brand text-[15px] font-semibold text-brand-ink">Fermer</button>
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}

function Library({ onFiles, disabled, className, children }: { onFiles: (f: File[]) => Promise<void>; disabled: boolean; className: string; children: React.ReactNode }) {
  return (
    <label className={className}>
      {children}
      <input type="file" accept="image/*,video/*" multiple disabled={disabled} className="sr-only" onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; if (f.length) void onFiles(f); }} />
    </label>
  );
}

/** Bouton qui ouvre l'appareil photo. */
export function CameraButton({ children, className, onDone, ...camera }: Omit<Props, "onClose"> & { children: React.ReactNode; className?: string; onDone?: (taken: number) => void }) {
  const [open, setOpen] = useState(false);
  const done = useCallback((n: number) => { setOpen(false); onDone?.(n); }, [onDone]);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className}>{children}</button>
      {open && <CameraScreen {...camera} onClose={done} />}
    </>
  );
}
