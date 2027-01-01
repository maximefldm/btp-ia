"use client";
import { useCallback, useEffect, useState } from "react";
import type { Eye } from "./scene-file";
import { RenderPlayer } from "./render-player";
import type { DrawingData } from "@/lib/drawing";
import { RENDERS, type RenderKind, type RenderView } from "@/lib/renders";
import { deleteRenderAction, listRendersAction, shareRenderAction, startRenderAction } from "@/app/_actions/trades";

const button = "press rounded-md border border-line bg-paper px-3 py-1.5 text-sm disabled:opacity-40";
const active = (r: RenderView) => r.status === "queued" || r.status === "running";
const MAIN: Record<RenderKind, string> = { photo: "image.jpg", visit: "", film: "film.mp4" };
const ABOUT: Record<RenderKind, string> = { photo: "La vue affichée, en photo", visit: "Chaque pièce, à regarder tout autour", film: "Toute la maison, pièce après pièce" };

/** Demander une image, une visite 360° ou un film, suivre le calcul, voir et envoyer le résultat. */
export function RenderPanel({ data, eye, drawingId, name, evening, level }: { /** Niveau regardé, ou null pour la maison entière. */ level: number | null; evening: boolean; data: DrawingData; eye: () => Eye | null; drawingId: string; name: string }) {
  const [list, setList] = useState<RenderView[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<RenderView | null>(null);
  const [link, setLink] = useState<{ id: string; url: string } | null>(null);
  const load = useCallback(() => listRendersAction(drawingId).then(setList).catch(() => setList((l) => l ?? [])), [drawingId]);
  const waiting = !!list?.some(active);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(load, 15_000);
    return () => clearInterval(t);
  }, [waiting, load]);

  const act = async (fn: () => Promise<{ error?: string }>) => {
    setBusy(true);
    setError(null);
    try {
      const r = await fn();
      if (r.error) setError(r.error);
      await load();
    } catch (e) {
      console.error("[rendus]", e);
      setError("Demande impossible : vérifiez la connexion, puis réessayez.");
    }
    setBusy(false);
  };
  const ask = (kind: RenderKind) => act(async () => {
    const { file, stops } = await (await import("./scene-file")).sceneFile(data, kind, eye(), evening, level);
    const fd = new FormData();
    fd.set("scene", file, "scene.gz");
    fd.set("stops", JSON.stringify(kind === "visit" ? stops : []));
    fd.set("kind", kind);
    fd.set("drawingId", drawingId);
    return startRenderAction(fd);
  });
  const share = (r: RenderView) => act(async () => {
    const out = await shareRenderAction(r.id);
    if (out.url) {
      setLink({ id: r.id, url: out.url });
      await navigator.clipboard?.writeText(out.url).catch(() => {});
    }
    return out;
  });

  return (
    <div className="order-last flex w-full justify-end"><div className="max-h-[52vh] w-80 max-w-full space-y-3 overflow-y-auto rounded-lg border border-line bg-paper p-3 text-left text-sm">
      <div className="grid gap-1.5">
        {(Object.keys(RENDERS) as RenderKind[]).map((k) => (
          <button key={k} type="button" disabled={busy} onClick={() => ask(k)} className={`${button} text-left`}>
            <span className="flex justify-between gap-2 font-medium"><span>{RENDERS[k].label}</span><span className="font-normal text-muted">{RENDERS[k].minutes} min environ</span></span>
            <span className="block text-xs text-ink-2">{ABOUT[k]}</span>
          </button>
        ))}
      </div>
      <p className="text-xs text-ink-2">{evening ? "Calcul en lumière du soir, lampes allumées." : "Calcul en lumière du jour. Choisissez « Soir » pour allumer les lampes."}</p>
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
      {!!list?.length && (
        <ul className="divide-y divide-line border-t border-line">
          {list.map((r) => (
            <li key={r.id} className="space-y-1 py-2">
              <p className="flex justify-between gap-2"><span className="font-medium">{RENDERS[r.kind].label}</span><span className="text-xs text-muted">{new Date(r.createdAt).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span></p>
              {active(r) && <p role="status" className="text-xs text-ink-2">Calcul en cours. Vous pouvez fermer la page, une notification vous préviendra.</p>}
              {r.status === "failed" && <p className="text-xs text-danger">Le calcul a échoué.</p>}
              <div className="flex flex-wrap gap-3 text-xs">
                {r.status === "done" && <><button type="button" className="font-medium text-accent hover:underline" onClick={() => setOpen(r)}>Voir</button><button type="button" disabled={busy} className="hover:underline" onClick={() => share(r)}>Lien pour le client</button></>}
                {r.status === "done" && MAIN[r.kind] && <a href={`/api/renders/${r.id}/${MAIN[r.kind]}`} download={`${name} - ${RENDERS[r.kind].label}.${MAIN[r.kind].split(".")[1]}`} className="hover:underline">Télécharger</a>}
                {!active(r) && <button type="button" disabled={busy} className="text-muted hover:underline" onClick={() => act(() => deleteRenderAction(r.id))}>Supprimer</button>}
              </div>
              {link?.id === r.id && <label className="block text-xs text-ink-2">Lien copié. Il ouvre la page sans compte.<input readOnly value={link.url} onFocus={(e) => e.currentTarget.select()} className="mt-1 w-full rounded-md border border-line bg-paper px-2 py-1" /></label>}
            </li>
          ))}
        </ul>
      )}
      {open && (
        <div role="dialog" aria-modal="true" aria-label={RENDERS[open.kind].label} className="fixed inset-0 z-50 overflow-y-auto bg-paper p-4 pt-[calc(1rem+var(--safe-top))]" onKeyDown={(e) => e.key === "Escape" && setOpen(null)}>
          <div className="mx-auto max-w-6xl space-y-3">
            <div className="flex items-center justify-between gap-3"><h2 className="text-lg font-semibold">{RENDERS[open.kind].label}</h2><button type="button" autoFocus className={button} onClick={() => setOpen(null)}>Fermer</button></div>
            <RenderPlayer kind={open.kind} files={open.files} stops={open.stops} base={`/api/renders/${open.id}`} />
          </div>
        </div>
      )}
    </div></div>
  );
}
