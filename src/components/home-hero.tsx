"use client";
import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowUp, Sparkles } from "lucide-react";
import { VoiceButton } from "./voice-button";
import hero from "@/assets/chantier.webp";
import heroPhone from "@/assets/chantier-telephone.webp";
import { VoiceCommand, type VoiceProps } from "./voice-command";
import { askAssistant } from "@/lib/assistant";

/** Accueil : bonjour, barre de l'assistant et raccourcis. La question s'ouvre dans le panneau de l'assistant. */
export function HomeHero({ greeting, name, date, ai, voice, questions, links }: { voice?: VoiceProps; greeting: string; name: string; date: string; ai: boolean; questions: string[]; links: { href: string; label: string }[] }) {
  const [text, setText] = useState("");
  const ask = (q: string) => {
    if (!q.trim()) return;
    askAssistant(q.trim());
    setText("");
  };
  return (
    <section className="dark-zone relative mb-4 overflow-hidden rounded-[18px]">
      {/* Rendu 3D maison, sans marque ni lieu réel. Téléphone : au-dessus du texte ; ordinateur : à droite. */}
      <div aria-hidden className="relative h-52 sm:absolute sm:inset-0 sm:h-auto">
        <Image src={heroPhone} alt="" fill priority sizes="100vw" className="object-cover object-[45%_62%] sm:hidden" />
        <Image src={hero} alt="" fill priority sizes="(min-width: 1280px) 1216px, 100vw" className="hidden object-cover object-right sm:block" />
        <div className="absolute inset-0 bg-linear-to-t from-night via-night/10 to-transparent sm:bg-linear-to-r sm:from-night sm:from-25% sm:via-night/50 sm:via-50% sm:to-transparent sm:to-70%" />
      </div>
      <div className="relative -mt-9 px-5 pb-5 sm:mt-0 sm:px-8 sm:py-9 lg:max-w-[50%]">
        <p className="text-sm text-muted first-letter:uppercase">{date}</p>
        <h1 className="mt-1 text-[2rem] font-semibold leading-tight sm:text-[2.6rem]">{greeting} {name}</h1>
        <p className="mt-1 text-base text-ink-2 sm:text-lg">{ai ? "Comment puis-je vous aider aujourd'hui ?" : "Voici votre journée."}</p>
        {ai && voice && <VoiceCommand {...voice} />}
        {ai && (
          <>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                ask(text);
              }}
              className="light-zone mt-5 flex items-center gap-2 rounded-2xl bg-paper py-2 pl-4 pr-2 focus-within:ring-2 focus-within:ring-brand"
            >
              <Sparkles size={18} className="shrink-0" aria-hidden />
              <input value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} enterKeyHint="send" aria-label="Demander à l'assistant" placeholder="Posez votre question" className="min-w-0 flex-1 bg-transparent py-1.5 text-base outline-none placeholder:text-muted" />
              <VoiceButton onText={(t) => setText((v) => (v ? `${v} ${t}` : t))} />
              <button type="submit" aria-label="Envoyer" className="press flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand text-ink">
                <ArrowUp size={18} aria-hidden />
              </button>
            </form>
            <div className="mt-3 flex flex-wrap gap-2">
              {questions.map((q) => (
                <button key={q} type="button" onClick={() => ask(q)} className="press rounded-full border border-line-2 bg-night/70 px-3 py-1.5 text-left text-[13px] text-ink-2 hover:border-muted hover:text-ink">{q}</button>
              ))}
            </div>
          </>
        )}
        {links.length > 0 && (
          <nav aria-label="Raccourcis" className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
            {links.map((l) => <Link key={l.href} href={l.href} className="font-semibold text-accent">{l.label}</Link>)}
          </nav>
        )}
      </div>
    </section>
  );
}
