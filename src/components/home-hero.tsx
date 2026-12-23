"use client";
import { useState } from "react";
import Link from "next/link";
import { ArrowUp, Sparkles } from "lucide-react";
import { VoiceButton } from "./voice-button";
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
    <section className="card relative mb-5 overflow-hidden p-5 sm:p-7">
      <BuildingArt className="pointer-events-none absolute bottom-0 right-0 hidden h-full w-auto lg:block" />
      <div className="relative lg:max-w-[62%]">
        <p className="text-sm text-muted first-letter:uppercase">{date}</p>
        <h1 className="mt-1 text-[1.7rem] font-semibold leading-tight sm:text-4xl">{greeting} {name}</h1>
        <p className="mt-1 text-base text-ink-2 sm:text-lg">{ai ? "Comment puis-je vous aider aujourd'hui ?" : "Voici votre journée."}</p>
        {ai && voice && <VoiceCommand {...voice} />}
        {ai && (
          <>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                ask(text);
              }}
              className="mt-5 flex items-center gap-2 rounded-2xl border border-line-2 bg-paper py-2 pl-4 pr-2 shadow-[0_6px_20px_-10px_rgba(25,40,65,0.25)] focus-within:border-accent"
            >
              <Sparkles size={18} className="shrink-0 text-accent" aria-hidden />
              <input value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} enterKeyHint="send" aria-label="Demander à l'assistant" placeholder="Posez votre question" className="min-w-0 flex-1 bg-transparent py-1.5 text-base outline-none placeholder:text-muted" />
              <VoiceButton onText={(t) => setText((v) => (v ? `${v} ${t}` : t))} />
              <button type="submit" disabled={!text.trim()} aria-label="Envoyer" className="press flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-ink text-white disabled:opacity-35">
                <ArrowUp size={18} aria-hidden />
              </button>
            </form>
            <div className="mt-3 flex flex-wrap gap-2">
              {questions.map((q) => (
                <button key={q} type="button" onClick={() => ask(q)} className="press rounded-full border border-line bg-paper px-3 py-1.5 text-left text-[13px] text-ink-2 hover:border-line-2 hover:bg-soft">{q}</button>
              ))}
            </div>
          </>
        )}
        {links.length > 0 && (
          <nav aria-label="Raccourcis" className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-line pt-4 text-sm">
            {links.map((l) => <Link key={l.href} href={l.href} className="font-medium text-accent hover:underline">{l.label}</Link>)}
          </nav>
        )}
      </div>
    </section>
  );
}

/** Façade cotée, dessinée comme sur un plan. Décor fixe. */
function BuildingArt({ className }: { className?: string }) {
  const line = "#8a9db3", thin = "#b9c6d4";
  return (
    <svg viewBox="0 0 430 300" className={className} fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <defs>
        <pattern id="papier" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0V20" stroke="#e6ecf2" strokeWidth="1" /></pattern>
        <linearGradient id="fondu"><stop offset="0" stopColor="#fff" stopOpacity="0" /><stop offset="0.45" stopColor="#fff" /></linearGradient>
        <mask id="bord"><rect width="430" height="300" fill="url(#fondu)" /></mask>
      </defs>
      <rect width="430" height="300" fill="url(#papier)" mask="url(#bord)" />
      {/* Grue */}
      <g stroke={thin} strokeWidth="1.5">
        <path d="M120 262V44M132 262V44M120 60l12 14-12 14 12 14-12 14 12 14-12 14 12 14-12 14 12 14-12 14 12 14-12 14 12 14-12 14" />
        <path d="M70 44H300M126 22 70 44M126 22 300 44M132 44V22h-12v22M150 44l12-17M180 44l12-13M210 44l10-9M240 44l8-6" />
        <path d="M262 44V84M256 84h12l-6 8z" />
        <rect x="70" y="44" width="22" height="16" fill="#e3e9f0" />
      </g>
      {/* Maison */}
      <g stroke={line} strokeWidth="2">
        <path d="M180 262V160H380V262Z" fill="#f3f6f9" />
        <path d="M166 162 232 104H328L394 162Z" fill="#ead9c9" />
        <path d="M302 104V84h20v20" fill="#dfe6ee" />
        <path d="M284 262V198h40v64Z" fill="#c9a37f" />
        <rect x="204" y="188" width="54" height="38" fill="#d3e1ee" /><path d="M231 188v38M204 207h54" />
        <rect x="342" y="188" width="24" height="38" fill="#d3e1ee" />
        <circle cx="317" cy="232" r="1.5" fill={line} />
      </g>
      <g stroke="#d9c2ab" strokeWidth="1"><path d="M221 114H339M209 125H351M196 136H364M184 147H377" /></g>
      {/* Sol et cotes */}
      <path d="M60 262H430" stroke={line} strokeWidth="2" />
      <g stroke={thin} strokeWidth="1.2">
        <path d="M180 270v16M380 270v16M180 279H380M176 283l8-8M376 283l8-8" />
        <path d="M400 160h16M400 262h16M408 160V262M404 164l8-8M404 266l8-8" />
      </g>
      <g fill="#7b8ea4" fontSize="10" stroke="none"><text x="280" y="275" textAnchor="middle">12,40</text><text x="403" y="214" textAnchor="middle" transform="rotate(-90 403 214)">2,70</text></g>
    </svg>
  );
}
