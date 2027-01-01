"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import clsx from "clsx";
import { placeDefectAction } from "@/app/_actions/trades";

type Pin = { id: string; n: number; title: string; status: string; planId: string | null; page: number | null; x: number | null; y: number | null };
type Plan = { id: string; name: string; pdf: boolean };
const COLOR: Record<string, string> = { suggested: "bg-brand", open: "bg-danger-fill", fixed: "bg-[#8f4d00]", verified: "bg-ok-fill" };

/** Défauts sur le plan : choisir un défaut dans la liste, puis toucher le plan à l'endroit voulu (flèches et Entrée au clavier). */
export function PlanMap({ plans, pins, canPlace }: { plans: Plan[]; pins: Pin[]; canPlace: boolean }) {
  const [planId, setPlanId] = useState(pins.find((p) => plans.some((x) => x.id === p.planId))?.planId ?? plans[0].id);
  const plan = plans.find((p) => p.id === planId) ?? plans[0];
  const [page, setPage] = useState(() => pins.find((p) => p.planId === planId)?.page ?? 1);
  const [pages, setPages] = useState(1);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [picked, setPicked] = useState("");
  const [aim, setAim] = useState({ x: 0.5, y: 0.5 });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let stop = false;
    let close: (() => void) | undefined;
    (async () => {
      const cv = canvas.current!;
      const url = `/api/documents/${plan.id}`;
      if (plan.pdf) {
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
        const task = pdfjs.getDocument({ url });
        close = () => void task.destroy();
        const pdf = await task.promise;
        const p = await pdf.getPage(Math.min(page, pdf.numPages));
        if (stop) return;
        const base = p.getViewport({ scale: 1 });
        const viewport = p.getViewport({ scale: 2000 / Math.max(base.width, base.height) });
        cv.width = viewport.width;
        cv.height = viewport.height;
        await p.render({ canvas: cv, viewport }).promise;
        if (!stop) setPages(pdf.numPages);
      } else {
        const img = new Image();
        img.src = url;
        await img.decode();
        if (stop) return;
        const scale = Math.min(1, 2000 / Math.max(img.naturalWidth, img.naturalHeight));
        cv.width = Math.round(img.naturalWidth * scale);
        cv.height = Math.round(img.naturalHeight * scale);
        cv.getContext("2d")!.drawImage(img, 0, 0, cv.width, cv.height);
        setPages(1);
      }
      if (!stop) setState("ready");
    })().catch((e) => {
      console.error("[plan]", e);
      if (!stop) setState("error");
    });
    return () => {
      stop = true;
      close?.();
    };
  }, [plan.id, plan.pdf, page]);

  const show = (id: string, p: number) => {
    if (id === plan.id && p === page) return;
    setState("loading");
    setPlanId(id);
    setPage(p);
  };
  const save = (fields: Record<string, string>) =>
    start(async () => {
      const fd = new FormData();
      Object.entries(fields).forEach(([k, v]) => fd.set(k, v));
      const res = await placeDefectAction(null, fd);
      setError(res?.error ?? null);
      if (!res?.error) setPicked("");
    });
  const place = (x: number, y: number) => picked && save({ id: picked, planId: plan.id, page: String(page), x: String(x), y: String(y) });
  const clamp = (n: number) => Math.min(1, Math.max(0, n));
  const here = pins.filter((p) => p.planId === plan.id && (p.page ?? 1) === page && p.x != null && p.y != null);
  const other = (p: Pin) => (p.planId ? (p.planId === plan.id ? `page ${p.page ?? 1}` : (plans.find((x) => x.id === p.planId)?.name ?? "autre plan")) : "pas placé");

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        {plans.length > 1 ? (
          <select aria-label="Plan" value={plan.id} onChange={(e) => show(e.target.value, 1)} className="min-w-0 max-w-full rounded-md border border-line px-2 py-1.5">
            {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        ) : <span className="font-medium">{plan.name}</span>}
        {pages > 1 && (
          <span className="flex items-center gap-1">
            <button type="button" disabled={page <= 1} onClick={() => show(plan.id, page - 1)} aria-label="Page précédente" className="press rounded-md border border-line px-2 py-1 disabled:opacity-40">←</button>
            <span className="tabular-nums">{page} / {pages}</span>
            <button type="button" disabled={page >= pages} onClick={() => show(plan.id, page + 1)} aria-label="Page suivante" className="press rounded-md border border-line px-2 py-1 disabled:opacity-40">→</button>
          </span>
        )}
        {canPlace && pins.length > 0 && (
          <select aria-label="Défaut à placer" value={picked} disabled={pending} onChange={(e) => setPicked(e.target.value)} className="min-w-0 max-w-full rounded-md border border-line px-2 py-1.5">
            <option value="">Placer un défaut…</option>
            {pins.map((p) => <option key={p.id} value={p.id}>{p.n}. {p.title} ({other(p)})</option>)}
          </select>
        )}
        {picked && pins.find((p) => p.id === picked)?.planId && <button type="button" disabled={pending} onClick={() => save({ id: picked })} className="press rounded-md border border-line px-2.5 py-1 text-xs">Retirer du plan</button>}
      </div>
      {picked && <p role="status" className="mb-2 text-sm text-accent">Touchez le plan à l&apos;endroit du défaut.</p>}
      {error && <p role="alert" className="mb-2 text-sm text-danger">{error}</p>}
      {state === "error" && <p className="text-sm text-danger">Ce plan ne s&apos;affiche pas. Le fichier est peut-être abîmé ou protégé.</p>}
      <div className={clsx("overflow-auto rounded-lg border border-line bg-soft", state === "error" && "hidden")}>
        <div
          className={clsx("relative min-w-[560px]", picked && "cursor-crosshair")}
          tabIndex={picked ? 0 : undefined}
          role={picked ? "application" : undefined}
          aria-label={picked ? "Plan : flèches pour viser, Entrée pour placer" : undefined}
          onClick={(e) => {
            if (!picked || pending || state !== "ready") return;
            const r = e.currentTarget.getBoundingClientRect();
            place(clamp((e.clientX - r.left) / r.width), clamp((e.clientY - r.top) / r.height));
          }}
          onKeyDown={(e) => {
            const move = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, -0.02], ArrowDown: [0, 0.02] }[e.key];
            if (!picked || pending || state !== "ready" || (!move && e.key !== "Enter")) return;
            e.preventDefault();
            if (move) setAim((a) => ({ x: clamp(a.x + move[0]), y: clamp(a.y + move[1]) }));
            else place(aim.x, aim.y);
          }}
        >
          <canvas ref={canvas} role="img" aria-label={`Plan ${plan.name}, page ${page}`} className="block h-auto w-full" />
          {state === "loading" && <p className="absolute inset-0 flex items-center justify-center bg-soft text-sm text-muted">Chargement du plan…</p>}
          {state === "ready" && here.map((p) => (
            <a key={p.id} href={`#defaut-${p.id}`} title={p.title} aria-label={`Défaut ${p.n} : ${p.title}`} onClick={(e) => picked && e.preventDefault()} className={clsx("absolute flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white text-xs font-semibold text-white shadow", COLOR[p.status] ?? "bg-brand")} style={{ left: `${p.x! * 100}%`, top: `${p.y! * 100}%` }}>{p.n}</a>
          ))}
          {picked && state === "ready" && <span aria-hidden className="pointer-events-none absolute hidden h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-accent [div:focus-visible>&]:block" style={{ left: `${aim.x * 100}%`, top: `${aim.y * 100}%` }} />}
        </div>
      </div>
      <p className="mt-2 text-xs text-muted">Rouge : à reprendre. Orange : à vérifier. Vert : vérifié. Bleu : à confirmer.</p>
    </div>
  );
}
