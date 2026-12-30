"use client";
import Link from "@/components/link";
import { AudioLines, Keyboard, ScanLine } from "lucide-react";
import { openAssistant, openVoiceTalk } from "@/lib/assistant";

/** Gros bouton de l'accueil sur téléphone, sous le pouce, toujours visible au-dessus des onglets : on appuie, on parle, l'assistant répond et agit. */
export function VoiceCommand({ scan }: { scan?: boolean }) {
  return (
    <div className="fixed inset-x-0 bottom-[calc(3.75rem+var(--safe-bottom))] z-10 flex gap-2 border-t border-line bg-side px-4 pb-1 pt-3 md:hidden">
      <button type="button" onClick={() => openVoiceTalk()} className="press flex h-15 flex-1 items-center justify-center gap-3 rounded-[18px] brand-fill text-lg font-semibold">
        <AudioLines size={26} aria-hidden /> Parler
      </button>
      {scan && <Link href="/scanner" aria-label="Scanner : pièce, chantier, ticket, plan ou étiquette" className="press flex h-15 w-18 shrink-0 flex-col items-center justify-center gap-0.5 rounded-[18px] border border-line-2 bg-paper text-[13px] font-semibold"><ScanLine size={23} aria-hidden />Scanner</Link>}
      <button type="button" onClick={openAssistant} aria-label="Écrire à l'assistant" className="press flex h-15 w-18 shrink-0 flex-col items-center justify-center gap-0.5 rounded-[18px] border border-line-2 bg-paper text-[13px] font-semibold">
        <Keyboard size={23} aria-hidden />Écrire
      </button>
    </div>
  );
}
