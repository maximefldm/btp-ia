"use client";
import Link from "@/components/link";
import { AudioLines, Mic, ScanLine, Sparkles } from "lucide-react";
import { openAssistant, openVoiceTalk } from "@/lib/assistant";

/** Écrire à l'assistant, comme dans une messagerie : une barre qui se lit comme un champ, et le micro au bout. */
export function WriteBar({ className = "" }: { className?: string }) {
  return (
    <div className={`flex h-14 items-center gap-1 rounded-full border border-line-2 bg-paper pl-2 pr-1.5 shadow-lg ${className}`}>
      <button type="button" onClick={openAssistant} className="press flex h-full min-w-0 flex-1 items-center gap-2.5 text-left text-base text-ink-2">
        <span aria-hidden className="brand-fill flex h-10 w-10 shrink-0 items-center justify-center rounded-full"><Sparkles size={19} /></span>
        <span className="truncate">Écrivez à l&apos;assistant…</span>
      </button>
      <button type="button" onClick={() => openVoiceTalk()} aria-label="Parler à l'assistant" className="press flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-soft text-ink"><Mic size={21} aria-hidden /></button>
    </div>
  );
}

/** Bas de l'accueil sur téléphone, sous le pouce, toujours visible au-dessus des onglets : écrire, parler ou scanner, l'assistant répond et agit. */
export function VoiceCommand({ scan }: { scan?: boolean }) {
  return (
    <div className="voice-bar fixed inset-x-0 bottom-[calc(3.75rem+var(--safe-bottom))] z-10 space-y-2.5 border-t border-line bg-side px-4 pb-1.5 pt-3 md:hidden">
      <WriteBar className="shadow-none!" />
      <div className="flex gap-2">
        <button type="button" onClick={() => openVoiceTalk()} className="press flex h-13 flex-1 items-center justify-center gap-2.5 rounded-[18px] brand-fill text-[17px] font-semibold"><AudioLines size={23} aria-hidden />Parler</button>
        {scan && <Link href="/scanner" aria-label="Scanner : pièce, chantier, ticket, plan ou étiquette" className="press flex h-13 flex-1 items-center justify-center gap-2.5 rounded-[18px] border border-line-2 bg-paper text-[17px] font-semibold"><ScanLine size={22} aria-hidden />Scanner</Link>}
      </div>
    </div>
  );
}
