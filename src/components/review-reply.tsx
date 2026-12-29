"use client";
import { useActionState, useState } from "react";
import { reviewAction } from "@/app/_actions/reviews";
import { REPLY_MAX } from "@/lib/reviews";

const btn = "press rounded-lg px-3.5 py-2 text-sm font-medium disabled:opacity-50";
const light = `${btn} border border-line bg-paper hover:bg-soft`;

/** Réponse à un avis Google : relue ici, publiée d'un clic. `published` : une réponse est déjà en ligne. */
export function ReviewReply({ id, text: start, published, canSend, ai }: { id: string; text: string; published: boolean; canSend: boolean; ai: boolean }) {
  const [state, action, pending] = useActionState(reviewAction, null);
  const [text, setText] = useState(start);
  return (
    <form action={action} className="mt-3">
      <input type="hidden" name="id" value={id} />
      <label className="block text-xs font-medium text-muted" htmlFor={`reply-${id}`}>{published ? "Votre réponse modifiée" : "Votre réponse, visible de tous"}</label>
      <textarea id={`reply-${id}`} name="reply" value={text} onChange={(e) => setText(e.target.value)} rows={6} maxLength={REPLY_MAX} className="mt-1 w-full rounded-lg border border-line bg-paper px-3 py-2 text-sm" />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {canSend && <button name="do" value="publish" disabled={pending || !text.trim()} className={`${btn} bg-brand text-white hover:opacity-90`}>{pending ? "Un instant…" : published ? "Remplacer sur Google" : "Publier sur Google"}</button>}
        {ai && <button name="do" value="draft" disabled={pending} className={light}>{published ? "Proposer un autre texte" : "Rédiger avec l'IA"}</button>}
        <button name="do" value="save" disabled={pending || !text.trim()} className={light}>Enregistrer</button>
        <button name="do" value="dismiss" disabled={pending} className={`${btn} text-muted hover:bg-soft`}>{published ? "Garder ma réponse" : "Ne pas répondre"}</button>
      </div>
      {state?.error && <p role="alert" className="mt-2 text-sm text-danger">{state.error}</p>}
      <p role="status" className="mt-1 text-sm text-ok">{state?.ok ?? null}</p>
    </form>
  );
}
