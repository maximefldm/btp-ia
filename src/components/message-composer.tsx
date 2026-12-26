"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { Paperclip } from "lucide-react";
import type { ActionState } from "@/lib/forms";
import { prepareFiles } from "./file-input";
import { VoiceNote } from "./voice-note";

/** Saisie d'un message : Entrée envoie, Maj+Entrée va à la ligne. Identifiant client pour éviter les doublons. */
export function MessageComposer({ action, channelId, voice = false }: { action: (p: ActionState, fd: FormData) => Promise<ActionState>; channelId: string; voice?: boolean }) {
  const [state, formAction, pending] = useActionState(action, null);
  const form = useRef<HTMLFormElement>(null);
  const cmid = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<string[]>([]);
  useEffect(() => {
    if (cmid.current && !cmid.current.value) cmid.current.value = crypto.randomUUID();
  }, []);
  useEffect(() => {
    if (state && !state.error) {
      form.current?.reset();
      picker.current?.setCustomValidity("");
      // eslint-disable-next-line react-hooks/set-state-in-effect -- le formulaire vient d'être vidé
      setFiles([]);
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
          required={!files.length}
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
        <label className="press flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-line text-ink-2 hover:bg-soft focus-within:border-accent" title="Joindre des photos ou des documents">
          <Paperclip size={18} aria-hidden />
          <input ref={picker} type="file" name="files" multiple aria-label="Joindre des photos ou des documents" accept="image/jpeg,image/png,image/webp,image/heic,.heic,application/pdf,.docx,.xlsx,.pptx" className="sr-only"
            onChange={(e) => { const el = e.currentTarget; setFiles([...(el.files ?? [])].map((f) => f.name)); void prepareFiles(el); }} />
        </label>
        {voice && <VoiceNote channelId={channelId} />}
        <button type="submit" disabled={pending} className="press rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
          Envoyer
        </button>
      </div>
      {files.length > 0 && (
        <p className="mt-2 flex items-center gap-2 text-sm text-ink-2">
          <span className="min-w-0 truncate">{files.length === 1 ? files[0] : `${files.length} fichiers`}</span>
          <button type="button" onClick={() => { if (picker.current) { picker.current.value = ""; picker.current.setCustomValidity(""); } setFiles([]); }} className="shrink-0 text-accent hover:underline">Retirer</button>
        </p>
      )}
      {state?.error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {state.error}
        </p>
      )}
    </form>
  );
}
