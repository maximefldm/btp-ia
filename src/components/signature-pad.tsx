"use client";
import { useRef, useState } from "react";

const W = 900, H = 300;

/** Signature au doigt, au stylet ou à la souris, envoyée en PNG transparent. Le nom tapé la remplace pour qui ne peut pas dessiner. */
export function SignaturePad() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const last = useRef<{ x: number; y: number; mx: number; my: number } | null>(null);
  const [typed, setTyped] = useState(false);
  const [drawn, setDrawn] = useState(false);

  const at = (e: { clientX: number; clientY: number }) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  };
  function stroke(p: { x: number; y: number }) {
    const c = canvas.current!.getContext("2d")!, l = last.current!;
    const mx = (l.x + p.x) / 2, my = (l.y + p.y) / 2;
    c.lineWidth = 6;
    c.lineCap = c.lineJoin = "round";
    c.strokeStyle = "#10182c";
    c.beginPath();
    c.moveTo(l.mx, l.my);
    c.quadraticCurveTo(l.x, l.y, mx, my);
    c.stroke();
    last.current = { ...p, mx, my };
  }
  function clear() {
    canvas.current?.getContext("2d")!.clearRect(0, 0, W, H);
    if (field.current) field.current.value = "";
    setDrawn(false);
  }
  function end() {
    if (!last.current) return;
    last.current = null;
    field.current!.value = canvas.current!.toDataURL("image/png");
    setDrawn(true);
  }
  return (
    <div>
      {typed ? (
        <p className="rounded-lg border border-line-2 px-3 py-2.5 text-sm">Votre nom, écrit ci-dessus, vaudra signature.</p>
      ) : (
        <>
          <div className="mb-1 flex items-center justify-between gap-3 text-xs font-medium text-ink-2">
            <span id="signature-label">Votre signature</span>
            {drawn && <button type="button" onClick={clear} className="py-1 text-accent underline">Effacer</button>}
          </div>
          <div className="relative overflow-hidden rounded-lg border border-line bg-white">
            <canvas
              ref={canvas}
              width={W}
              height={H}
              role="img"
              aria-labelledby="signature-label"
              className="block aspect-[3/1] w-full cursor-crosshair touch-none select-none"
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                const p = at(e);
                last.current = { ...p, mx: p.x, my: p.y };
                stroke(p);
              }}
              onPointerMove={(e) => {
                if (!last.current) return;
                const all = e.nativeEvent.getCoalescedEvents?.() ?? [];
                for (const m of all.length ? all : [e]) stroke(at(m));
              }}
              onPointerUp={end}
              onPointerCancel={end}
            />
            {!drawn && <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-2 text-center text-xs text-[#5a6478]">Signez ici, au doigt ou à la souris</span>}
          </div>
          <input ref={field} type="hidden" name="drawing" />
        </>
      )}
      <label className="mt-2 flex items-center gap-2 text-sm">
        <input type="checkbox" name="typed" value="1" checked={typed} onChange={(e) => { setTyped(e.target.checked); setDrawn(false); }} />
        Je ne peux pas dessiner : mon nom suffit
      </label>
    </div>
  );
}
