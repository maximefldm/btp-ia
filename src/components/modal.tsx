"use client";
import { useRef } from "react";
import { X } from "lucide-react";

/** Bouton qui ouvre un panneau par-dessus la page : on ne change pas d'écran. Un bouton marqué `data-close` le referme. */
export function Modal({ label, title, className, children }: { label: React.ReactNode; title: string; className?: string; children: React.ReactNode }) {
  const box = useRef<HTMLDialogElement>(null);
  const close = () => box.current?.close();
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => box.current?.showModal()} className={className ?? "press inline-flex items-center justify-center gap-1.5 rounded-lg border border-line-2 bg-paper px-3.5 py-2 text-sm font-medium hover:bg-soft"}>{label}</button>
      <dialog ref={box} aria-label={title} onClick={(e) => (e.target === e.currentTarget || (e.target as Element).closest("[data-close]")) && close()} className="m-auto max-h-[calc(100dvh-2rem)] w-[min(30rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl border border-line-2 bg-paper p-0 text-left text-ink backdrop:bg-black/60">
        <div className="p-5">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">{title}</h2>
            <button type="button" onClick={close} aria-label="Fermer" className="press flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-soft"><X size={18} aria-hidden /></button>
          </div>
          {children}
        </div>
      </dialog>
    </>
  );
}
