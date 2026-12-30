"use client";
import { AudioLines, Keyboard } from "lucide-react";
import { openAssistant, openVoiceTalk } from "@/lib/assistant";

/** Gros bouton en haut de l'accueil sur téléphone, qui reste visible quand on fait défiler : on appuie, on parle, l'assistant répond et agit. */
export function VoiceCommand() {
  return (
    <div className="sticky top-[calc(3.5rem+var(--safe-top))] z-10 -mx-4 mb-3 flex gap-2 px-4 py-2 backdrop-blur-md md:hidden">
      <button type="button" onClick={() => openVoiceTalk()} className="press flex h-15 flex-1 items-center justify-center gap-3 rounded-[18px] brand-fill text-lg font-semibold">
        <AudioLines size={26} aria-hidden /> Parler
      </button>
      <button type="button" onClick={openAssistant} aria-label="Écrire à l'assistant" className="press flex h-15 w-15 shrink-0 items-center justify-center rounded-[18px] border border-line-2 bg-paper">
        <Keyboard size={24} aria-hidden />
      </button>
    </div>
  );
}
