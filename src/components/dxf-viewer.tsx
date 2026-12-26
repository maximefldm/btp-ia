"use client";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { DXF_UNITS, dxfText, flattenDxf, type DxfPlan } from "@/lib/dxf";
import { planTo3dAction } from "@/app/_actions/trades";
import { fileBytes, paint } from "./to-takeoff";

type View = { /** Pixels par unité du dessin. */ scale: number; x: number; y: number };
type Pt = { x: number; y: number };
const button = "press rounded-md border border-line bg-paper px-3 py-1.5 text-sm disabled:opacity-50";
const n2 = (n: number) => n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** `x`, `y` : point du dessin placé au coin haut gauche. */
function render(c: CanvasRenderingContext2D, plan: DxfPlan, view: View, width: number, height: number, hidden: Set<string>, thin = 1) {
  c.fillStyle = "#ffffff";
  c.fillRect(0, 0, width, height);
  c.lineWidth = thin;
  c.lineJoin = "round";
  let color = "";
  const px = (x: number) => (x - view.x) * view.scale, py = (y: number) => (view.y - y) * view.scale;
  const flush = () => { if (color) c.stroke(); };
  for (const p of plan.paths) {
    if (hidden.has(p.layer)) continue;
    if (p.color !== color || p.fill) {
      flush();
      c.strokeStyle = c.fillStyle = p.color;
      color = p.color;
      c.beginPath();
    }
    c.moveTo(px(p.points[0]), py(p.points[1]));
    for (let i = 2; i < p.points.length; i += 2) c.lineTo(px(p.points[i]), py(p.points[i + 1]));
    if (p.fill) {
      c.fill();
      c.beginPath();
    }
  }
  flush();
  for (const t of plan.texts) {
    const size = t.height * view.scale * 1.35, x = px(t.x), y = py(t.y);
    if (hidden.has(t.layer) || size < 3 || size > 2000 || x < -width || y < -height || x > 2 * width || y > 2 * height) continue;
    c.save();
    c.translate(x, y);
    c.rotate(-t.angle);
    c.font = `${size}px sans-serif`;
    c.textAlign = t.align;
    c.textBaseline = t.base;
    c.fillStyle = t.color;
    c.fillText(t.text, 0, 0);
    c.restore();
  }
}

