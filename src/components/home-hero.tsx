"use client";
import Link from "@/components/link";
import { Box, Plus, Sparkles } from "lucide-react";
import { askAssistant } from "@/lib/assistant";

/** Accueil : la date, bonjour, la situation en une phrase et, sur ordinateur, les deux gestes les plus courants. */
export function HomeHero({ greeting, name, date, brief, quote, view3d }: { greeting: string; name: string; date: string; brief: React.ReactNode; quote: boolean; view3d?: string }) {
  return (
    <section className="mb-3 flex flex-wrap items-end justify-between gap-4 md:mb-5">
      <div className="min-w-0 flex-1 basis-96">
        <p className="text-sm text-muted first-letter:uppercase">{date}</p>
        <h1 className="mt-0.5 text-[1.75rem] font-semibold leading-tight tracking-[-0.04em] md:text-[2.375rem]">{greeting} {name}</h1>
        <p className="mt-1.5 text-[15px] leading-relaxed text-ink-2 [&_b]:font-semibold [&_b]:text-ink">{brief}</p>
      </div>
      {(quote || view3d) && (
        <div className="hidden gap-2.5 md:flex">
          {quote && <Link href="/quotes/new" className="press flex h-11 items-center gap-2 rounded-[13px] border border-line-2 bg-paper px-4 text-sm font-semibold hover:bg-soft"><Plus size={18} aria-hidden />Nouveau devis</Link>}
          {view3d && <Link href={view3d} className="press flex h-11 items-center gap-2 rounded-[13px] bg-brand px-4 text-sm font-semibold text-brand-ink hover:opacity-90"><Box size={18} aria-hidden />Ouvrir la 3D</Link>}
        </div>
      )}
    </section>
  );
}

/** Envoie une demande toute prête à l'assistant, qui propose avant d'agir. */
export function AskButton({ text, children }: { text: string; children: React.ReactNode }) {
  return <button type="button" onClick={() => askAssistant(text)} className="press inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-[13px] font-medium text-brand-ink"><Sparkles size={14} aria-hidden />{children}</button>;
}
