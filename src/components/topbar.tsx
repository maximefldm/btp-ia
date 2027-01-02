"use client";
import { useState } from "react";
import Link from "@/components/link";
import { usePathname } from "next/navigation";
import { ArrowUp, Bell, Sparkles } from "lucide-react";
import clsx from "clsx";
import { askAssistant, pageHints } from "@/lib/assistant";
import { FULL_HEIGHT, MODULES, moduleOf } from "@/lib/modules";
import { hasOwnAssistant } from "./chat-panel";
import { WriteBar } from "./voice-command";
import { VoiceButton } from "./voice-button";

/** Question à l'assistant, écrite ou dictée. Le panneau s'ouvre et la demande part tout de suite. */
export function AskBar({ placeholder, icon, className }: { placeholder: string; icon?: boolean; className?: string }) {
  const [text, setText] = useState("");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!text.trim()) return;
        askAssistant(text.trim());
        setText("");
      }}
      className={clsx("flex h-11.5 items-center gap-2 rounded-[14px] border border-line-2 bg-paper pl-3.5 pr-1.5 focus-within:border-accent", className)}
    >
      {icon && <Sparkles size={18} className="shrink-0 text-accent" aria-hidden />}
      <input value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} enterKeyHint="send" aria-label="Demander à l'assistant" placeholder={placeholder} className="min-w-0 flex-1 bg-transparent py-1.5 text-sm outline-none placeholder:text-ink-2" />
      <VoiceButton onText={(t) => setText((v) => (v ? `${v} ${t}` : t))} />
      <button type="submit" aria-label="Envoyer" className="press flex h-8.5 w-8.5 shrink-0 items-center justify-center rounded-[10px] bg-brand text-brand-ink"><ArrowUp size={17} aria-hidden /></button>
    </form>
  );
}

/** Notifications non lues. */
export function BellLink({ unread, className }: { unread: number; className?: string }) {
  return (
    <Link href="/notifications" aria-label={unread ? `Notifications, ${unread} non lues` : "Notifications"} className={clsx("press relative flex shrink-0 items-center justify-center border border-line-2 bg-paper", className)}>
      <Bell size={19} strokeWidth={1.8} aria-hidden />
      {unread > 0 && <span className="absolute -right-1.5 -top-1.5 min-w-5 rounded-full bg-badge px-1 text-center text-[11px] font-bold leading-5 text-badge-ink">{unread > 99 ? "99+" : unread}</span>}
    </Link>
  );
}

/** L'assistant sur chaque page. Ordinateur : une barre flottante en bas. Téléphone : la même barre que sur l'accueil, au-dessus des onglets. */
export function AssistantDock() {
  const path = usePathname();
  if (hasOwnAssistant(path)) return null;
  const m = MODULES.find((x) => x.key === moduleOf(path));
  if (FULL_HEIGHT.test(path)) return null;
  return (
    <>
      <AskBar icon placeholder={m?.ask ?? "Demandez, ou dites ce que vous voulez changer"} className="assistant-dock fixed bottom-5 z-20 hidden h-14! w-[min(44rem,calc(100vw-20rem))] rounded-[18px]! pl-4! pr-2.5! md:flex" />
      {/* Place de la barre : le bas de la page reste lisible. */}
      <div aria-hidden className="assistant-round h-12 md:hidden" />
      <WriteBar className="assistant-round fixed inset-x-3 bottom-[calc(4.25rem+var(--safe-bottom))] z-20 md:hidden" />
    </>
  );
}

/** Ce que l'assistant peut faire sur la page ouverte : un appui, et c'est parti. */
export function PageHints() {
  const path = usePathname();
  const hints = pageHints(path);
  if (!hints.length) return null;
  return (
    <div className="ask-line mt-4 hidden flex-wrap items-center gap-2 rounded-2xl p-2 pl-2.5 text-sm md:flex">
      <span aria-hidden className="brand-fill mr-1 flex h-8 w-8 items-center justify-center rounded-[10px]"><Sparkles size={16} /></span>
      {hints.map((h) => <button key={h} type="button" onClick={() => askAssistant(h)} className="press rounded-xl border border-line-2 bg-paper px-3 py-1.5 font-medium hover:bg-soft">{h}</button>)}
    </div>
  );
}
