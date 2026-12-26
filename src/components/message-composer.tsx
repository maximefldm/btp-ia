"use client";
import { useActionState, useEffect, useRef } from "react";
import type { ActionState } from "@/lib/forms";
import { VoiceNote } from "./voice-note";

/** Saisie d'un message : Entrée envoie, Maj+Entrée va à la ligne. Identifiant client pour éviter les doublons. */
export function MessageComposer({ action, channelId, voice = false }: { action: (p: ActionState, fd: FormData) => Promise<ActionState>; channelId: string; voice?: boolean }) {
  const [state, formAction, pending] = useActionState(action, null);
  const form = useRef<HTMLFormElement>(null);
  const cmid = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (cmid.current && !cmid.current.value) cmid.current.value = crypto.randomUUID();
  }, []);
  useEffect(() => {
    if (state && !state.error) {
      form.current?.reset();
      if (cmid.current) cmid.current.value = crypto.randomUUID();
    }
  }, [state]);
  return (
    <form ref={form} action={formAction} className="border-t border-line p-3">
      <input type="hidden" name="channelId" value={channelId} />
      <input ref={cmid} type="hidden" name="cmid" />
      <div className="flex items-end gap-2">
        <textarea
          name="body"
          rows={2}
          required
          maxLength={8000}
          aria-label="Votre message"
          placeholder="Écrire un message…"
          className="flex-1 resize-none rounded-lg border border-line bg-paper px-3 py-2 text-sm"
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              form.current?.requestSubmit();
            }
          }}
        />
        {voice && <VoiceNote channelId={channelId} />}
        <button type="submit" disabled={pending} className="press rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
          Envoyer
        </button>
      </div>
      {state?.error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {state.error}
        </p>
      )}
    </form>
  );
}
