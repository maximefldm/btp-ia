"use client";
import { useState } from "react";
import Link from "@/components/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowUp, Bell, Sparkles } from "lucide-react";
import clsx from "clsx";
import { askAssistant } from "@/lib/assistant";
import { hasOwnAssistant } from "./chat-panel";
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

/** Barre du haut sur ordinateur. Le choix du chantier ne sert qu'à l'accueil : il change la vue 3D. */
export function TopBar({ ai, unread, sites }: { ai: boolean; unread: number; sites: { id: string; name: string }[] }) {
  const path = usePathname();
  const router = useRouter();
  const site = useSearchParams().get("chantier") ?? "";
  return (
    <div className="sticky top-0 z-20 hidden h-[calc(4.75rem+var(--safe-top))] shrink-0 items-center gap-3 border-b border-line bg-canvas/85 px-8 pt-[var(--safe-top)] backdrop-blur-md md:flex">
      {ai && !hasOwnAssistant(path) && <AskBar icon placeholder="Demandez, ou dictez ce qu'il faut faire" className="max-w-140 flex-1" />}
      <div className="ml-auto flex items-center gap-3">
        {path === "/" && sites.length > 1 && (
          <select
            aria-label="Chantier affiché en 3D"
            value={site}
            onChange={(e) => router.push(e.target.value ? `/?chantier=${e.target.value}` : "/", { scroll: false })}
            className="h-11.5 max-w-56 truncate rounded-[14px] border border-line-2 bg-paper px-3.5 text-sm"
          >
            <option value="">Voir un autre chantier</option>
            {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        )}
        <BellLink unread={unread} className="h-11.5 w-11.5 rounded-[14px]" />
      </div>
    </div>
  );
}
