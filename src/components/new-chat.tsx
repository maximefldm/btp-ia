"use client";
import { useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import clsx from "clsx";

/** Bouton « + » : écrire à quelqu'un, former un groupe, ou ouvrir un sujet à certains rôles. */
export function NewChat({ people, topic }: { people: React.ReactNode; topic: React.ReactNode }) {
  const box = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState(people ? "people" : "topic");
  return (
    <>
      <button type="button" onClick={() => box.current?.showModal()} aria-haspopup="dialog" aria-label="Nouvelle conversation" title="Nouvelle conversation" className="press flex h-10 w-10 items-center justify-center rounded-full brand-fill"><Plus size={20} aria-hidden /></button>
      <dialog ref={box} aria-label="Nouvelle conversation" onClick={(e) => e.target === e.currentTarget && box.current?.close()} className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-2xl border border-line-2 bg-paper p-0 text-ink backdrop:bg-black/60">
        <div className="p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-semibold">Nouvelle conversation</h2>
            <button type="button" onClick={() => box.current?.close()} aria-label="Fermer" className="press flex h-9 w-9 items-center justify-center rounded-full bg-soft"><X size={18} aria-hidden /></button>
          </div>
          {people && (
            <div className="mb-4 grid grid-cols-2 gap-1 rounded-full bg-soft p-1 text-sm">
              {[["people", "Des personnes"], ["topic", "Un sujet"]].map(([k, label]) => <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)} className={clsx("rounded-full py-1.5 font-medium", tab === k ? "bg-brand text-brand-ink" : "text-ink-2")}>{label}</button>)}
            </div>
          )}
          <div hidden={tab !== "people"}>{people}</div>
          <div hidden={tab !== "topic"}>{topic}</div>
        </div>
      </dialog>
    </>
  );
}
