"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Send } from "lucide-react";
import type { ActionState } from "@/lib/forms";
import { EmojiButton, insertAt } from "./emoji-picker";
import { act } from "@/lib/offline/sync";

/** Ouvre le fil sur le dernier message. */
export function ThreadEnd() {
  const el = useRef<HTMLLIElement>(null);
  useEffect(() => { const box = el.current?.parentElement; if (box) box.scrollTop = box.scrollHeight; }, []);
  return <li ref={el} aria-hidden />;
}

/** Réponse à un client. Le message sort de l'entreprise : seul le bouton l'envoie, jamais la touche Entrée. */
export function InboxReply({ id, placeholder }: { id: string; placeholder: string }) {
  const [text, setText] = useState("");
  const router = useRouter();
  const field = useRef<HTMLTextAreaElement>(null);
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
  return (
    <form action={action} className="shrink-0 px-2 pb-[calc(0.5rem+var(--safe-bottom))] pt-1.5 md:px-4 md:pb-3">
      <input type="hidden" name="id" value={id} />
      {state && (state.error ? <p role="alert" className="mb-1.5 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{state.error}</p> : state.ok && !text && <p role="status" className="mb-1.5 px-3 text-[13px] text-ok">{state.ok}</p>)}
      <div className="relative flex items-end gap-2">
        <div className="flex min-h-12 min-w-0 flex-1 rounded-3xl bg-bubble-in pl-1 pr-4 pointer-coarse:pl-4 shadow-sm focus-within:outline-1 focus-within:outline-accent">
          <EmojiButton onPick={(e) => insertAt(field.current, text, e, setText)} />
          <textarea ref={field} name="text" value={text} onChange={(e) => setText(e.target.value)} rows={1} required maxLength={10000} aria-label="Votre réponse" placeholder={placeholder} className="min-w-0 flex-1 resize-none bg-transparent py-3 text-[15px] leading-6 outline-none placeholder:text-muted" />
        </div>
        <button type="submit" disabled={pending || !text.trim()} aria-label="Envoyer la réponse" className="press flex h-12 w-12 shrink-0 items-center justify-center rounded-full brand-fill disabled:opacity-45"><Send size={20} aria-hidden /></button>
      </div>
    </form>
  );
}
