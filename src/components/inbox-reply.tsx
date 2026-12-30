"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { Mic, Send } from "lucide-react";
import { useRouter } from "next/navigation";
import type { ActionState } from "@/lib/forms";
import { EmojiButton, insertAt } from "./emoji-picker";
import { VoiceButton } from "./voice-button";
import { VoiceRecorder, type VoiceClip } from "./voice-note";
import { act } from "@/lib/offline/sync";

/** Ouvre le fil sur le dernier message. */
export function ThreadEnd() {
  const el = useRef<HTMLLIElement>(null);
  useEffect(() => { const box = el.current?.parentElement; if (box) box.scrollTop = box.scrollHeight; }, []);
  return <li ref={el} aria-hidden />;
}

/** 3 minutes à ce débit restent sous les 512 Ko au-delà desquels WhatsApp n'affiche plus un message vocal. */
const WHATSAPP_BITRATE = 20_000;

/** Réponse à un client. Sur WhatsApp, un message vocal ; ailleurs, on dicte et c'est le texte qui part. Le message sort de l'entreprise : seul le bouton l'envoie, jamais la touche Entrée. */
export function InboxReply({ id, placeholder, voice }: { id: string; placeholder: string; voice: boolean }) {
  const [text, setText] = useState("");
  const router = useRouter();
  const field = useRef<HTMLTextAreaElement>(null);
  const [recording, setRecording] = useState(false);
  const [clip, setClip] = useState<"sending" | { error: string; again?: VoiceClip } | null>(null);
  const [state, action, pending] = useActionState(async (_: ActionState, fd: FormData): Promise<ActionState> => {
    const res = await act("inbox_reply", { fields: fd }, `Réponse : ${String(fd.get("text")).slice(0, 60)}`);
    if (!res.error) setText("");
    if (res.ok && !res.kept) router.refresh();
    return res;
  }, null);
  useEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [text]);
  async function sendVoice(c: VoiceClip) {
    setClip("sending");
    const fd = new FormData();
    fd.set("file", c.file);
    fd.set("seconds", String(c.seconds));
    fd.set("peaks", JSON.stringify(c.peaks));
    const res = await fetch(`/api/inbox/${id}/voice`, { method: "POST", body: fd }).catch(() => null);
    const data = res && !res.ok ? await res.json().catch(() => null) : null;
    // Réponse perdue en route : le vocal est peut-être parti, on ne le renvoie pas tout seul.
    setClip(res?.ok ? null : { error: res ? (data?.error ?? "Le message vocal n'est pas parti.") : "Connexion perdue. Vérifiez dans la conversation si le vocal est parti.", again: c });
    router.refresh();
  }
  return (
    <form action={action} className="shrink-0 px-2 pb-[calc(0.5rem+var(--safe-bottom))] pt-1.5 md:px-4 md:pb-3">
      <input type="hidden" name="id" value={id} />
      {state && (state.error ? <p role="alert" className="mb-1.5 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{state.error}</p> : state.ok && !text && <p role="status" className="mb-1.5 px-3 text-[13px] text-ok">{state.ok}</p>)}
      {clip === "sending" && <p role="status" className="mb-1.5 px-3 text-[13px] text-muted">Envoi du message vocal…</p>}
      {clip && clip !== "sending" && (
        <p role="alert" className="mb-1.5 flex items-center gap-3 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
          <span className="min-w-0 flex-1">{clip.error}</span>
          {clip.again && <button type="button" onClick={() => void sendVoice(clip.again!)} className="press shrink-0 font-semibold underline underline-offset-2">Renvoyer</button>}
        </p>
      )}
      {recording ? <VoiceRecorder bitrate={WHATSAPP_BITRATE} onSend={(c) => void sendVoice(c)} onClose={(err) => { setRecording(false); if (err) setClip({ error: err }); }} /> : (
      <div className="relative flex items-end gap-2">
        <div className="flex min-h-12 min-w-0 flex-1 rounded-3xl bg-bubble-in pl-1 pr-4 pointer-coarse:pl-4 shadow-sm focus-within:outline-1 focus-within:outline-accent">
          <EmojiButton onPick={(e) => insertAt(field.current, text, e, setText)} />
          <textarea ref={field} name="text" value={text} onChange={(e) => setText(e.target.value)} rows={1} required maxLength={10000} aria-label="Votre réponse" placeholder={placeholder} className="min-w-0 flex-1 resize-none bg-transparent py-3 text-[15px] leading-6 outline-none placeholder:text-muted" />
          {!voice && <span className="-mr-3 flex shrink-0 items-end pb-0.5"><VoiceButton large disabled={pending} onText={(t) => setText((v) => (v ? `${v.trimEnd()} ${t}` : t))} /></span>}
        </div>
        {voice && !text.trim() && !pending ? (
          <button type="button" disabled={clip === "sending"} onClick={() => { setClip(null); setRecording(true); }} aria-label="Enregistrer un message vocal" title="Message vocal" className="press flex h-12 w-12 shrink-0 items-center justify-center rounded-full brand-fill disabled:opacity-45"><Mic size={20} aria-hidden /></button>
        ) : (
          <button type="submit" disabled={pending || !text.trim()} aria-label="Envoyer la réponse" className="press flex h-12 w-12 shrink-0 items-center justify-center rounded-full brand-fill disabled:opacity-45"><Send size={20} aria-hidden /></button>
        )}
      </div>
      )}
    </form>
  );
}
