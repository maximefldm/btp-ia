"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowUp, Camera, Paperclip, X } from "lucide-react";
import clsx from "clsx";
import type { Demand } from "@/lib/assistant";
import { VoiceButton } from "./voice-button";

/** Zone de saisie de l'assistant : écrire, dicter, joindre. Entrée envoie, Maj + Entrée passe à la ligne. */
export function Composer({ onSend, busy, blocked, siteId, draft = "", placeholder = "Demandez, ou dictez ce qu'il faut faire", big, autoFocus, field, talk }: { onSend: (d: Demand) => void; busy?: boolean; blocked?: boolean; siteId?: string; draft?: string; placeholder?: string; big?: boolean; autoFocus?: boolean; field?: React.RefObject<HTMLTextAreaElement | null>; /** Bouton de conversation à voix haute, à la place de l'envoi quand le champ est vide. */ talk?: React.ReactNode }) {
  const [text, setText] = useState(draft);
  const [files, setFiles] = useState<Demand["files"]>([]);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const own = useRef<HTMLTextAreaElement>(null), box = field ?? own;
  const file = useRef<HTMLInputElement>(null), photo = useRef<HTMLInputElement>(null);
  const ready = !blocked && !busy && !uploading && (!!text.trim() || files.length > 0);

  // La zone grandit avec le texte, jusqu'à huit lignes environ.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [text, box]);

  function submit(e?: React.FormEvent) {
    e?.preventDefault();
    if (!ready) return;
    onSend({ text: text.trim(), files });
    setText("");
    setFiles([]);
  }
  async function attach(list: FileList | null) {
    if (!list?.length) return;
    setUploading(true);
    setError(null);
    try {
      for (const f of [...list].slice(0, 6)) {
        const fd = new FormData();
        fd.append("file", f);
        if (siteId) fd.append("siteId", siteId);
        const res = await fetch("/api/ai/attach", { method: "POST", body: fd });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Envoi impossible");
        setFiles((a) => [...a, { id: data.id, name: data.name }]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Envoi impossible");
    } finally {
      setUploading(false);
    }
  }
  const round = "press flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-ink-2 hover:bg-soft disabled:opacity-40";
  return (
    <form onSubmit={submit} className={clsx("border border-line-2 bg-paper focus-within:border-accent", big ? "rounded-3xl p-3 shadow-2xl" : "rounded-2xl p-2")}>
      <input ref={file} type="file" multiple accept="image/*,application/pdf" className="hidden" tabIndex={-1} aria-hidden onChange={(e) => { void attach(e.target.files); e.target.value = ""; }} />
      <input ref={photo} type="file" accept="image/*" capture="environment" className="hidden" tabIndex={-1} aria-hidden onChange={(e) => { void attach(e.target.files); e.target.value = ""; }} />
      {(files.length > 0 || uploading || error) && (
        <ul className="mb-2 flex flex-wrap gap-2 px-1 text-sm" aria-label="Pièces jointes">
          {files.map((a) => (
            <li key={a.id} className="flex max-w-full items-center gap-1.5 rounded-xl bg-soft py-1 pl-2.5 pr-1"><Paperclip size={14} aria-hidden /><span className="truncate">{a.name}</span>
              <button type="button" onClick={() => setFiles((x) => x.filter((y) => y.id !== a.id))} aria-label={`Retirer ${a.name}`} className="press flex h-7 w-7 items-center justify-center rounded-lg hover:bg-paper"><X size={14} /></button>
            </li>
          ))}
          {uploading && <li className="py-1 text-ink-2">Envoi du fichier…</li>}
          {error && <li role="alert" className="py-1 text-danger">{error}</li>}
        </ul>
      )}
      <textarea ref={box} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) submit(e); }} rows={1} maxLength={7500} autoFocus={autoFocus} enterKeyHint="send" placeholder={placeholder} aria-label="Message à l'assistant" className={clsx("block w-full resize-none bg-transparent px-2 py-1.5 outline-none placeholder:text-muted", big ? "min-h-14 text-lg" : "text-[15px]")} />
      <div className="flex items-center gap-1">
        <button type="button" onClick={() => file.current?.click()} disabled={busy || uploading} aria-label="Joindre une photo ou un PDF" title="Joindre une photo, un plan ou un PDF" className={round}><Paperclip size={19} aria-hidden /></button>
        <button type="button" onClick={() => photo.current?.click()} disabled={busy || uploading} aria-label="Prendre une photo" title="Prendre une photo" className={clsx(round, "md:hidden")}><Camera size={20} aria-hidden /></button>
        <VoiceButton disabled={busy} onText={(t) => setText((v) => (v ? `${v} ${t}` : t))} />
        <span className="flex-1" />
        {talk && !text.trim() && !files.length ? talk : (
          <button type="submit" disabled={!ready} aria-label="Envoyer" className="press flex h-10 w-10 items-center justify-center rounded-xl bg-brand text-brand-ink disabled:opacity-35"><ArrowUp size={20} aria-hidden /></button>
        )}
      </div>
    </form>
  );
}
