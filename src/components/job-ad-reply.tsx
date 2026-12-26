"use client";
import { useActionState, useState } from "react";
import { jobAdAction } from "@/app/_actions/job-ads";
import { CopyButton } from "./copy-button";

const btn = "press rounded-lg px-3.5 py-2 text-sm font-medium disabled:opacity-50";
const light = `${btn} border border-line bg-paper hover:bg-soft`;

/** Réponse à une annonce : envoi direct si la personne est joignable par email, sinon texte à coller sur le site d'origine. */
export function JobAdReply({ id, reply, url, canEmail, canSend, ai }: { id: string; reply: string; url: string | null; canEmail: boolean; canSend: boolean; ai: boolean }) {
  const [state, action, pending] = useActionState(jobAdAction, null);
  const [text, setText] = useState(reply);
  return (
    <form action={action} className="mt-3">
      <input type="hidden" name="id" value={id} />
      <label className="block text-xs font-medium text-muted" htmlFor={`reply-${id}`}>Votre réponse</label>
      <textarea id={`reply-${id}`} name="reply" value={text} onChange={(e) => setText(e.target.value)} rows={7} maxLength={5000} className="mt-1 w-full rounded-lg border border-line bg-paper px-3 py-2 text-sm" />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {canEmail && canSend && <button name="do" value="send" disabled={pending} className={`${btn} bg-brand text-white hover:opacity-90`}>Envoyer la réponse</button>}
        {!canEmail && (
          <>
            <CopyButton text={text} label="Copier la réponse" />
            {url && <a href={url} target="_blank" rel="noreferrer" className={light}>Ouvrir l&apos;annonce</a>}
            <button name="do" value="answered" disabled={pending} className={`${btn} bg-brand text-white hover:opacity-90`}>J&apos;ai répondu</button>
          </>
        )}
        {ai && <button name="do" value="draft" disabled={pending} className={light}>Rédiger avec l&apos;IA</button>}
        <button name="do" value="save" disabled={pending} className={light}>Enregistrer</button>
        <button name="do" value="dismiss" disabled={pending} className={`${btn} text-muted hover:bg-soft`}>Écarter</button>
      </div>
      {state?.error && <p role="alert" className="mt-2 text-sm text-danger">{state.error}</p>}
      <p role="status" className="mt-1 text-sm text-ok">{state?.ok ?? null}</p>
    </form>
  );
}
