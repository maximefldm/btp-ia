"use client";
import { useMemo, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import clsx from "clsx";
import { ChevronsLeftRight, UserRound, X } from "lucide-react";
import type { MediaItem } from "@/server/services/media";
import { showToClientAction } from "@/app/_actions/photos";
import { useOverlay } from "./overlay";

const short = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Paris" });

/** Avant et après : la même vue à deux dates, un curseur découvre l'une sous l'autre. */
export function BeforeAfter({ photos, startId, canShare, onClose, onChanged }: { photos: MediaItem[]; startId?: string; canShare: boolean; onClose: () => void; onChanged: () => void }) {
  // Du plus ancien au plus récent, le même endroit d'abord quand on part d'une photo.
  const list = useMemo(() => {
    const from = photos.find((p) => p.id === startId), same = from?.zoneId ? photos.filter((p) => p.zoneId === from.zoneId) : photos;
    return (same.length > 1 ? same : photos).toSorted((a, b) => a.at.localeCompare(b.at));
  }, [photos, startId]);
  const [pair, setPair] = useState<[string, string]>(() => {
    const newest = list.at(-1)!.id, oldest = list[0].id;
    return startId && startId !== newest ? [startId, newest] : [oldest, newest];
  });
  const [slot, setSlot] = useState<0 | 1>(0);
  const [cut, setCut] = useState(50);
  const [note, setNote] = useState<string | null>(null);
  const [busy, go] = useTransition();
  useOverlay(onClose);
  const [a, b] = pair.map((id) => list.find((p) => p.id === id) ?? list[0]);
  const shared = a.visibility === "client" && b.visibility === "client";
  const src = (id: string) => `/api/documents/${id}?size=view`;
  return createPortal(
    <div data-camera role="dialog" aria-modal="true" aria-label="Avant et après" className="fixed inset-0 z-[55] flex flex-col bg-black text-white">
      <header className="flex items-center gap-3 px-3 pb-2 pt-[calc(0.5rem+var(--safe-top))]">
        <button type="button" onClick={onClose} aria-label="Fermer" className="press flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/12"><X size={22} /></button>
        <h2 className="flex-1 text-center text-[17px] font-semibold">Avant et après</h2>
        <span className="w-11" aria-hidden />
      </header>
      <div className="flex min-h-0 flex-1 items-center justify-center px-2">
        <div className="relative h-full w-full max-w-5xl overflow-hidden rounded-2xl">
          {/* eslint-disable-next-line @next/next/no-img-element -- photo privée */}
          <img src={src(b.id)} alt={`Après, ${short(b.at)}`} draggable={false} className="absolute inset-0 h-full w-full object-contain" />
          {/* eslint-disable-next-line @next/next/no-img-element -- photo privée */}
          <img src={src(a.id)} alt={`Avant, ${short(a.at)}`} draggable={false} className="absolute inset-0 h-full w-full object-contain" style={{ clipPath: `inset(0 ${100 - cut}% 0 0)` }} />
          <span aria-hidden className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-white" style={{ left: `${cut}%` }}><span className="absolute left-1/2 top-1/2 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white text-black"><ChevronsLeftRight size={20} /></span></span>
          <span className="pointer-events-none absolute left-3 top-3 rounded-full bg-black/60 px-3 py-1.5 text-[13px] font-semibold">Avant · {short(a.at)}</span>
          <span className="pointer-events-none absolute right-3 top-3 rounded-full bg-black/60 px-3 py-1.5 text-[13px] font-semibold">Après · {short(b.at)}</span>
          <input type="range" min={0} max={100} value={cut} onChange={(e) => setCut(Number(e.target.value))} aria-label="Déplacer la limite entre avant et après" className="absolute inset-0 h-full w-full cursor-ew-resize touch-pan-y opacity-0 focus-visible:opacity-100" />
        </div>
      </div>
      <div className="space-y-3 px-4 pb-[calc(1rem+var(--safe-bottom))] pt-3">
        {note && <p role="status" className="text-center text-sm font-medium">{note}</p>}
        <div role="group" aria-label="Photo à choisir" className="mx-auto flex max-w-xs rounded-full bg-white/12 p-1">
          {["Avant", "Après"].map((l, i) => <button key={l} type="button" aria-pressed={slot === i} onClick={() => setSlot(i as 0 | 1)} className="press min-h-9 flex-1 rounded-full text-[15px] font-semibold text-white/70 aria-pressed:bg-white aria-pressed:text-black">{l}</button>)}
        </div>
        <ul aria-label="Choisir une photo" className="flex gap-1.5 overflow-x-auto pb-1">
          {list.map((p) => (
            <li key={p.id} className="shrink-0"><button type="button" aria-pressed={pair[slot] === p.id} aria-label={`Photo du ${short(p.at)}`} onClick={() => setPair(slot ? [pair[0], p.id] : [p.id, pair[1]])} className={clsx("press block overflow-hidden rounded-lg border-2", pair[slot] === p.id ? "border-white" : "border-transparent opacity-70")}>
              {/* eslint-disable-next-line @next/next/no-img-element -- miniature privée */}
              <img src={`/api/documents/${p.id}?size=thumb`} alt="" loading="lazy" className="h-14 w-14 object-cover" />
            </button></li>
          ))}
        </ul>
        {canShare && <button type="button" disabled={busy || shared} onClick={() => go(async () => { const r = await showToClientAction([...new Set(pair)], true); setNote(r?.error ?? "Les deux photos sont dans l'espace du client."); onChanged(); })} className="press mx-auto flex min-h-12 w-full max-w-md items-center justify-center gap-2 rounded-xl bg-brand text-[15px] font-semibold text-brand-ink disabled:opacity-60"><UserRound size={18} aria-hidden />{shared ? "Déjà dans l'espace du client" : "Envoyer au client"}</button>}
      </div>
    </div>,
    document.body,
  );
}
