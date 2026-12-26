"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveAnnotationAction } from "@/app/_actions/documents";

type Pt = { x: number; y: number };
type Shape = { kind: "pen"; color: string; width: number; pts: Pt[] } | { kind: "arrow"; color: string; width: number; from: Pt; to: Pt } | { kind: "text"; color: string; size: number; at: Pt; text: string };
const COLORS = [
  { v: "#e5484d", n: "Rouge" },
  { v: "#f5a524", n: "Jaune" },
  { v: "#111111", n: "Noir" },
  { v: "#ffffff", n: "Blanc" },
];

function draw(c: CanvasRenderingContext2D, s: Shape) {
  c.strokeStyle = s.color;
  c.fillStyle = s.color;
  c.lineCap = "round";
  c.lineJoin = "round";
  if (s.kind === "pen") {
    c.lineWidth = s.width;
    c.beginPath();
    s.pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
    c.stroke();
  } else if (s.kind === "arrow") {
    c.lineWidth = s.width;
    const a = Math.atan2(s.to.y - s.from.y, s.to.x - s.from.x);
    const h = s.width * 4;
    c.beginPath();
    c.moveTo(s.from.x, s.from.y);
    c.lineTo(s.to.x, s.to.y);
    c.stroke();
    c.beginPath();
    c.moveTo(s.to.x, s.to.y);
    c.lineTo(s.to.x - h * Math.cos(a - 0.45), s.to.y - h * Math.sin(a - 0.45));
    c.lineTo(s.to.x - h * Math.cos(a + 0.45), s.to.y - h * Math.sin(a + 0.45));
    c.closePath();
    c.fill();
  } else {
    c.font = `600 ${s.size}px system-ui, sans-serif`;
    c.lineWidth = Math.max(2, s.size / 8);
    c.strokeStyle = s.color === "#ffffff" ? "#111111" : "#ffffff";
    c.strokeText(s.text, s.at.x, s.at.y);
    c.fillText(s.text, s.at.x, s.at.y);
  }
}

/**
 * Annotation d'une photo au doigt, à la souris ou au clavier (flèches pour viser, Entrée pour poser) : trait libre, flèche, texte.
 * Le dessin se fait à la résolution de l'image (limitée à 2400 px) ; l'originale n'est jamais modifiée.
 */
