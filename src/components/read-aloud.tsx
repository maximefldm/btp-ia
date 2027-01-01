"use client";
import { useEffect, useState } from "react";
import { Square, Volume2 } from "lucide-react";

/** Lecture à voix haute par l'appareil lui-même : rien n'est envoyé, et cela marche avec les mains prises. */
export function ReadAloud({ text }: { text: string }) {
  const [ready, setReady] = useState(false);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setReady("speechSynthesis" in window), 0);
    return () => { clearTimeout(t); window.speechSynthesis?.cancel(); };
  }, []);
  if (!ready) return null;
  const toggle = () => {
    speechSynthesis.cancel();
    if (on) return setOn(false);
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "fr-FR";
    u.onend = u.onerror = () => setOn(false);
    speechSynthesis.speak(u);
    setOn(true);
  };
  return <button type="button" onClick={toggle} aria-pressed={on} className="press mt-2 inline-flex items-center gap-2 rounded-lg border border-line-2 px-3 py-1.5 text-sm font-medium">{on ? <Square size={15} aria-hidden /> : <Volume2 size={15} aria-hidden />}{on ? "Arrêter" : "Écouter"}</button>;
}
