"use client";
import { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import clsx from "clsx";
import { canDictate, dictate, getCtor } from "@/lib/dictation";
import { openMicrophone } from "@/lib/microphone";

/** Page servie avec la transcription du serveur (posé par le cadre de l'application). */
const serverSpeech = () => !!document.querySelector("[data-speech]");

/**
 * Dictée en français : le texte reconnu est ajouté au message. Le navigateur peut faire transcrire
 * la voix par son éditeur (Google pour Chrome, Apple pour Safari) : c'est indiqué dans l'infobulle.
 * Sans dictée dans le navigateur (Firefox), la phrase passe par la transcription de BTP IA quand elle est activée.
 */
export function VoiceButton({ onText, disabled, large }: { onText: (text: string) => void; disabled?: boolean; large?: boolean }) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<{ stop: () => void; cancel: () => void } | null>(null);
  const write = useRef(onText);
  useEffect(() => { write.current = onText; });

  useEffect(() => {
    const t = setTimeout(() => setSupported(canDictate() || serverSpeech()), 0);
    return () => {
      clearTimeout(t);
      rec.current?.cancel();
    };
  }, []);

  if (!supported) return null;

  async function toggle() {
    if (listening) return rec.current?.stop();
    setError(null);
    setListening(true);
    const end = (text: string, err?: string) => {
      setListening(false);
      if (text) write.current(text);
      if (err) setError(err);
    };
    try {
      rec.current = getCtor() ? browser(end) : serverSpeech() ? await viaServer(end) : dictate({ onText: () => {}, onEnd: end });
    } catch (e) {
      end("", e instanceof Error ? e.message : "Micro indisponible");
    }
  }

  /** Les mots arrivent dans le champ au fur et à mesure. */
  function browser(end: (text: string, err?: string) => void) {
    const r = new (getCtor()!)();
    r.lang = "fr-FR";
    r.interimResults = false;
    r.continuous = true;
    r.onresult = (e) => {
      let text = "";
      for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) text += e.results[i][0].transcript;
      if (text.trim()) write.current(text.trim());
    };
    r.onerror = (e) => setError(e.error === "not-allowed" ? "Micro refusé dans les réglages" : e.error === "no-speech" ? null : "Dictée interrompue");
    r.onend = () => end("");
    r.start();
    return { stop: () => r.stop(), cancel: () => { r.onend = null; r.stop(); } };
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
      {error && <span role="alert" className="absolute bottom-full right-0 z-10 mb-1 w-max max-w-60 rounded-lg bg-danger-soft px-2 py-1 text-xs text-danger">{error}</span>}
    </>
  );
}

/** Une phrase, jusqu'au silence ou à l'appui, transcrite par BTP IA. */
async function viaServer(end: (text: string, err?: string) => void) {
  const ctx = new AudioContext();
  const close = () => { mic.close(); void ctx.close().catch(() => {}); };
  const mic = await openMicrophone(ctx, {
    start: () => {},
    nothing: () => {},
    lost: () => { close(); end("", "Micro coupé"); },
    phrase: async (wav) => {
      close();
      const fd = new FormData();
      fd.set("audio", wav);
      const res = await fetch("/api/ai/voice", { method: "POST", body: fd }).catch(() => null);
      const data = await res?.json().catch(() => null);
      end(data?.text ?? "", res?.ok ? undefined : (data?.error ?? "Pas de réseau"));
    },
  }).catch((e) => { void ctx.close().catch(() => {}); throw e; });
  mic.listen();
  return { stop: () => { if (!mic.finish()) { close(); end(""); } }, cancel: close };
}