/** Plan DXF : déplacement, zoom, calques, mesure accrochée aux points du dessin, et passage en 3D. */
export function DxfViewer({ documentId, name, can3d }: { documentId: string; name: string; can3d: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<View | null>(null);
  const [plan, setPlan] = useState<DxfPlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [unit, setUnit] = useState(1);
  const [measuring, setMeasuring] = useState(false);
  const [marks, setMarks] = useState<Pt[]>([]);
  const [pending, start] = useTransition();
  const router = useRouter();

  useEffect(() => {
    let stop = false;
    (async () => {
      try {
        const [{ default: Parser }, bytes] = await Promise.all([import("dxf-parser"), fileBytes(documentId)]);
        await paint();
        if (stop) return;
        const dxf = new Parser().parseSync(dxfText(bytes)), flat = dxf && flattenDxf(dxf);
        if (!flat || (!flat.paths.length && !flat.texts.length)) return setError("Ce fichier DXF ne contient aucun trait à afficher.");
        setUnit(flat.unit);
        setPlan(flat);
      } catch (e) {
        console.error("[dxf]", e);
        if (!stop) setError("Ce plan ne s'ouvre pas. Demandez un export DXF 2013 ou un PDF.");
      }
    })();
    return () => { stop = true; };
  }, [documentId]);

  const draw = useCallback(() => {
    const el = canvas.current, c = el?.getContext("2d");
    if (!el || !c || !plan || !el.clientWidth) return;
    const [w, h] = [el.clientWidth, el.clientHeight], dpr = Math.min(devicePixelRatio, 2);
    if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
      el.width = Math.round(w * dpr);
      el.height = Math.round(h * dpr);
    }
    const { box } = plan;
    if (!view.current) {
      const scale = Math.min(w / (box.x1 - box.x0), h / (box.y1 - box.y0)) * 0.94;
      view.current = { scale, x: (box.x0 + box.x1) / 2 - w / 2 / scale, y: (box.y0 + box.y1) / 2 + h / 2 / scale };
    }
    const v = view.current;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    render(c, plan, v, w, h, hidden);
    if (marks.length) {
      const p = marks.map((m) => ({ x: (m.x - v.x) * v.scale, y: (v.y - m.y) * v.scale }));
      c.strokeStyle = c.fillStyle = "#b91c1c";
      c.lineWidth = 2;
      c.beginPath();
      p.forEach((q, i) => (i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y)));
      c.stroke();
      for (const q of p) c.fillRect(q.x - 3.5, q.y - 3.5, 7, 7);
    }
  }, [plan, hidden, marks]);

  const zoom = useCallback((k: number, x?: number, y?: number) => {
    const el = canvas.current, v = view.current;
    if (!el || !v) return;
    const [cx, cy] = [x ?? el.clientWidth / 2, y ?? el.clientHeight / 2], scale = v.scale * k;
    view.current = { scale, x: v.x + cx / v.scale - cx / scale, y: v.y - cy / v.scale + cy / scale };
    draw();
  }, [draw]);

  useEffect(() => {
    const el = canvas.current;
    if (!el || !plan) return;
    draw();
    const size = new ResizeObserver(() => draw());
    size.observe(el);
    // React pose « wheel » en mode passif : la page défilerait en même temps.
    const wheel = (e: WheelEvent) => { e.preventDefault(); zoom(Math.exp(-e.deltaY * 0.0015), e.offsetX, e.offsetY); };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => { size.disconnect(); el.removeEventListener("wheel", wheel); };
  }, [draw, zoom, plan]);

  const fingers = useRef(new Map<number, Pt>());
  const moved = useRef(0);
  const spot = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const mark = (p: Pt) => {
    const v = view.current;
    if (!v || !plan) return;
    let best: Pt = { x: v.x + p.x / v.scale, y: v.y - p.y / v.scale }, near = 14 / v.scale;
    const free = best;
    for (const l of plan.paths) if (!hidden.has(l.layer)) for (let i = 0; i < l.points.length; i += 2) {
      const d = Math.hypot(l.points[i] - free.x, l.points[i + 1] - free.y);
      if (d < near) { near = d; best = { x: l.points[i], y: l.points[i + 1] }; }
    }
    setMarks((m) => (m.length === 1 ? [m[0], best] : [best]));
  };

  const to3d = () => start(async () => {
    if (!plan) return;
    setError(null);
    const { box } = plan, [w, h] = [box.x1 - box.x0, box.y1 - box.y0], scale = 2200 / Math.max(w, h), margin = 40;
    const c = document.createElement("canvas");
    c.width = Math.round(w * scale) + 2 * margin;
    c.height = Math.round(h * scale) + 2 * margin;
    render(c.getContext("2d")!, plan, { scale, x: box.x0 - margin / scale, y: box.y1 + margin / scale }, c.width, c.height, hidden, 2);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/png"));
    if (!blob) return setError("Image du plan impossible à préparer.");
    const fd = new FormData();
    fd.set("documentId", documentId);
    fd.set("picture", new File([blob], "plan.png", { type: "image/png" }));
    fd.set("metresPerPixel", String(unit / scale));
    const r = await planTo3dAction(null, fd);
    if (r?.error) setError(r.error);
    else router.refresh();
  });

  if (!plan) return <p role={error ? "alert" : "status"} className={clsx("text-sm", error ? "text-danger" : "text-muted")}>{error ?? "Chargement du plan…"}</p>;
  const { box } = plan, length = marks.length === 2 ? Math.hypot(marks[1].x - marks[0].x, marks[1].y - marks[0].y) * unit : null;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={button} aria-label="Zoomer" onClick={() => zoom(1.4)}>+</button>
        <button type="button" className={button} aria-label="Dézoomer" onClick={() => zoom(1 / 1.4)}>−</button>
        <button type="button" className={button} onClick={() => { view.current = null; draw(); }}>Tout voir</button>
        <button type="button" aria-pressed={measuring} className={clsx(button, measuring && "border-accent text-accent")} onClick={() => { setMeasuring(!measuring); setMarks([]); }}>Mesurer</button>
        <label className="flex items-center gap-1.5 text-sm">Dessin en<select className="rounded-md border border-line bg-paper px-2 py-1.5 text-sm" value={unit} onChange={(e) => setUnit(Number(e.target.value))}>{DXF_UNITS.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}</select></label>
        {can3d && <button type="button" onClick={to3d} disabled={pending} aria-busy={pending} className="press rounded-md bg-brand px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">{pending ? "Lecture du plan, une à deux minutes…" : "Passer en 3D avec l'IA"}</button>}
      </div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {measuring && <p role="status" className="text-sm text-accent">{length != null ? `Distance : ${n2(length)} m. Touchez un autre point pour recommencer.` : marks.length ? "Touchez le deuxième point." : "Touchez le premier point du plan."}</p>}
      <canvas
        ref={canvas}
        role="img"
        aria-label={`Plan ${name}`}
        className={clsx("h-[70vh] w-full touch-none rounded-lg border border-line bg-white", measuring ? "cursor-crosshair" : "cursor-grab")}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          if (!fingers.current.size) moved.current = 0;
          fingers.current.set(e.pointerId, spot(e));
        }}
        onPointerMove={(e) => {
          const old = fingers.current.get(e.pointerId), v = view.current;
          if (!old || !v) return;
          const p = spot(e), other = [...fingers.current].find(([id]) => id !== e.pointerId)?.[1];
          moved.current += Math.hypot(p.x - old.x, p.y - old.y);
          fingers.current.set(e.pointerId, p);
          if (other) {
            const k = Math.hypot(p.x - other.x, p.y - other.y) / Math.max(1, Math.hypot(old.x - other.x, old.y - other.y));
            zoom(k, (p.x + other.x) / 2, (p.y + other.y) / 2);
          } else if (moved.current > 5) {
            view.current = { ...v, x: v.x - (p.x - old.x) / v.scale, y: v.y + (p.y - old.y) / v.scale };
            draw();
          }
        }}
        onPointerUp={(e) => {
          if (measuring && fingers.current.size === 1 && moved.current <= 5) mark(spot(e));
          fingers.current.delete(e.pointerId);
        }}
        onPointerCancel={(e) => fingers.current.delete(e.pointerId)}
      />
      <p className="text-xs text-muted">Dessin de {n2((box.x1 - box.x0) * unit)} m sur {n2((box.y1 - box.y0) * unit)} m.{!plan.unitKnown && " L'unité n'est pas écrite dans le fichier : vérifiez-la avec une cote connue."}{plan.cut && " Fichier très lourd : une partie n'est pas affichée."} Les hachures ne sont pas affichées.</p>
      <details className="text-sm">
        <summary className="cursor-pointer font-medium">Calques ({plan.layers.length})</summary>
        <div className="mt-2 flex gap-3 text-xs"><button type="button" className="text-accent hover:underline" onClick={() => setHidden(new Set())}>Tout afficher</button><button type="button" className="text-accent hover:underline" onClick={() => setHidden(new Set(plan.layers))}>Tout masquer</button></div>
        <ul className="mt-2 grid max-h-60 gap-1 overflow-y-auto sm:grid-cols-2">
          {plan.layers.map((l) => (
            <li key={l}><label className="flex items-center gap-2"><input type="checkbox" checked={!hidden.has(l)} onChange={(e) => setHidden((h) => { const n = new Set(h); if (e.target.checked) n.delete(l); else n.add(l); return n; })} /><span className="truncate">{l}</span></label></li>
          ))}
        </ul>
      </details>
    </div>
  );
}
