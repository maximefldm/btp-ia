"use client";
import { createContext, use, useState } from "react";
import clsx from "clsx";
import { emojiFile, splitEmoji } from "@/lib/messages";

/** Vrai sur iPhone, iPad et Mac : le système dessine lui-même les emojis d'Apple, que nous n'avons pas le droit de distribuer. */
const System = createContext(false);
export function EmojiSystem({ apple, children }: { apple: boolean; children: React.ReactNode }) {
  return <System value={apple}>{children}</System>;
}

/** Un emoji : celui d'Apple sur ses appareils, sinon le dessin en relief servi par l'application (public/emojis). */
export function Emoji({ e, className }: { e: string; className?: string }) {
  const system = use(System);
  const [missing, setMissing] = useState(false);
  if (system || missing) return <span className={clsx("emoji-text", className)}>{e}</span>;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- petit dessin déjà à la bonne taille
    <img src={`/emojis/${emojiFile(e)}.webp`} alt={e} draggable={false} loading="lazy" decoding="async" className={clsx("emoji", className)}
      ref={(el) => { if (el?.complete && !el.naturalWidth && el.currentSrc) setMissing(true); }} onError={() => setMissing(true)} />
  );
}

export function EmojiText({ children }: { children: string }) {
  return splitEmoji(children).map((s, i) => (i % 2 ? <Emoji key={i} e={s} /> : s));
}