export function PhotoAnnotator({ docId, src, canReplace }: { docId: string; src: string; canReplace: boolean }) {
  const router = useRouter();
  const canvas = useRef<HTMLCanvasElement>(null);
  const img = useRef<HTMLImageElement | null>(null);
  const [shapes, setShapes] = useState<Shape[]>([]);
  const [tool, setTool] = useState<"pen" | "arrow" | "text">("arrow");
  const [color, setColor] = useState(COLORS[0].v);
  const [ready, setReady] = useState(false);
  const [replace, setReplace] = useState(false);
  const [msg, setMsg] = useState<{ text: string; error: boolean } | null>(null);
  const [pending, start] = useTransition();
  const drawing = useRef<Shape | null>(null);
  const cursor = useRef<Pt | null>(null); // viseur du clavier

  useEffect(() => {
    const i = new Image();
    i.onload = () => {
      const scale = Math.min(1, 2400 / Math.max(i.naturalWidth, i.naturalHeight));
      const cv = canvas.current!;
      cv.width = Math.round(i.naturalWidth * scale);
      cv.height = Math.round(i.naturalHeight * scale);
      img.current = i;
      setReady(true);
    };
    i.src = src;
  }, [src]);

  useEffect(() => {
    const cv = canvas.current;
    if (!ready || !cv || !img.current) return;
    const c = cv.getContext("2d")!;
    c.drawImage(img.current, 0, 0, cv.width, cv.height);
    shapes.forEach((s) => draw(c, s));
  }, [ready, shapes]);

  const unit = () => (canvas.current ? Math.max(canvas.current.width, canvas.current.height) / 250 : 4);
  const point = (e: React.PointerEvent): Pt => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * canvas.current!.width, y: ((e.clientY - r.top) / r.height) * canvas.current!.height };
  };
  const redrawWith = (extra?: Shape) => {
    const cv = canvas.current!;
    const c = cv.getContext("2d")!;
    c.drawImage(img.current!, 0, 0, cv.width, cv.height);
    [...shapes, ...(extra ? [extra] : [])].forEach((s) => draw(c, s));
  };

  function down(e: React.PointerEvent) {
    if (!ready) return;
    if (begin(point(e))) (e.target as Element).setPointerCapture(e.pointerId);
  }
  /** Pose un texte, ou commence un trait ou une flèche (renvoie alors true). */
  function begin(p: Pt) {
    if (tool === "text") {
      const text = window.prompt("Texte à ajouter")?.trim().slice(0, 120);
      if (text) setShapes((s) => [...s, { kind: "text", color, size: Math.round(unit() * 6), at: p, text }]);
      return false;
    }
    drawing.current = tool === "pen" ? { kind: "pen", color, width: unit(), pts: [p] } : { kind: "arrow", color, width: unit(), from: p, to: p };
    return true;
  }
  function moveP(e: React.PointerEvent) {
    const d = drawing.current;
    if (!d) return;
    const p = point(e);
    if (d.kind === "pen") d.pts.push(p);
    else if (d.kind === "arrow") d.to = p;
    redrawWith(d);
  }
  function up() {
    const d = drawing.current;
    drawing.current = null;
    if (d && (d.kind !== "arrow" || Math.hypot(d.to.x - d.from.x, d.to.y - d.from.y) > 4)) setShapes((s) => [...s, d]);
  }

  /** Viseur du clavier, dessiné par-dessus la photo sans faire partie de l'annotation. */
  function showCursor() {
    const cv = canvas.current!;
    const c = cv.getContext("2d")!;
    const p = cursor.current!;
    const r = unit() * 5;
    c.drawImage(img.current!, 0, 0, cv.width, cv.height);
    [...shapes, ...(drawing.current ? [drawing.current] : [])].forEach((s) => draw(c, s));
    for (const [color, width] of [["#ffffff", unit() * 1.5], ["#111111", unit() / 2]] as const) {
      c.strokeStyle = color;
      c.lineWidth = width;
      c.beginPath();
      c.moveTo(p.x - r, p.y);
      c.lineTo(p.x + r, p.y);
      c.moveTo(p.x, p.y - r);
      c.lineTo(p.x, p.y + r);
      c.stroke();
    }
  }
  function key(e: React.KeyboardEvent) {
    const cv = canvas.current;
    if (!ready || !cv) return;
    const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!dir && e.key !== "Enter" && e.key !== " " && !(e.key === "Escape" && drawing.current)) return;
    e.preventDefault();
    const p = (cursor.current ??= { x: cv.width / 2, y: cv.height / 2 });
    if (dir) {
      const step = unit() * (e.shiftKey ? 15 : 3);
      const n = { x: Math.min(cv.width, Math.max(0, p.x + dir[0] * step)), y: Math.min(cv.height, Math.max(0, p.y + dir[1] * step)) };
      cursor.current = n;
      if (drawing.current?.kind === "pen") drawing.current.pts.push(n);
      else if (drawing.current?.kind === "arrow") drawing.current.to = n;
    } else if (e.key === "Escape") drawing.current = null;
    else if (drawing.current) return up();
    else begin(p);
    showCursor();
  }

  function save() {
    // Le viseur ne doit pas figurer sur la photo enregistrée.
    if (canvas.current && shapes.length) redrawWith();
    const cv = canvas.current;
    if (!cv || !shapes.length) return;
    setMsg(null);
    cv.toBlob((blob) => {
      if (!blob) return setMsg({ text: "Image impossible à produire", error: true });
      const fd = new FormData();
      fd.set("id", docId);
      fd.set("image", new File([blob], "annotation.png", { type: "image/png" }));
      fd.set("annotations", JSON.stringify(shapes));
      if (replace) fd.set("replace", "1");
      start(async () => {
        const r = await saveAnnotationAction(fd);
        if (r?.error) setMsg({ text: r.error, error: true });
        else if (r?.id) router.push(`/documents/${r.id}`);
      });
    }, "image/png");
  }

  const btn = (active: boolean) => `press rounded-lg border px-3 py-1.5 text-sm ${active ? "border-brand bg-brand text-brand-ink" : "border-line bg-paper"}`;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label="Outils d'annotation">
        <button type="button" className={btn(tool === "arrow")} onClick={() => setTool("arrow")} aria-pressed={tool === "arrow"}>Flèche</button>
        <button type="button" className={btn(tool === "pen")} onClick={() => setTool("pen")} aria-pressed={tool === "pen"}>Trait</button>
        <button type="button" className={btn(tool === "text")} onClick={() => setTool("text")} aria-pressed={tool === "text"}>Texte</button>
        <span className="mx-1 h-6 w-px bg-line" aria-hidden />
        {COLORS.map((c) => (
          <button key={c.v} type="button" onClick={() => setColor(c.v)} aria-label={c.n} aria-pressed={color === c.v} className={`h-7 w-7 rounded-full border-2 ${color === c.v ? "border-accent" : "border-line"}`} style={{ background: c.v }} />
        ))}
        <span className="mx-1 h-6 w-px bg-line" aria-hidden />
        <button type="button" className={btn(false)} disabled={!shapes.length} onClick={() => setShapes((s) => s.slice(0, -1))}>Annuler</button>
        <button type="button" className={btn(false)} disabled={!shapes.length} onClick={() => setShapes([])}>Tout effacer</button>
      </div>
      <canvas
        ref={canvas}
        onPointerDown={down}
        onPointerMove={moveP}
        onPointerUp={up}
        onPointerCancel={up}
        onKeyDown={key}
        onFocus={(e) => e.currentTarget.matches(":focus-visible") && ready && ((cursor.current ??= { x: e.currentTarget.width / 2, y: e.currentTarget.height / 2 }), showCursor())}
        tabIndex={0}
        role="application"
        aria-label="Photo à annoter"
        aria-describedby="annotation-aide"
        className="mx-auto block h-auto w-full max-w-3xl touch-none rounded-lg border border-line"
      />
      <p id="annotation-aide" className="text-xs text-muted">Au clavier : flèches pour viser (Maj pour aller plus vite), Entrée pour commencer puis pour terminer, Échap pour abandonner.</p>
      {!ready && <p className="text-sm text-muted">Chargement de la photo…</p>}
      {canReplace && (
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} /> Remplacer la photo originale par la version annotée</label>
      )}
      {msg && <p role="alert" className="text-sm text-danger">{msg.text}</p>}
      <button type="button" onClick={save} disabled={!shapes.length || pending} className="press rounded-lg bg-brand px-4 py-2 text-sm font-medium text-brand-ink disabled:opacity-50">
        {pending ? "Enregistrement…" : "Enregistrer la version annotée"}
      </button>
    </div>
  );
}
