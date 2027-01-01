"use client";
import { orLater } from "@/lib/offline/sync";
import { useCallback, useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import Link from "@/components/link";
import clsx from "clsx";
import type { Sight } from "./house-3d";
import { LevelsPanel } from "./levels-panel";
import { ThreeView, type View3D } from "./three-view";
import { HouseTools } from "./house-tools";
import { ModelCredit } from "./model-credit";
import { PlanItem, Swings } from "./plan-items";
import { saveDrawingAction } from "@/app/_actions/trades";
import { LIMITS, NETWORKS, SIDES, bounds, cm, openingRect, placeRoom, roomQuantities, routeNetwork, snapRoom, wallBoxes, type DrawingData, type Network, type NetworkKind, type Opening, type Room, type Side } from "@/lib/drawing";
import { FLOORS, FLOOR_TINT, GROUPS, ITEMS, STYLES, WALLS, addItem, byLayer, def, finishes, isStairs, keepIn, labelSpot, moveItem, resizeItems, rotateItem, type FloorKind, type Item, type ItemKind, type StyleKind, type WallKind } from "@/lib/furniture";
import { houseIssues, houseNotes, levelCount, levelData, placeStairs, putLevel, startLevel, storeys, tidy, withoutItems } from "@/lib/levels";

const box = "w-full rounded-md border border-line bg-paper px-2 py-1.5 text-sm";
const button = "press rounded-md border border-line bg-paper px-2.5 py-1.5 text-sm disabled:opacity-40";
const f = (n: number) => n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Nombre saisi à la française ; une valeur incomplète ou hors limites reste à l'écran sans être appliquée. */
function Num({ label, value, min = 0, max = 100, unit = "m", onChange, disabled }: { label: string; value: number; min?: number; max?: number; unit?: string; onChange: (n: number) => void; disabled?: boolean }) {
  const [draft, setDraft] = useState<string | null>(null);
  const read = (s: string) => (s.trim() === "" ? NaN : Number(s.replace(/\s/g, "").replace(",", ".")));
  const bad = draft != null && !(read(draft) >= min && read(draft) <= max);
  return (
    <label className="block">
      <span className="mb-1 block text-xs text-muted">{label} ({unit})</span>
      <input
        className={clsx(box, bad && "border-danger")}
        aria-invalid={bad}
        inputMode={min < 0 ? "text" : "decimal"}
        disabled={disabled}
        value={draft ?? String(value).replace(".", ",")}
        onChange={(e) => {
          setDraft(e.target.value);
          const n = read(e.target.value);
          if (n >= min && n <= max) onChange(cm(n));
        }}
        onBlur={() => setDraft(null)}
      />
    </label>
  );
}

type Tab = "rooms" | "items" | "openings" | "networks" | "levels";
type Tool = { net: string; what: "source" | "point" } | null;

export function DrawingEditor({ id, name: initialName, siteId, version: initialVersion, initial, sites, canWrite, renders = false, server = false, start3d = false, source, levels = [], plans = [], children }: { /** Autres plans, à réunir avec celui-ci. */ plans?: { id: string; name: string }[]; /** Document sur lequel le plan a été lu, si la personne y a accès. */ source?: { id: string; name: string } | null; /** Autres niveaux lus sur le même document. */ levels?: { id: string; name: string }[]; /** Images réalistes par IA activées. */ renders?: boolean; /** Serveur d'images relié. */ server?: boolean; start3d?: boolean; id: string; name: string; siteId: string | null; version: number; initial: DrawingData; sites: { id: string; name: string }[]; canWrite: boolean; children?: React.ReactNode }) {
  const [house, setHouse] = useState(initial);
  const [picked, setLevel] = useState(initial.buried ?? 0);
  const count = levelCount(house), level = Math.min(picked, count - 1), floors = useMemo(() => storeys(house), [house]);
  // Tout l'éditeur travaille sur un niveau à la fois.
  const data = useMemo(() => levelData(house, level), [house, level]);
  const [name, setName] = useState(initialName);
  const [site, setSite] = useState(siteId ?? "");
  const [version, setVersion] = useState(initialVersion);
  const [dirty, setDirty] = useState(false);
  const [tab, setTab] = useState<Tab>("rooms");
  const [mode, setMode] = useState<"2d" | "3d">(start3d ? "3d" : "2d");
  const [sel, setSel] = useState<string | null>(levelData(initial, initial.buried ?? 0).rooms[0]?.id ?? null);
  const [tool, setTool] = useState<Tool>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [furnished, setFurnished] = useState(true);
  const [past, setPast] = useState<DrawingData[]>([]);
  const [msg, setMsg] = useState<{ error?: string; ok?: string } | null>(null);
  const [saving, start] = useTransition();
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ id: string; item: boolean; dx: number; dy: number; moved: boolean } | null>(null);
  const [view, setView] = useState<ReturnType<typeof bounds> | null>(null);
  const hatch = useId();
  const latest = useRef(house);
  useEffect(() => {
    latest.current = house;
  }, [house]);

  /** `quiet` : suite d'un même geste, une seule étape à annuler et pas de nouvel ameublement en chemin. */
  const changeHouse = (fn: (d: DrawingData) => DrawingData, quiet = false) => {
    if (!canWrite) return;
    if (!quiet) setPast((l) => [...l.slice(-49), house]);
    setHouse((d) => (quiet ? fn(d) : tidy(fn(d))));
    setDirty(true);
    setMsg(null);
  };
  const change = (fn: (d: DrawingData) => DrawingData, quiet = false) => changeHouse((h) => putLevel(h, level, fn(levelData(h, level))), quiet);
  const undo = () => {
    const last = past[past.length - 1];
    if (!last) return;
    setPast(past.slice(0, -1));
    setHouse(last);
    setDirty(true);
    setMsg(null);
  };
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [dirty]);
  const save = () =>
    start(async () => {
      const sent = house;
      const input = { id, version, name, siteId: site || null, data: sent };
      const r: Awaited<ReturnType<typeof saveDrawingAction>> & { kept?: boolean } = await orLater(() => saveDrawingAction(input), "drawing_save", [input], `Plan : ${name}`);
      setMsg(r);
      if (r.kept) setDirty(latest.current !== sent);
      if (r.version) {
        setVersion(r.version);
        // Le plan a pu continuer à changer pendant l'enregistrement.
        setDirty(latest.current !== sent);
      }
    });

  const room = data.rooms.find((r) => r.id === sel);
  const setRoom = (rid: string, patch: Partial<Room>, quiet = false) => change((d) => {
    const old = d.rooms.find((r) => r.id === rid);
    if (!old) return d;
    const next = { ...old, ...patch };
    return { ...d, rooms: d.rooms.map((r) => (r === old ? next : r)), items: resizeItems(old, next, d.items) };
  }, quiet);
  // Toucher à un meuble arrête l'ameublement automatique de sa pièce : ce que la personne a placé ne bouge plus.
  const setItems = (rooms: string[], fn: (items: Item[]) => Item[], quiet = false, keep = false) => change((d) => ({ ...d, rooms: !keep && d.rooms.some((r) => r.auto && rooms.includes(r.id)) ? d.rooms.map((r) => (rooms.includes(r.id) ? { ...r, auto: false } : r)) : d.rooms, items: fn(d.items) }), quiet);
  const setItem = (next: Item, quiet = false) => {
    const old = data.items.find((i) => i.id === next.id);
    if (old) setItems([old.roomId, next.roomId], (l) => l.map((i) => (i.id === next.id ? next : i)), quiet, isStairs(next.kind));
  };
  const removeItem = (i: Item) => { setItems([i.roomId], (l) => l.filter((x) => x.id !== i.id), false, isStairs(i.kind)); setPick(null); };
  const furnish = (ids: string[]) => { change((d) => ({ ...d, rooms: d.rooms.map((r) => (ids.includes(r.id) ? { ...r, auto: true } : r)) })); setPick(null); setFurnished(true); };
  const setOpening = (oid: string, patch: Partial<Opening>) => change((d) => ({ ...d, openings: d.openings.map((o) => (o.id === oid ? { ...o, ...patch } : o)) }));
  const setNet = (nid: string, patch: Partial<Network>) => change((d) => ({ ...d, networks: d.networks.map((n) => (n.id === nid ? { ...n, ...patch } : n)) }));

  const chosen = data.items.find((i) => i.id === pick);
  const shown = useMemo(() => byLayer(furnished ? data.items : data.items.filter((i) => isStairs(i.kind))), [data.items, furnished]);
  const notes = useMemo(() => houseNotes(house, level), [house, level]);
  const walls = useMemo(() => wallBoxes({ ...data, openings: [] }), [data]);
  const issues = useMemo(() => houseIssues(house), [house]);
  const rooms = useMemo(() => data.rooms.map((r) => roomQuantities(data, r)), [data]);
  const routes = useMemo(() => data.networks.map((n) => ({ n, tree: routeNetwork(data, n, "tree"), star: routeNetwork(data, n, "star") })), [data]);
  const low = useMemo(() => (level > 0 ? levelData(house, level - 1) : null), [house, level]);
  const b = view ?? bounds(data.rooms.length || !low ? data : low);
  const pad = 0.9;
  const vb = { x: b.x0 - pad, y: b.y0 - pad, w: b.x1 - b.x0 + 2 * pad, h: b.y1 - b.y0 + 2 * pad };
  const unit = Math.max(vb.w, vb.h * 1.4) / 100; // taille des textes et repères, quelle que soit l'échelle
  const labels = useMemo(() => data.rooms.map((r) => {
    const size = Math.min(unit * 1.8, r.w / 5.5, r.d / 5);
    return { size, ...labelSpot(furnished ? data : { ...data, items: [] }, r, size * Math.max(5.5, r.name.length * 0.58), size * 3.4) };
  }), [data, furnished, unit]);
  const at = (e: React.PointerEvent) => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.current!.getScreenCTM()!.inverse());
    return { x: p.x, y: p.y };
  };
  const abs = (i: Item) => {
    const r = data.rooms.find((x) => x.id === i.roomId);
    return { x: (r?.x ?? 0) + i.x, y: (r?.y ?? 0) + i.y };
  };
  const drop = () => {
    // Une pièce déplacée peut avoir gagné ou perdu une porte : les pièces automatiques se rangent à nouveau.
    if (drag.current?.moved) setHouse(tidy);
    drag.current = null;
    setView(null);
  };
  const place = (x: number, y: number) => {
    if (!tool) return;
    const net = data.networks.find((n) => n.id === tool.net);
    if (!net) return;
    if (tool.what === "source") {
      setNet(net.id, { source: { x: cm(x), y: cm(y) } });
      setTool({ net: net.id, what: "point" });
    } else if (net.points.length < LIMITS.points) setNet(net.id, { points: [...net.points, { id: crypto.randomUUID(), label: `Appareil ${net.points.length + 1}`, x: cm(x), y: cm(y) }] });
  };

  const addRoom = () => {
    const r: Room = { id: crypto.randomUUID(), name: `Pièce ${data.rooms.length + 1}`, w: 4, d: 3, auto: true, ...placeRoom(data, 4, 3) };
    change((d) => ({ ...d, rooms: [...d.rooms, r] }));
    setSel(r.id);
  };
  const addOpening = (kind: Opening["kind"]) => {
    if (!room) return;
    const o: Opening = { id: crypto.randomUUID(), roomId: room.id, kind, side: "s", offset: cm(Math.max(0, room.w / 2 - 0.45)), width: kind === "door" ? 0.83 : 1.2, height: kind === "door" ? 2.04 : 1.25, sill: kind === "door" ? 0 : 0.9 };
    change((d) => ({ ...d, openings: [...d.openings, o] }));
  };

  // La visite démarre dans la pièce choisie, sans reconstruire la vue à chaque choix.
  const startRoom = useRef(sel);
  useEffect(() => { startRoom.current = sel; }, [sel]);
  // Jour ou soir : la vue change de lumière sans être reconstruite.
  const [evening, setEvening] = useState(!!initial.evening);
  const [seen, setSeen] = useState(startLevel(initial));
  const sight = useRef<Sight>({ evening, level: seen });
  const look = (to: Partial<Sight>) => { Object.assign(sight.current, to); sight.current.changed?.(); };
  const light = (on: boolean) => { setEvening(on); look({ evening: on }); };
  /** Niveau à modifier, et à regarder dans la vue 3D. */
  const goTo = (k: number) => {
    setLevel(k);
    setSel(levelData(house, k).rooms[0]?.id ?? null);
    setPick(null);
    setTool(null);
    setSeen(k);
    look({ level: k });
  };
  const onLevel = (k: number | null) => { if (k != null) return goTo(k); setSeen(null); look({ level: null }); };
  const build = useCallback(async (v: View3D) => (await import("./house-3d")).buildHouse(v, furnished ? house : withoutItems(house), () => startRoom.current, sight.current), [house, furnished]);
  const total = (k: "floor" | "walls") => rooms.reduce((s, r) => s + r[k], 0);

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Affichage" className="flex overflow-hidden rounded-md border border-line text-sm">
            {(["2d", "3d"] as const).map((m) => <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)} className={clsx("px-3 py-1.5", mode === m ? "bg-brand text-white" : "bg-paper")}>{m === "2d" ? "Plan" : "Vue 3D"}</button>)}
          </div>
          {canWrite && <button type="button" onClick={save} disabled={saving || !dirty} className="press rounded-md bg-brand px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40">{saving ? "…" : "Enregistrer"}</button>}
          {canWrite && <button type="button" onClick={undo} disabled={!past.length} className={button}>Annuler</button>}
          <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={furnished} onChange={(e) => setFurnished(e.target.checked)} />Meubles</label>
          <label className="flex items-center gap-1.5 text-sm">Style<select className="rounded-md border border-line bg-paper px-2 py-1.5 text-sm" value={data.style ?? "modern"} disabled={!canWrite} onChange={(e) => change((d) => ({ ...d, style: e.target.value as StyleKind }))}>{Object.entries(STYLES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          {count > 1 && (
            <div role="group" aria-label="Niveau" className="flex max-w-full overflow-x-auto rounded-md border border-line text-sm">
              {floors.map((l) => <button key={l.index} type="button" aria-pressed={level === l.index} onClick={() => goTo(l.index)} className={clsx("shrink-0 px-3 py-1.5", level === l.index ? "bg-brand text-white" : "bg-paper")}>{l.name}</button>)}
            </div>
          )}
          <p role="status" className={clsx("text-sm", msg?.error ? "text-danger" : "text-muted")}>{msg?.error ?? (dirty ? "Modifications non enregistrées" : msg?.ok ?? "")}</p>
        </div>
        {data.origin && (
          <div className="rounded-lg border border-line bg-paper p-3 text-sm">
            <p>Lu par l&apos;IA sur {source ? <Link href={`/documents/${source.id}`} target="_blank" className="font-medium text-accent hover:underline">{source.name}</Link> : <span className="font-medium">{data.origin.document}</span>}.{data.origin.checked ? " Points vérifiés." : ""}</p>
            {levels.length > 0 && <p className="mt-1 flex flex-wrap gap-x-3">Autres niveaux : {levels.map((l) => <Link key={l.id} href={`/sites/drawings/${l.id}?vue=3d`} className="text-accent hover:underline">{l.name}</Link>)}</p>}
            {!data.origin.checked && (
              <>
                <p className="mt-2 font-medium text-warn">{data.origin.notes.length ? "À vérifier avant de faire le métré :" : "Comparez les cotes avec le plan d'origine avant de faire le métré."}</p>
                {data.origin.notes.length > 0 && <ul className="mt-1 max-h-40 list-disc space-y-0.5 overflow-y-auto pl-5">{data.origin.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
                {canWrite && <button type="button" onClick={() => change((d) => (d.origin ? { ...d, origin: { ...d.origin, checked: true } } : d))} className={clsx(button, "mt-2")}>J&apos;ai vérifié</button>}
              </>
            )}
          </div>
        )}
        {tool && mode === "2d" && <p role="status" className="text-sm text-accent">{tool.what === "source" ? `Touchez le plan à l'endroit du départ : ${NETWORKS[data.networks.find((n) => n.id === tool.net)?.kind ?? "drain"].source.toLowerCase()}.` : "Touchez le plan pour ajouter chaque appareil à raccorder."} <button type="button" onClick={() => setTool(null)} className="underline">Terminer</button></p>}
        {mode === "3d" ? (
          floors.some((l) => l.data.rooms.length) ? <><ThreeView build={build} label={`Vue 3D du plan ${name}`} className="h-[70vh]" tools={(photo, eye, walking) => <HouseTools siteId={site || null} canWrite={canWrite} walking={walking} level={seen} onLevel={onLevel} evening={evening} onEvening={light} photo={photo} eye={eye} data={furnished ? house : withoutItems(house)} roomId={sel} name={name} drawingId={id} renders={renders} server={server} />} />{furnished && <p className="mt-1 text-xs text-muted"><ModelCredit /></p>}</> : <p className="rounded-lg border border-dashed border-line p-8 text-center text-sm text-muted">Ajoutez une pièce pour voir le volume.</p>
        ) : (
          <svg
            ref={svg}
            data-theme="light"
            viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
            role="group"
            aria-label={`Plan ${name}`}
            className={clsx("tracking-normal max-h-[70vh] w-full touch-none select-none rounded-lg border border-line bg-paper text-ink", tool && "cursor-crosshair")}
            onPointerDown={(e) => {
              if (!tool) return;
              const p = at(e);
              place(p.x, p.y);
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (!d) return;
              const p = at(e);
              if (d.item) {
                const i = data.items.find((x) => x.id === d.id);
                if (!i || (!d.moved && Math.hypot(p.x - d.dx - abs(i).x, p.y - d.dy - abs(i).y) < 0.04)) return;
                const next = moveItem(data, i, p.x - d.dx, p.y - d.dy);
                if (next.x === i.x && next.y === i.y && next.roomId === i.roomId && next.angle === i.angle) return;
                setItem(next, d.moved);
                if (next.roomId !== i.roomId) setSel(next.roomId);
              } else {
                const r = data.rooms.find((x) => x.id === d.id);
                if (!r) return;
                const next = snapRoom(data, r, p.x - d.dx, p.y - d.dy);
                if (next.x === r.x && next.y === r.y) return;
                setRoom(r.id, next, d.moved);
              }
              d.moved = true;
            }}
            onPointerUp={drop}
            onPointerCancel={drop}
          >
            <defs><pattern id={hatch} width="1" height="1" patternUnits="userSpaceOnUse"><path d="M1 0H0V1" fill="none" stroke="#ececef" strokeWidth={unit / 12} /></pattern></defs>
            <rect x={vb.x} y={vb.y} width={vb.w} height={vb.h} fill={`url(#${hatch})`} />
            {low && <g className="pointer-events-none" fill="none" stroke="#9aa1b2" strokeWidth={unit / 6} strokeDasharray={`${unit * 0.8} ${unit * 0.6}`}>{low.rooms.map((r) => <rect key={r.id} x={r.x} y={r.y} width={r.w} height={r.d} />)}</g>}
            {data.rooms.map((r) => (
              <g
                key={r.id}
                tabIndex={tool ? -1 : 0}
                role="button"
                aria-pressed={sel === r.id}
                aria-label={`${r.name}, ${f(r.w)} par ${f(r.d)} mètres. Flèches pour déplacer.`}
                className={clsx("outline-none [&:focus-visible>rect]:stroke-accent", !tool && canWrite && "cursor-move")}
                onFocus={() => setSel(r.id)}
                onKeyDown={(e) => {
                  const mv = { ArrowLeft: [-0.05, 0], ArrowRight: [0.05, 0], ArrowUp: [0, -0.05], ArrowDown: [0, 0.05] }[e.key];
                  if (!mv) return;
                  e.preventDefault();
                  setRoom(r.id, { x: cm(r.x + mv[0]), y: cm(r.y + mv[1]) });
                }}
                onPointerDown={(e) => {
                  if (tool) return;
                  setSel(r.id);
                  if (!canWrite) return;
                  const p = at(e);
                  drag.current = { id: r.id, item: false, moved: false, dx: p.x - r.x, dy: p.y - r.y };
                  setView(bounds(data));
                  svg.current?.setPointerCapture(e.pointerId);
                }}
              >
                <rect x={r.x} y={r.y} width={r.w} height={r.d} fill={FLOOR_TINT[finishes(r).floor]} strokeWidth={unit / 4} />
                {sel === r.id && !tool && <rect x={r.x} y={r.y} width={r.w} height={r.d} fill="none" stroke="#2563eb" strokeWidth={unit / 3} className="pointer-events-none" />}
              </g>
            ))}
            <g className="pointer-events-none">
              {walls.map((w, i) => <rect key={i} x={w.x0} y={w.y0} width={w.x1 - w.x0} height={w.y1 - w.y0} fill="#2a2a2e" stroke="#2a2a2e" strokeWidth={0.004} />)}
              {data.openings.map((o) => {
                const r = openingRect(data, o);
                if (!r) return null;
                const flat = o.side === "n" || o.side === "s";
                return (
                  <g key={o.id}>
                    <rect x={r.x0} y={r.y0} width={r.x1 - r.x0} height={r.y1 - r.y0} fill="#fff" stroke="#2a2a2e" strokeWidth={0.02} />
                    {o.kind === "window" && <line x1={flat ? r.x0 : (r.x0 + r.x1) / 2} x2={flat ? r.x1 : (r.x0 + r.x1) / 2} y1={flat ? (r.y0 + r.y1) / 2 : r.y0} y2={flat ? (r.y0 + r.y1) / 2 : r.y1} stroke="#2563eb" strokeWidth={0.04} />}
                  </g>
                );
              })}
              {data.wells?.map((w) => (
                <g key={w.id} stroke="#6b7280" strokeWidth={unit / 8}>
                  <rect x={w.x0} y={w.y0} width={w.x1 - w.x0} height={w.y1 - w.y0} fill="#fff" />
                  <path d={`M${w.x0} ${w.y0}L${w.x1} ${w.y1}M${w.x1} ${w.y0}L${w.x0} ${w.y1}`} />
                  <text x={(w.x0 + w.x1) / 2} y={w.y1 - 0.2} textAnchor="middle" dominantBaseline="central" fontSize={Math.min(unit * 1.4, 0.32)} fill="#4b5563" stroke="#fff" strokeWidth={unit / 3} paintOrder="stroke">Vide sur escalier</text>
                </g>
              ))}
              {shown.length > 0 && <Swings data={data} />}
            </g>
            {shown.map((i) => {
              const r = data.rooms.find((x) => x.id === i.roomId);
              if (!r) return null;
              // Tapis, meubles hauts et plafonniers ne se prennent que dans l'onglet Meubles : ils couvrent les autres.
              const grab = !tool && tab !== "networks" && (tab === "items" || !def(i.kind).layer);
              return (
                <g
                  key={i.id}
                  tabIndex={grab && tab === "items" ? 0 : -1}
                  role="button"
                  aria-pressed={pick === i.id}
                  aria-label={`${def(i.kind).label}, ${r.name}. Flèches pour déplacer, R pour tourner, Suppr pour enlever.`}
                  opacity={tab === "networks" ? 0.45 : 1}
                  className={clsx("outline-none", grab ? canWrite && "cursor-move" : "pointer-events-none")}
                  onFocus={() => { setPick(i.id); setSel(i.roomId); }}
                  onKeyDown={(e) => {
                    if (!canWrite) return;
                    const mv = { ArrowLeft: [-0.05, 0], ArrowRight: [0.05, 0], ArrowUp: [0, -0.05], ArrowDown: [0, 0.05] }[e.key];
                    if (!mv && !["r", "R", "Delete", "Backspace"].includes(e.key)) return;
                    e.preventDefault();
                    if (mv) setItem(keepIn(r, { ...i, x: cm(i.x + mv[0]), y: cm(i.y + mv[1]) }));
                    else if (e.key.toLowerCase() === "r") setItem(rotateItem(data, i));
                    else removeItem(i);
                  }}
                  onPointerDown={(e) => {
                    setPick(i.id);
                    setSel(i.roomId);
                    setTab("items");
                    if (!canWrite) return;
                    const p = at(e), c = abs(i);
                    drag.current = { id: i.id, item: true, moved: false, dx: p.x - c.x, dy: p.y - c.y };
                    setView(bounds(data));
                    svg.current?.setPointerCapture(e.pointerId);
                  }}
                >
                  <PlanItem item={i} room={r} active={pick === i.id && tab === "items"} />
                </g>
              );
            })}
            <g className="pointer-events-none">
              {data.rooms.map((r, i) => (
                <text key={r.id} x={labels[i].x} y={labels[i].y - labels[i].size * 0.75} textAnchor="middle" fontSize={labels[i].size} className="fill-ink" stroke={FLOOR_TINT[finishes(r).floor]} strokeWidth={labels[i].size * 0.28} strokeLinejoin="round" paintOrder="stroke">
                  <tspan fontWeight={600}>{r.name}</tspan>
                  <tspan x={labels[i].x} dy="1.2em">{f(rooms[i].floor)} m²</tspan>
                  <tspan x={labels[i].x} dy="1.2em" fontSize={labels[i].size * 0.8} className="fill-muted">{f(r.w)} × {f(r.d)}</tspan>
                </text>
              ))}
              {routes.map(({ n, tree, star }) => {
                const color = NETWORKS[n.kind].color;
                return (
                  <g key={n.id} opacity={tab === "networks" ? 1 : 0.35}>
                    {(n.mode === "tree" ? tree : star)?.segments.map((s, i) => <line key={i} {...{ x1: s.x0, y1: s.y0, x2: s.x1, y2: s.y1 }} stroke={color} strokeWidth={unit / 2.5} strokeLinecap="round" />)}
                    {n.points.map((p) => (
                      <g key={p.id}>
                        <circle cx={p.x} cy={p.y} r={unit * 0.9} fill={color} stroke="#fff" strokeWidth={unit / 5} />
                        {tab === "networks" && <text x={p.x} y={p.y - unit * 1.3} textAnchor="middle" fontSize={unit * 1.4} fill={color} stroke="#fff" strokeWidth={unit / 3} paintOrder="stroke">{p.label}</text>}
                      </g>
                    ))}
                    {n.source && <rect x={n.source.x - unit} y={n.source.y - unit} width={unit * 2} height={unit * 2} fill={color} stroke="#fff" strokeWidth={unit / 5} />}
                  </g>
                );
              })}
            </g>
          </svg>
        )}
        {issues.length > 0 && <ul role="alert" className="space-y-0.5 text-sm text-danger">{issues.slice(0, 6).map((i) => <li key={i}>{i}</li>)}{issues.length > 6 && <li>et {issues.length - 6} autre(s)</li>}</ul>}
        <div className="overflow-x-auto rounded-lg border border-line bg-paper p-3">
          <table className="w-full min-w-[420px] text-sm">
            <thead><tr className="text-left text-xs text-muted"><th className="font-medium">Pièce</th><th className="text-right font-medium">Sol</th><th className="text-right font-medium">Murs</th><th className="text-right font-medium">Surface des murs</th></tr></thead>
            <tbody>{rooms.map((r) => <tr key={r.id} className="border-t border-line"><td className="py-1">{r.name}</td><td className="text-right tabular-nums">{f(r.floor)} m²</td><td className="text-right tabular-nums">{f(r.wallLength)} ml</td><td className="text-right tabular-nums">{f(r.walls)} m²</td></tr>)}</tbody>
            <tfoot><tr className="border-t border-line font-semibold"><td className="py-1">{count > 1 ? `Total ${floors[level].name}` : "Total"}</td><td className="text-right tabular-nums">{f(total("floor"))} m²</td><td /><td className="text-right tabular-nums">{f(total("walls"))} m²</td></tr>{count > 1 && <tr className="font-semibold"><td className="py-1">Toute la maison</td><td className="text-right tabular-nums">{f(floors.reduce((s, l) => s + l.data.rooms.reduce((t, r) => t + r.w * r.d, 0), 0))} m²</td><td /><td className="text-right tabular-nums">{f(floors.reduce((s, l) => s + l.data.rooms.reduce((t, r) => t + roomQuantities(l.data, r).walls, 0), 0))} m²</td></tr>}</tfoot>
          </table>
          <p className="mt-1 text-xs text-muted">Surfaces intérieures, portes et fenêtres déduites des murs.</p>
        </div>
      </div>

      <div className="space-y-4">
        <fieldset disabled={!canWrite} className="space-y-3 card p-4">
          <div role="group" aria-label="Que modifier" className="flex overflow-hidden rounded-md border border-line text-sm">
            {([["rooms", "Pièces"], ["items", "Meubles"], ["openings", "Ouvertures"], ["networks", "Réseaux"], ["levels", "Étages"]] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={tab === k} onClick={() => { setTab(k); setTool(null); }} className={clsx("flex-auto px-1 py-1.5", tab === k ? "bg-brand text-white" : "bg-paper")}>{l}</button>)}
          </div>

          {tab !== "networks" && tab !== "levels" && data.rooms.length > 0 && (
            <label className="block"><span className="mb-1 block text-xs text-muted">Pièce choisie</span>
              <select className={box} value={room?.id ?? ""} onChange={(e) => setSel(e.target.value)}>
                {!room && <option value="">Choisir…</option>}
                {data.rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </label>
          )}

          {tab === "rooms" && (
            <>
              {room && (
                <div key={room.id} className="space-y-2">
                  <label className="block"><span className="mb-1 block text-xs text-muted">Nom</span><input className={box} maxLength={80} value={room.name} onChange={(e) => setRoom(room.id, { name: e.target.value })} /></label>
                  <div className="grid grid-cols-2 gap-2">
                    <Num label="Largeur" value={room.w} min={0.3} onChange={(w) => setRoom(room.id, { w })} />
                    <Num label="Profondeur" value={room.d} min={0.3} onChange={(d) => setRoom(room.id, { d })} />
                    <Num label="Position horizontale" value={room.x} min={-LIMITS.size} max={LIMITS.size} onChange={(x) => setRoom(room.id, { x })} />
                    <Num label="Position verticale" value={room.y} min={-LIMITS.size} max={LIMITS.size} onChange={(y) => setRoom(room.id, { y })} />
                  </div>
                  <button type="button" className={clsx(button, "text-danger")} onClick={() => { change((d) => ({ ...d, rooms: d.rooms.filter((r) => r.id !== room.id), openings: d.openings.filter((o) => o.roomId !== room.id), items: d.items.filter((i) => i.roomId !== room.id) })); setSel(null); }}>Supprimer la pièce</button>
                </div>
              )}
              <button type="button" className={button} disabled={data.rooms.length >= LIMITS.rooms} onClick={addRoom}>+ Ajouter une pièce</button>
              <div className="grid grid-cols-2 gap-2 border-t border-line pt-3">
                <Num label="Hauteur des murs" value={data.height} min={1} max={20} onChange={(height) => change((d) => ({ ...d, height }))} />
                <Num label="Épaisseur des murs" value={data.wall} min={0.04} max={1} onChange={(wall) => change((d) => ({ ...d, wall }))} />
              </div>
              <p className="text-xs text-muted">Glissez une pièce pour la placer : elle s&apos;aimante à ses voisines. Deux pièces collées sans mur forment une pièce en L.</p>
            </>
          )}

          {tab === "items" && (room ? (
            <>
              <label className="block"><span className="mb-1 block text-xs text-muted">Ajouter</span>
                <select className={box} value="" disabled={data.items.length >= LIMITS.items} onChange={(e) => {
                  const kind = e.target.value as ItemKind, i = (isStairs(kind) && placeStairs(house, level, crypto.randomUUID(), { roomId: room.id, kind })) || addItem(data, room, kind, crypto.randomUUID());
                  setItems([room.id], (l) => [...l, i], false, isStairs(kind));
                  setPick(i.id);
                  setFurnished(true);
                }}><option value="">Choisir un meuble ou un équipement…</option>{Object.entries(GROUPS).map(([g, l]) => <optgroup key={g} label={l}>{Object.entries(ITEMS).filter(([, v]) => v.group === g).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</optgroup>)}</select>
              </label>
              {chosen && chosen.roomId === room.id ? (
                <div key={chosen.id} className="space-y-2 rounded-lg border border-line p-2.5">
                  <p className="text-sm font-medium">{def(chosen.kind).label}</p>
                  <div className="grid grid-cols-2 gap-2">
                    <Num label="Largeur" value={chosen.w} min={0.01} max={10} onChange={(w) => setItem(keepIn(room, { ...chosen, w }))} />
                    <Num label="Profondeur" value={chosen.d} min={0.01} max={10} onChange={(d) => setItem(keepIn(room, { ...chosen, d }))} />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={button} onClick={() => setItem(rotateItem(data, chosen))}>Tourner</button>
                    <button type="button" className={button} disabled={data.items.length >= LIMITS.items} onClick={() => {
                      const i = { ...addItem(data, room, chosen.kind, crypto.randomUUID()) };
                      setItems([room.id], (l) => [...l, i]);
                      setPick(i.id);
                    }}>Dupliquer</button>
                    <button type="button" className={clsx(button, "text-danger")} onClick={() => removeItem(chosen)}>Supprimer</button>
                  </div>
                </div>
              ) : <p className="text-xs text-muted">Touchez un meuble pour le déplacer, le tourner ou le supprimer.</p>}
              <div className="flex flex-wrap gap-2">
                <button type="button" className={button} onClick={() => furnish([room.id])}>Meubler la pièce</button>
                <button type="button" className={button} onClick={() => furnish(data.rooms.map((r) => r.id))}>Tout meubler</button>
                <button type="button" className={button} onClick={() => { setItems([room.id], (l) => l.filter((i) => i.roomId !== room.id || isStairs(i.kind))); setPick(null); }}>Vider la pièce</button>
              </div>
              <div className="grid grid-cols-2 gap-2 border-t border-line pt-3">
                <label className="block"><span className="mb-1 block text-xs text-muted">Sol</span><select className={box} value={finishes(room).floor} onChange={(e) => setRoom(room.id, { floor: e.target.value as FloorKind })}>{Object.entries(FLOORS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
                <label className="block"><span className="mb-1 block text-xs text-muted">Murs</span><select className={box} value={finishes(room).wall} onChange={(e) => setRoom(room.id, { paint: e.target.value as WallKind })}>{Object.entries(WALLS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
              </div>
              {notes.length > 0 && <ul className="space-y-0.5 text-xs text-warn">{notes.slice(0, 4).map((n) => <li key={n}>{n}</li>)}{notes.length > 4 && <li>et {notes.length - 4} autre(s)</li>}</ul>}
            </>
          ) : <p className="text-sm text-muted">Ajoutez d&apos;abord une pièce.</p>)}

          {tab === "openings" && (room ? (
            <>
              {data.openings.filter((o) => o.roomId === room.id).map((o) => (
                <div key={o.id} className="space-y-2 rounded-lg border border-line p-2.5">
                  <div className="flex items-center justify-between text-sm font-medium">{o.kind === "door" ? "Porte" : "Fenêtre"}<button type="button" aria-label="Supprimer cette ouverture" className="press px-2 text-muted hover:text-danger" onClick={() => change((d) => ({ ...d, openings: d.openings.filter((x) => x.id !== o.id) }))}>×</button></div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block"><span className="mb-1 block text-xs text-muted">Côté</span><select className={box} value={o.side} onChange={(e) => setOpening(o.id, { side: e.target.value as Side })}>{Object.entries(SIDES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
                    <Num label="Distance de l'angle" value={o.offset} onChange={(offset) => setOpening(o.id, { offset })} />
                    <Num label="Largeur" value={o.width} min={0.2} max={20} onChange={(width) => setOpening(o.id, { width })} />
                    <Num label="Hauteur" value={o.height} min={0.2} max={20} onChange={(height) => setOpening(o.id, { height })} />
                    {o.kind === "window" && <Num label="Allège" value={o.sill} max={20} onChange={(sill) => setOpening(o.id, { sill })} />}
                  </div>
                </div>
              ))}
              <div className="flex gap-2">
                <button type="button" className={button} disabled={data.openings.length >= LIMITS.openings} onClick={() => addOpening("door")}>+ Porte</button>
                <button type="button" className={button} disabled={data.openings.length >= LIMITS.openings} onClick={() => addOpening("window")}>+ Fenêtre</button>
              </div>
              <p className="text-xs text-muted">Une porte entre deux pièces ne se crée qu&apos;une fois : elle est déduite des deux côtés.</p>
            </>
          ) : <p className="text-sm text-muted">Ajoutez d&apos;abord une pièce.</p>)}

          {tab === "levels" && <LevelsPanel id={id} house={house} level={level} plans={plans} name={name} change={changeHouse} goTo={goTo} onAdded={(k) => { setLevel(k); setPick(null); setSel(null); onLevel(null); }} />}

          {tab === "networks" && (
            <>
              {routes.map(({ n, tree, star }) => {
                const kind = NETWORKS[n.kind];
                const route = n.mode === "tree" ? tree : star;
                return (
                  <div key={n.id} className="space-y-2 rounded-lg border border-line p-2.5">
                    <div className="flex items-center justify-between text-sm font-medium"><span className="flex items-center gap-2"><span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: kind.color }} />{kind.label}</span><button type="button" aria-label={`Supprimer le réseau ${kind.label}`} className="press px-2 text-muted hover:text-danger" onClick={() => { change((d) => ({ ...d, networks: d.networks.filter((x) => x.id !== n.id) })); setTool(null); }}>×</button></div>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className={button} aria-pressed={tool?.net === n.id && tool.what === "source"} onClick={() => { setMode("2d"); setTool({ net: n.id, what: "source" }); }}>{n.source ? "Déplacer le départ" : "Placer le départ"}</button>
                      <button type="button" className={button} disabled={!n.source || n.points.length >= LIMITS.points} aria-pressed={tool?.net === n.id && tool.what === "point"} onClick={() => { setMode("2d"); setTool({ net: n.id, what: "point" }); }}>+ Appareils</button>
                    </div>
                    {[...(n.source ? [{ id: "", label: kind.source, ...n.source }] : []), ...n.points].map((p) => {
                      const move = (patch: { x?: number; y?: number }) => (p.id ? setNet(n.id, { points: n.points.map((q) => (q.id === p.id ? { ...q, ...patch } : q)) }) : setNet(n.id, { source: { ...n.source!, ...patch } }));
                      return (
                        <details key={p.id} className="text-sm">
                          <summary className="cursor-pointer">{p.label}</summary>
                          <div className="mt-1 grid grid-cols-2 gap-2">
                            {p.id && <label className="col-span-2 block"><span className="mb-1 block text-xs text-muted">Nom</span><input className={box} maxLength={80} value={p.label} onChange={(e) => setNet(n.id, { points: n.points.map((q) => (q.id === p.id ? { ...q, label: e.target.value } : q)) })} /></label>}
                            <Num label="Horizontal" value={p.x} min={-LIMITS.size} max={LIMITS.size} onChange={(x) => move({ x })} />
                            <Num label="Vertical" value={p.y} min={-LIMITS.size} max={LIMITS.size} onChange={(y) => move({ y })} />
                            {p.id && <button type="button" className={clsx(button, "text-danger")} onClick={() => setNet(n.id, { points: n.points.filter((q) => q.id !== p.id) })}>Retirer</button>}
                          </div>
                        </details>
                      );
                    })}
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block"><span className="mb-1 block text-xs text-muted">Passage</span><select className={box} value={n.path} onChange={(e) => setNet(n.id, { path: e.target.value as Network["path"] })}><option value="walls">Le long des murs</option><option value="direct">Sol ou plafond</option></select></label>
                      <Num label="Montée par appareil" value={n.rise} max={20} onChange={(rise) => setNet(n.id, { rise })} />
                    </div>
                    {tree && star && (
                      <fieldset className="space-y-1 text-sm">
                        <legend className="text-xs text-muted">Organisation</legend>
                        {([["tree", "Tronc commun", tree], ["star", "Un départ par appareil", star]] as const).map(([k, l, r]) => (
                          <label key={k} className="flex items-center gap-2"><input type="radio" name={`mode-${n.id}`} checked={n.mode === k} onChange={() => setNet(n.id, { mode: k })} /><span className="flex-1">{l}</span><span className="font-medium tabular-nums">{f(r.length)} ml</span></label>
                        ))}
                      </fieldset>
                    )}
                    {route && n.kind === "drain" && <p className="text-xs text-muted">Point le plus éloigné : {f(route.longest)} m. Avec une pente de 1 à 3 cm par mètre, prévoyez {f(route.longest * 0.01)} à {f(route.longest * 0.03)} m de dénivelé.</p>}
                    {route && n.kind !== "drain" && <p className="text-xs text-muted">Appareil le plus éloigné : {f(route.longest)} m du départ.</p>}
                  </div>
                );
              })}
              <label className="block"><span className="mb-1 block text-xs text-muted">Ajouter un réseau</span>
                <select className={box} value="" disabled={data.networks.length >= LIMITS.networks} onChange={(e) => {
                  const n: Network = { id: crypto.randomUUID(), kind: e.target.value as NetworkKind, mode: e.target.value === "electric" || e.target.value === "heating" ? "star" : "tree", path: "walls", rise: 0, source: null, points: [] };
                  change((d) => ({ ...d, networks: [...d.networks, n] }));
                  setMode("2d");
                  setTool({ net: n.id, what: "source" });
                }}><option value="">Choisir…</option>{Object.entries(NETWORKS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
              </label>
              <p className="text-xs text-muted">BTP IA cherche le trajet le plus court. Diamètres, sections et protections restent à fixer par le professionnel, selon les normes.</p>
            </>
          )}
        </fieldset>

        <div className="space-y-2 card p-4">
          <label className="block"><span className="mb-1 block text-xs text-muted">Nom du plan</span><input className={box} disabled={!canWrite} maxLength={200} value={name} onChange={(e) => { setName(e.target.value); setDirty(true); }} /></label>
          <label className="block"><span className="mb-1 block text-xs text-muted">Chantier</span><select className={box} disabled={!canWrite} value={site} onChange={(e) => { setSite(e.target.value); setDirty(true); }}><option value="">— Aucun —</option>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          {dirty && <p className="text-xs text-warn">Enregistrez avant de faire le métré ou le PDF : ils partent du plan enregistré.</p>}
          <fieldset disabled={dirty} className={clsx("space-y-2", dirty && "opacity-50")}>{children}</fieldset>
        </div>
      </div>
    </div>
  );
}
