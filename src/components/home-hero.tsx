"use client";
import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowUp, Sparkles } from "lucide-react";
import { VoiceButton } from "./voice-button";
import house from "@/assets/chantier.webp";
import { askAssistant } from "@/lib/assistant";

/** Accueil : bonjour, résumé de la situation, barre de l'assistant. Sur téléphone, le bouton vocal du bas remplace la barre. */
export function HomeHero({ greeting, name, date, brief, ai, questions, links }: { greeting: string; name: string; date: string; brief: React.ReactNode; ai: boolean; questions: string[]; links: { href: string; label: string }[] }) {
  const [text, setText] = useState("");
  const ask = (q: string) => {
    if (!q.trim()) return;
    askAssistant(q.trim());
    setText("");
  };
  return (
    <section className="relative mb-4 md:card md:overflow-hidden md:bg-linear-to-r md:from-paper md:from-45% md:to-accent-soft">
      {/* Rendu 3D maison, sans marque ni lieu réel. Absent du téléphone, où la synthèse passe d'abord. */}
      <Image src={house} alt="" aria-hidden priority sizes="520px" className="pointer-events-none absolute -bottom-3 right-0 hidden h-[108%] w-auto max-w-none [mask-image:linear-gradient(to_right,transparent,#000_18%)] lg:block" />
      <div className="relative md:px-7 md:py-6 lg:max-w-[58%]">
        <p className="text-sm text-muted first-letter:uppercase">{date}</p>
        <h1 className="mt-0.5 text-[1.75rem] font-semibold leading-tight md:text-4xl">{greeting} {name}</h1>
        <p className="mt-1.5 text-[15px] leading-relaxed text-ink-2 md:text-base [&_b]:font-semibold [&_b]:text-ink">{brief}</p>
        {ai && (
          <div className="hidden md:block">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                ask(text);
              }}
              className="mt-4 flex items-center gap-2 rounded-2xl border border-line-2 bg-paper py-1.5 pl-4 pr-1.5 shadow-sm focus-within:border-accent focus-within:ring-2 focus-within:ring-accent-soft"
            >
              <Sparkles size={18} className="shrink-0 text-accent" aria-hidden />
              <input value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} enterKeyHint="send" aria-label="Demander à l'assistant" placeholder="Demandez, ou dictez ce qu'il faut faire" className="min-w-0 flex-1 bg-transparent py-1.5 text-base outline-none placeholder:text-muted" />
              <VoiceButton onText={(t) => setText((v) => (v ? `${v} ${t}` : t))} />
              <button type="submit" aria-label="Envoyer" className="press flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand text-brand-ink">
                <ArrowUp size={18} aria-hidden />
              </button>
            </form>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {questions.map((q) => (
                <button key={q} type="button" onClick={() => ask(q)} className="press rounded-full border border-line bg-paper px-3 py-1 text-left text-[13px] text-ink-2 hover:border-line-2 hover:text-ink">{q}</button>
              ))}
            </div>
          </div>
        )}
        {links.length > 0 && (
          <nav aria-label="Raccourcis" className="mt-4 hidden flex-wrap items-center gap-x-5 gap-y-2 text-sm md:flex">
            {links.map((l) => <Link key={l.href} href={l.href} className="font-medium text-accent hover:underline">{l.label}</Link>)}
          </nav>
        )}
      </div>
    </section>
  );
}

/** Envoie une demande toute prête à l'assistant, qui propose avant d'agir. */
export function AskButton({ text, children }: { text: string; children: React.ReactNode }) {
  return <button type="button" onClick={() => askAssistant(text)} className="press inline-flex items-center gap-1.5 rounded-lg bg-ink px-3 py-1.5 text-[13px] font-medium text-white"><Sparkles size={14} aria-hidden />{children}</button>;
}
