"use client";
import { AudioLines, Keyboard } from "lucide-react";
import { openAssistant, openVoiceTalk } from "@/lib/assistant";

/** Gros bouton de l'accueil sur téléphone, sous le pouce, toujours visible au-dessus des onglets : on appuie, on parle, l'assistant répond et agit. */
export function VoiceCommand() {
  return (
    <div className="fixed inset-x-0 bottom-[calc(3.75rem+var(--safe-bottom))] z-10 flex gap-2 border-t border-line bg-side px-4 pb-1 pt-3 md:hidden">
      <button type="button" onClick={() => openVoiceTalk()} className="press flex h-15 flex-1 items-center justify-center gap-3 rounded-[18px] brand-fill text-lg font-semibold">
        <AudioLines size={26} aria-hidden /> Parler
      </button>
      <button type="button" onClick={openAssistant} aria-label="Écrire à l'assistant" className="press flex h-15 w-15 shrink-0 items-center justify-center rounded-[18px] border border-line-2 bg-paper">
        <Keyboard size={24} aria-hidden />
      </button>
    </div>
  );
}
