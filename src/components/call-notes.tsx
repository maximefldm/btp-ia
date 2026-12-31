"use client";
import clsx from "clsx";
import { useEffect, useRef } from "react";
import type { CallView } from "@/lib/call-session";
import type { NoteMove } from "@/lib/call-notes";

export interface NotesOffer { /** La personne peut proposer. Accepter ou refuser reste ouvert à tous. */ ask: boolean; /** Prestataires qui reçoivent la voix, puis le texte. */ to: string }

const btn = "press min-h-12 flex-1 rounded-xl px-4 text-[15px] font-semibold";

/** Accord avant d'écrire l'appel. « Non » vient en premier, à égalité : refuser est aussi simple qu'accepter. */
export function NotesConsent({ name, offer, mine, onMove, onCancel }: { name: string; offer: NotesOffer; mine: boolean; onMove: (m: NoteMove) => void; onCancel: () => void }) {
  return (
    <div role="group" aria-label="Écrire cet appel" className="mx-auto mb-5 max-w-md rounded-2xl bg-white p-4 text-left text-black shadow-xl">
      <p className="text-base font-semibold">{mine ? "Écrire cet appel ?" : `${name} propose d'écrire cet appel`}</p>
      <ul className="mt-2 list-disc space-y-1 pl-4 text-sm">
        <li>Ce que vous dites tous les deux devient du texte, puis un résumé avec les décisions et les choses à faire.</li>
        <li>Le son n&apos;est pas gardé. Vous seuls lisez le texte, pas la direction, et chacun peut l&apos;effacer.</li>
        {offer.to && <li>Traité par {offer.to}.</li>}
        <li>{mine ? `${name} doit aussi être d'accord. Chacun peut arrêter à tout moment.` : "Vous pouvez dire non sans vous expliquer, et arrêter à tout moment."}</li>
      </ul>
      <div className="mt-4 flex gap-2.5">
        <button type="button" onClick={() => (mine ? onCancel() : onMove("refuse"))} className={clsx(btn, "border border-black/25")}>{mine ? "Annuler" : "Non"}</button>
        <button type="button" onClick={() => onMove(mine ? "ask" : "accept")} className={clsx(btn, "bg-black text-white")}>{mine ? "Demander" : "D'accord"}</button>
      </div>
    </div>
  );
}

/** Le texte de l'appel, au fil des phrases. Sur une image, seulement les deux dernières, comme des sous-titres. */
export function NotesLive({ notes, name, captions }: { notes: NonNullable<CallView["notes"]>; name: string; captions?: boolean }) {
  const box = useRef<HTMLOListElement>(null), last = useRef(true);
  const lines = [...notes.lines].sort((a, b) => a.at - b.at);
  useEffect(() => {
    if (box.current && last.current) box.current.scrollTop = box.current.scrollHeight;
  }, [notes.lines.length]);
  const shown = captions ? lines.slice(-2) : lines;
  if (captions && !shown.length) return null;
  return (
    <ol ref={box} aria-label="Texte de l'appel" aria-live="polite" tabIndex={captions ? undefined : 0}
      onScroll={(e) => { const b = e.currentTarget; last.current = b.scrollHeight - b.scrollTop - b.clientHeight < 60; }}
      className={clsx("mx-auto w-full max-w-md text-left outline-none", captions ? "mb-4 space-y-1 rounded-xl bg-black/65 p-3 text-[15px]" : "min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-6 py-4 text-base")}>
      {!shown.length && <li className="text-center text-white/75">{notes.status === "on" ? "Parlez normalement : chaque phrase s'écrit quand elle est finie." : "Rien n'a été écrit."}</li>}
      {shown.map((l) => <li key={`${l.at}${l.mine}`}><span className={clsx("mr-1.5 font-semibold", l.mine ? "text-white/70" : "text-white")}>{l.mine ? "Vous" : name.split(" ")[0]} :</span>{l.text}</li>)}
      {notes.lost > 0 && !captions && <li className="text-sm text-white/75">{notes.lost > 1 ? `${notes.lost} de vos phrases n'ont` : "Une de vos phrases n'a"} pas pu être écrite{notes.lost > 1 ? "s" : ""}.</li>}
    </ol>
  );
}
