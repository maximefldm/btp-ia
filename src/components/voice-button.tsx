"use client";
import { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import clsx from "clsx";
import { isIosApp, isNative } from "@/lib/native";

// API de reconnaissance vocale du navigateur (Chrome, Edge, Safari). Typage minimal : elle n'est pas dans lib.dom.
export interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start(): void;
  stop(): void;
}
type RecognitionCtor = new () => Recognition;
/** L'application Android annonce cette API sans la fournir. */
const noDictation = () => typeof window === "undefined" || (isNative() && !isIosApp());
export const getCtor = () => (noDictation() ? null : ((window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor }).SpeechRecognition ?? (window as unknown as { webkitSpeechRecognition?: RecognitionCtor }).webkitSpeechRecognition ?? null));

/**
 * Dictée en français : le texte reconnu est ajouté au message. Le navigateur peut faire transcrire
 * la voix par son éditeur (Google pour Chrome, Apple pour Safari) : c'est indiqué dans l'infobulle.
 */
export function VoiceButton({ onText, disabled, large }: { onText: (text: string) => void; disabled?: boolean; large?: boolean }) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<Recognition | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setSupported(!!getCtor()), 0);
    return () => {
      clearTimeout(t);
      rec.current?.stop();
    };
  }, []);

  if (!supported) return null;

  function toggle() {
    if (listening) {
      rec.current?.stop();
      return;
    }
    const Ctor = getCtor();
    if (!Ctor) return;
    const r = new Ctor();
    r.lang = "fr-FR";
    r.interimResults = false;
    r.continuous = true;
    r.onresult = (e) => {
      let text = "";
      for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) text += e.results[i][0].transcript;
      if (text.trim()) onText(text.trim());
    };
    r.onerror = (e) => setError(e.error === "not-allowed" ? "Micro refusé dans les réglages" : e.error === "no-speech" ? null : "Dictée interrompue");
    r.onend = () => setListening(false);
    rec.current = r;
    setError(null);
    r.start();
    setListening(true);
  }

  return (
    <>
      <button
        type="button"
        onClick={toggle}
        disabled={disabled}
        aria-pressed={listening}
        aria-label={listening ? "Arrêter la dictée" : "Dicter le message"}
        title={listening ? "Arrêter la dictée" : "Dicter (la transcription peut être faite par l'éditeur du navigateur)"}
        className={clsx("press rounded-lg disabled:opacity-40", large ? "flex size-11 items-center justify-center" : "p-1.5", listening ? "bg-danger-fill text-white" : "text-ink-2 hover:bg-soft")}
      >
        {listening ? <Square size={large ? 20 : 16} /> : <Mic size={large ? 22 : 16} />}
      </button>
      {error && <span role="alert" className="sr-only">{error}</span>}
    </>
  );
}
