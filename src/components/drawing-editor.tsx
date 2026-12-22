"use client";
import { useCallback, useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import clsx from "clsx";
import { ThreeView, type View3D } from "./three-view";
import { saveDrawingAction } from "@/app/_actions/trades";
import { LIMITS, NETWORKS, SIDES, bounds, cm, drawingIssues, openingRect, placeRoom, roomQuantities, routeNetwork, snapRoom, wallBoxes, type DrawingData, type Network, type NetworkKind, type Opening, type Room, type Side } from "@/lib/drawing";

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

type Tool = { net: string; what: "source" | "point" } | null;

export function DrawingEditor({ id, name: initialName, siteId, version: initialVersion, initial, sites, canWrite, children }: { id: string; name: string; siteId: string | null; version: number; initial: DrawingData; sites: { id: string; name: string }[]; canWrite: boolean; children?: React.ReactNode }) {
  const [data, setData] = useState(initial);
  const [name, setName] = useState(initialName);
  const [site, setSite] = useState(siteId ?? "");
  const [version, setVersion] = useState(initialVersion);
  const [dirty, setDirty] = useState(false);
  const [tab, setTab] = useState<"rooms" | "openings" | "networks">("rooms");
  const [mode, setMode] = useState<"2d" | "3d">("2d");
  const [sel, setSel] = useState<string | null>(initial.rooms[0]?.id ?? null);
  const [tool, setTool] = useState<Tool>(null);
  const [msg, setMsg] = useState<{ error?: string; ok?: string } | null>(null);
  const [saving, start] = useTransition();
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ id: string; dx: number; dy: number } | null>(null);
  const [view, setView] = useState<ReturnType<typeof bounds> | null>(null);
  const hatch = useId();
  const latest = useRef(data);
  useEffect(() => {
    latest.current = data;
  }, [data]);

  const change = (fn: (d: DrawingData) => DrawingData) => {
    if (!canWrite) return;
    setData(fn);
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
      const sent = data;
      const r = await saveDrawingAction({ id, version, name, siteId: site || null, data: sent });
      setMsg(r);
      if (r.version) {
        setVersion(r.version);
        // Le plan a pu continuer à changer pendant l'enregistrement.
        setDirty(latest.current !== sent);
      }
    });

  const room = data.rooms.find((r) => r.id === sel);
  const setRoom = (rid: string, patch: Partial<Room>) => change((d) => ({ ...d, rooms: d.rooms.map((r) => (r.id === rid ? { ...r, ...patch } : r)) }));
  const setOpening = (oid: string, patch: Partial<Opening>) => change((d) => ({ ...d, openings: d.openings.map((o) => (o.id === oid ? { ...o, ...patch } : o)) }));
  const setNet = (nid: string, patch: Partial<Network>) => change((d) => ({ ...d, networks: d.networks.map((n) => (n.id === nid ? { ...n, ...patch } : n)) }));

  const walls = useMemo(() => wallBoxes({ ...data, openings: [] }), [data]);
  const issues = useMemo(() => drawingIssues(data), [data]);
  const rooms = useMemo(() => data.rooms.map((r) => roomQuantities(data, r)), [data]);
  const routes = useMemo(() => data.networks.map((n) => ({ n, tree: routeNetwork(data, n, "tree"), star: routeNetwork(data, n, "star") })), [data]);
  const b = view ?? bounds(data);
  const pad = 0.9;
  const vb = { x: b.x0 - pad, y: b.y0 - pad, w: b.x1 - b.x0 + 2 * pad, h: b.y1 - b.y0 + 2 * pad };
  const unit = Math.max(vb.w, vb.h * 1.4) / 100; // taille des textes et repères, quelle que soit l'échelle
  const at = (e: React.PointerEvent) => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.current!.getScreenCTM()!.inverse());
    return { x: p.x, y: p.y };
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
    const r: Room = { id: crypto.randomUUID(), name: `Pièce ${data.rooms.length + 1}`, w: 4, d: 3, ...placeRoom(data, 4, 3) };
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
  const build = useCallback((v: View3D) => buildHouse(v, data, () => startRoom.current), [data]);
  const total = (k: "floor" | "walls") => rooms.reduce((s, r) => s + r[k], 0);

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Affichage" className="flex overflow-hidden rounded-md border border-line text-sm">
            {(["2d", "3d"] as const).map((m) => <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)} className={clsx("px-3 py-1.5", mode === m ? "bg-ink text-white" : "bg-paper")}>{m === "2d" ? "Plan" : "Vue 3D"}</button>)}
          </div>
          {canWrite && <button type="button" onClick={save} disabled={saving || !dirty} className="press rounded-md bg-ink px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40">{saving ? "…" : "Enregistrer"}</button>}
          <p role="status" className={clsx("text-sm", msg?.error ? "text-danger" : "text-muted")}>{msg?.error ?? (dirty ? "Modifications non enregistrées" : msg?.ok ?? "")}</p>
        </div>
        {tool && mode === "2d" && <p role="status" className="text-sm text-accent">{tool.what === "source" ? `Touchez le plan à l'endroit du départ : ${NETWORKS[data.networks.find((n) => n.id === tool.net)?.kind ?? "drain"].source.toLowerCase()}.` : "Touchez le plan pour ajouter chaque appareil à raccorder."} <button type="button" onClick={() => setTool(null)} className="underline">Terminer</button></p>}
        {mode === "3d" ? (
          data.rooms.length ? <ThreeView build={build} label={`Vue 3D du plan ${name}`} /> : <p className="rounded-lg border border-dashed border-line p-8 text-center text-sm text-muted">Ajoutez une pièce pour voir le volume.</p>
        ) : (
          <svg
            ref={svg}
            viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
            role="group"
            aria-label={`Plan ${name}`}
            className={clsx("tracking-normal max-h-[70vh] w-full touch-none select-none rounded-lg border border-line bg-paper", tool && "cursor-crosshair")}
            onPointerDown={(e) => {
              if (!tool) return;
              const p = at(e);
              place(p.x, p.y);
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              const r = d && data.rooms.find((x) => x.id === d.id);
              if (!d || !r) return;
              const p = at(e);
              const next = snapRoom(data, r, p.x - d.dx, p.y - d.dy);
              if (next.x !== r.x || next.y !== r.y) setRoom(r.id, next);
            }}
            onPointerUp={() => { drag.current = null; setView(null); }}
            onPointerCancel={() => { drag.current = null; setView(null); }}
          >
            <defs><pattern id={hatch} width="1" height="1" patternUnits="userSpaceOnUse"><path d="M1 0H0V1" fill="none" stroke="#ececef" strokeWidth={unit / 12} /></pattern></defs>
            <rect x={vb.x} y={vb.y} width={vb.w} height={vb.h} fill={`url(#${hatch})`} />
            {data.rooms.map((r, i) => (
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
                  drag.current = { id: r.id, dx: p.x - r.x, dy: p.y - r.y };
                  setView(bounds(data));
                  svg.current?.setPointerCapture(e.pointerId);
                }}
              >
                <rect x={r.x} y={r.y} width={r.w} height={r.d} fill={sel === r.id ? "#eef3fe" : "#ffffff"} strokeWidth={unit / 4} />
                <text x={r.x + r.w / 2} y={r.y + r.d / 2} textAnchor="middle" fontSize={Math.min(unit * 2, r.w / 5)} className="pointer-events-none fill-ink">
                  <tspan fontWeight={600}>{r.name}</tspan>
                  <tspan x={r.x + r.w / 2} dy="1.25em">{f(rooms[i].floor)} m²</tspan>
                  <tspan x={r.x + r.w / 2} dy="1.25em" fontSize={Math.min(unit * 1.5, r.w / 6)} className="fill-muted">{f(r.w)} × {f(r.d)}</tspan>
                </text>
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
              {routes.map(({ n, tree, star }) => {
                const color = NETWORKS[n.kind].color;
                return (
                  <g key={n.id} opacity={tab === "networks" ? 1 : 0.35}>
                    {(n.mode === "tree" ? tree : star)?.segments.map((s, i) => <line key={i} {...{ x1: s.x0, y1: s.y0, x2: s.x1, y2: s.y1 }} stroke={color} strokeWidth={unit / 2.5} strokeLinecap="round" />)}
                    {n.points.map((p) => (
                      <g key={p.id}>
                        <circle cx={p.x} cy={p.y} r={unit * 0.9} fill={color} stroke="#fff" strokeWidth={unit / 5} />
                        <text x={p.x} y={p.y - unit * 1.3} textAnchor="middle" fontSize={unit * 1.4} fill={color} stroke="#fff" strokeWidth={unit / 3} paintOrder="stroke">{p.label}</text>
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
            <tfoot><tr className="border-t border-line font-semibold"><td className="py-1">Total</td><td className="text-right tabular-nums">{f(total("floor"))} m²</td><td /><td className="text-right tabular-nums">{f(total("walls"))} m²</td></tr></tfoot>
          </table>
          <p className="mt-1 text-xs text-muted">Surfaces intérieures, portes et fenêtres déduites des murs.</p>
        </div>
      </div>

      <div className="space-y-4">
        <fieldset disabled={!canWrite} className="space-y-3 rounded-[var(--radius-card)] border border-line bg-paper p-4">
          <div role="group" aria-label="Que modifier" className="flex overflow-hidden rounded-md border border-line text-sm">
            {([["rooms", "Pièces"], ["openings", "Ouvertures"], ["networks", "Réseaux"]] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={tab === k} onClick={() => { setTab(k); setTool(null); }} className={clsx("flex-1 px-2 py-1.5", tab === k ? "bg-ink text-white" : "bg-paper")}>{l}</button>)}
          </div>

          {tab !== "networks" && data.rooms.length > 0 && (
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
                  <button type="button" className={clsx(button, "text-danger")} onClick={() => { change((d) => ({ ...d, rooms: d.rooms.filter((r) => r.id !== room.id), openings: d.openings.filter((o) => o.roomId !== room.id) })); setSel(null); }}>Supprimer la pièce</button>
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
              <p className="text-xs text-muted">BTP Pro cherche le trajet le plus court. Diamètres, sections et protections restent à fixer par le professionnel, selon les normes.</p>
            </>
          )}
        </fieldset>

        <div className="space-y-2 rounded-[var(--radius-card)] border border-line bg-paper p-4">
          <label className="block"><span className="mb-1 block text-xs text-muted">Nom du plan</span><input className={box} disabled={!canWrite} maxLength={200} value={name} onChange={(e) => { setName(e.target.value); setDirty(true); }} /></label>
          <label className="block"><span className="mb-1 block text-xs text-muted">Chantier</span><select className={box} disabled={!canWrite} value={site} onChange={(e) => { setSite(e.target.value); setDirty(true); }}><option value="">— Aucun —</option>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          {dirty && <p className="text-xs text-warn">Enregistrez avant de faire le métré ou le PDF : ils partent du plan enregistré.</p>}
          <fieldset disabled={dirty} className={clsx("space-y-2", dirty && "opacity-50")}>{children}</fieldset>
        </div>
      </div>
    </div>
  );
}

function buildHouse({ THREE, scene, fit, offerWalk }: View3D, d: DrawingData, startRoom: () => string | null) {
  const group = new THREE.Group();
  const outside = new THREE.Group(); // visible seulement de l'extérieur
  const onFoot = new THREE.Group(); // visible seulement pendant la visite
  onFoot.visible = false;
  const solid: number[] = [];
  const wall = new THREE.MeshStandardMaterial({ color: "#f4f1ea", roughness: 0.95 });
  const edge = new THREE.LineBasicMaterial({ color: "#8a8a92" });
  const add = (b: { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }, material: InstanceType<typeof THREE.Material>, { outline = false, to = group, stops = false } = {}) => {
    const g = new THREE.BoxGeometry(b.x1 - b.x0, b.z1 - b.z0, b.y1 - b.y0);
    const mesh = new THREE.Mesh(g, material);
    mesh.position.set((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2, (b.y0 + b.y1) / 2);
    to.add(mesh);
    if (stops) {
      const p = g.getAttribute("position"), ix = g.getIndex()!;
      for (let i = 0; i < ix.count; i++) solid.push(p.getX(ix.getX(i)) + mesh.position.x, p.getY(ix.getX(i)) + mesh.position.y, p.getZ(ix.getX(i)) + mesh.position.z);
    }
    if (outline) {
      const lines = new THREE.LineSegments(new THREE.EdgesGeometry(g), edge);
      lines.position.copy(mesh.position);
      to.add(lines);
    }
  };
  // 1 mm de recouvrement : sans lui, un trait clair apparaît entre deux blocs de mur.
  const mm = 0.001;
  for (const w of wallBoxes(d)) add({ x0: w.x0 - mm, x1: w.x1 + mm, y0: w.y0 - mm, y1: w.y1 + mm, z0: w.z0, z1: w.z1 }, wall, { stops: true });
  const floor = new THREE.MeshStandardMaterial({ color: "#d8cbb8", roughness: 1 });
  for (const r of d.rooms) add({ x0: r.x, x1: r.x + r.w, y0: r.y, y1: r.y + r.d, z0: -0.05, z1: 0 }, floor, { outline: true });
  const ceiling = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 1 });
  for (const r of d.rooms) add({ x0: r.x, x1: r.x + r.w, y0: r.y, y1: r.y + r.d, z0: d.height, z1: d.height + 0.05 }, ceiling, { to: onFoot });
  const glass = new THREE.MeshStandardMaterial({ color: "#9cc3e6", transparent: true, opacity: 0.45 });
  const wood = new THREE.MeshStandardMaterial({ color: "#9b6b43" });
  for (const o of d.openings) {
    const r = openingRect(d, o);
    if (!r) continue;
    if (o.kind === "door") add({ ...r, z0: -0.05, z1: 0 }, floor); // seuil
    const flat = o.side === "n" || o.side === "s";
    const [cx, cy] = [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2];
    add({ x0: flat ? r.x0 : cx - 0.02, x1: flat ? r.x1 : cx + 0.02, y0: flat ? cy - 0.02 : r.y0, y1: flat ? cy + 0.02 : r.y1, z0: o.sill, z1: Math.min(o.sill + o.height, d.height) }, o.kind === "door" ? wood : glass, { to: o.kind === "door" ? outside : group, stops: o.kind === "window" });
    if (o.kind === "door") {
      // Porte ouverte pendant la visite : il ne reste que l'encadrement.
      const [e, out, top] = [0.05, 0.015, Math.min(o.height, d.height)];
      const frame = flat ? { ...r, y0: r.y0 - out, y1: r.y1 + out } : { ...r, x0: r.x0 - out, x1: r.x1 + out };
      add({ ...frame, z0: top - e, z1: top }, wood, { to: onFoot });
      for (const first of [true, false]) add({ ...frame, ...(flat ? (first ? { x1: r.x0 + e } : { x0: r.x1 - e }) : first ? { y1: r.y0 + e } : { y0: r.y1 - e }), z0: 0, z1: top }, wood, { to: onFoot });
    }
  }
  // Réseaux au-dessus des murs pour rester visibles.
  d.networks.forEach((n, i) => {
    const m = new THREE.MeshStandardMaterial({ color: NETWORKS[n.kind].color });
    const z = d.height + 0.05 + i * 0.05;
    for (const s of routeNetwork(d, n)?.segments ?? []) add({ x0: s.x0 - 0.025, x1: s.x1 + 0.025, y0: s.y0 - 0.025, y1: s.y1 + 0.025, z0: z, z1: z + 0.05 }, m, { to: outside });
  });
  group.add(outside);
  scene.add(group);
  fit(new THREE.Box3().setFromObject(group));

  const b = bounds(d), far = 60;
  add({ x0: b.x0 - far, x1: b.x1 + far, y0: b.y0 - far, y1: b.y1 + far, z0: -0.2, z1: -0.06 }, new THREE.MeshStandardMaterial({ color: "#c9cfbf", roughness: 1 }), { to: onFoot });
  scene.add(onFoot);
  offerWalk({
    enter: () => {
      const r = d.rooms.find((x) => x.id === startRoom()) ?? d.rooms.reduce((a, x) => (x.w * x.d > a.w * a.d ? x : a));
      outside.visible = false;
      onFoot.visible = true;
      // Dos au mur, face à la longueur de la pièce : on voit tout de suite le volume.
      const wide = r.w >= r.d;
      return {
        triangles: new Float32Array(solid),
        ground: 0,
        start: { x: r.x + (wide ? Math.min(0.5, r.w / 2) : r.w / 2), y: 0, z: r.y + (wide ? r.d / 2 : r.d - Math.min(0.5, r.d / 2)) },
        yaw: wide ? -Math.PI / 2 : 0,
        where: (x, z) => d.rooms.find((o) => x >= o.x && x <= o.x + o.w && z >= o.y && z <= o.y + o.d)?.name ?? null,
      };
    },
    leave: () => {
      outside.visible = true;
      onFoot.visible = false;
    },
  });
}
