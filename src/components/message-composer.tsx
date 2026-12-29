"use client";
import { useEffect, useRef, useState } from "react";
import { Camera, FileText, Mic, Paperclip, Send, X } from "lucide-react";
import type { MessageView } from "@/lib/messages";
import { summary } from "@/lib/messages";
import { EmojiText } from "./emoji";
import { EmojiButton, insertAt } from "./emoji-picker";
import { prepareFiles } from "./file-input";
import { VoiceRecorder, type VoiceClip } from "./voice-note";

export interface Draft { body: string; files: File[]; voice?: VoiceClip }
const ACCEPT = "image/jpeg,image/png,image/webp,image/heic,.heic,application/pdf,.docx,.xlsx,.pptx";
const round = "press flex h-12 w-12 shrink-0 items-center justify-center rounded-full brand-fill";

/** Saisie d'un message. Ordinateur : Entrée envoie, Maj+Entrée va à la ligne. Téléphone : la touche Retour va à la ligne, comme dans les messageries. */
export function MessageComposer({ onSend, reply, onCancelReply }: { onSend: (d: Draft) => void; reply: MessageView | null; onCancelReply: () => void }) {
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<{ file: File; url: string | null }[]>([]);
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);

  // La zone grandit avec le texte, jusqu'à six lignes environ.
  useEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 150)}px`;
  }, [body, recording]);
  useEffect(() => { if (reply) field.current?.focus(); }, [reply]);

  async function pick(input: HTMLInputElement) {
    setError(null);
    setBusy(true);
    await prepareFiles(input);
    setBusy(false);
    const got = [...(input.files ?? [])], bad = input.validationMessage;
    input.value = "";
    input.setCustomValidity("");
    const all = [...files, ...got.map((file) => ({ file, url: file.type.startsWith("image/") && !/hei[cf]/i.test(file.type) ? URL.createObjectURL(file) : null }))];
    if (bad || all.reduce((n, f) => n + f.file.size, 0) > 4_200_000) return setError(bad || "Envoi trop lourd (4 Mo maximum) : envoyez ces fichiers en plusieurs fois.");
    if (all.length > 10) return setError("10 fichiers au plus par message.");
    setFiles(all);
    field.current?.focus();
  }
  function send() {
    if (busy || (!body.trim() && !files.length)) return;
    onSend({ body: body.trim(), files: files.map((f) => f.file) });
    files.forEach((f) => f.url && URL.revokeObjectURL(f.url));
    setBody("");
    setFiles([]);
    setError(null);
    field.current?.focus();
  }
  const ready = !!body.trim() || files.length > 0;

  return (
    <div className="shrink-0 px-2 pb-[calc(0.5rem+var(--safe-bottom))] pt-1.5 md:px-4 md:pb-3">
      {reply && (
        <div className="mb-1.5 flex items-center gap-2 rounded-xl border-l-4 border-accent bg-bubble-in py-1.5 pl-3 pr-1.5">
          <span className="min-w-0 flex-1 text-[13px]"><span className="block font-semibold text-accent">{reply.mine ? "Vous" : reply.author}</span><span className="block truncate text-ink-2"><EmojiText>{summary(reply)}</EmojiText></span></span>
          <button type="button" onClick={onCancelReply} aria-label="Ne plus répondre à ce message" className="press flex h-9 w-9 items-center justify-center rounded-full text-muted"><X size={18} aria-hidden /></button>
        </div>
      )}
      {files.length > 0 && (
        <ul className="mb-1.5 flex gap-2 overflow-x-auto rounded-xl bg-bubble-in p-2" aria-label="Fichiers à envoyer">
          {files.map((f, i) => (
            <li key={i} className="relative shrink-0">
              {f.url
                // eslint-disable-next-line @next/next/no-img-element -- photo de l'appareil, pas encore envoyée
                ? <img src={f.url} alt={f.file.name} className="h-20 w-20 rounded-lg object-cover" />
                : <span className="flex h-20 w-32 flex-col justify-between rounded-lg bg-soft p-2.5 text-xs"><FileText size={20} className="text-accent" aria-hidden /><span className="truncate">{f.file.name}</span></span>}
              <button type="button" onClick={() => { if (f.url) URL.revokeObjectURL(f.url); setFiles(files.filter((x) => x !== f)); }} aria-label={`Retirer ${f.file.name}`} className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/70 text-white"><X size={14} aria-hidden /></button>
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="mb-1.5 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
      {recording ? (
        <VoiceRecorder onSend={(voice) => onSend({ body: "", files: [], voice })} onClose={(e) => { setRecording(false); if (e) setError(e); }} />
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); send(); }} className="relative flex items-end gap-2">
          <div className="flex min-h-12 min-w-0 flex-1 items-end rounded-3xl bg-bubble-in pl-1 pr-1 pointer-coarse:pl-4 shadow-sm focus-within:outline-1 focus-within:outline-accent">
            <EmojiButton onPick={(e) => insertAt(field.current, body, e, setBody)} />
            <textarea
              ref={field}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={1}
              maxLength={8000}
              aria-label="Votre message"
              placeholder={files.length ? "Ajouter une légende" : "Message"}
              className="min-w-0 flex-1 resize-none bg-transparent py-3 text-[15px] leading-6 outline-none placeholder:text-muted"
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !matchMedia("(pointer: coarse)").matches) {
                  e.preventDefault();
                  send();
                }
              }}
            />
            <Picker label="Joindre des photos ou des documents" icon={<Paperclip size={20} aria-hidden />} accept={ACCEPT} onPick={pick} multiple />
            {!body && <Picker label="Prendre une photo" icon={<Camera size={21} aria-hidden />} accept="image/*" onPick={pick} capture className="hidden pointer-coarse:flex" />}
          </div>
          {ready
            ? <button type="submit" disabled={busy} aria-label="Envoyer" className={round}><Send size={20} aria-hidden /></button>
            : <button type="button" onClick={() => { setError(null); setRecording(true); }} aria-label="Enregistrer un message vocal" title="Message vocal" className={round}><Mic size={21} aria-hidden /></button>}
        </form>
      )}
    </div>
  );
}

function Picker({ label, icon, accept, onPick, multiple, capture, className = "flex" }: { label: string; icon: React.ReactNode; accept: string; onPick: (el: HTMLInputElement) => void; multiple?: boolean; capture?: boolean; className?: string }) {
  return (
    <label title={label} className={`press relative h-12 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted hover:text-ink has-focus-visible:outline-2 has-focus-visible:outline-accent ${className}`}>
      {icon}
      <input type="file" aria-label={label} accept={accept} multiple={multiple} capture={capture ? "environment" : undefined} onChange={(e) => void onPick(e.currentTarget)} className="sr-only" />
    </label>
  );
}
