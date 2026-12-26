"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { postVoiceMessageAction } from "@/app/_actions/messaging";

const MAX_SECONDS = 180;

/** Enregistre un message vocal (micro du téléphone ou de l'ordinateur) et l'envoie dans la conversation. */
export function VoiceNote({ channelId }: { channelId: string }) {
  const router = useRouter();
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const cancelled = useRef(false);
  const [seconds, setSeconds] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (seconds === null) return;
    if (seconds >= MAX_SECONDS) {
      rec.current?.stop();
      return;
    }
    const t = setTimeout(() => setSeconds((s) => (s === null ? null : s + 1)), 1000);
    return () => clearTimeout(t);
  }, [seconds]);

  async function begin() {
    setError(null);
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices) return setError("Ce navigateur n'enregistre pas l'audio.");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((t) => MediaRecorder.isTypeSupported(t));
      const r = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      chunks.current = [];
      cancelled.current = false;
      r.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        setSeconds(null);
        if (cancelled.current || !chunks.current.length) return;
        const mime = r.mimeType || type || "audio/webm";
        const blob = new Blob(chunks.current, { type: mime });
        const fd = new FormData();
        fd.set("channelId", channelId);
        fd.set("cmid", crypto.randomUUID());
        fd.set("audio", new File([blob], mime.includes("mp4") ? "message-vocal.m4a" : "message-vocal.weba", { type: mime }));
        start(async () => {
          const res = await postVoiceMessageAction(fd);
          if (res?.error) setError(res.error);
          else router.refresh();
        });
      };
      r.start(1000);
      rec.current = r;
      setSeconds(0);
    } catch {
      setError("Micro indisponible ou refusé.");
    }
  }

  const stop = (cancel: boolean) => {
    cancelled.current = cancel;
    rec.current?.stop();
  };

  return (
    <div className="flex items-center gap-2">
      {seconds === null ? (
        <button type="button" onClick={begin} disabled={pending} aria-label="Enregistrer un message vocal" title="Message vocal" className="press rounded-lg border border-line bg-paper px-3 py-2 text-sm disabled:opacity-50">
          {pending ? "Envoi…" : "🎙"}
        </button>
      ) : (
        <>
          <span role="status" className="text-xs text-danger tabular-nums">● {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</span>
          <button type="button" onClick={() => stop(false)} className="press rounded-lg bg-brand px-3 py-2 text-sm text-brand-ink">Envoyer</button>
          <button type="button" onClick={() => stop(true)} className="press rounded-lg border border-line bg-paper px-3 py-2 text-sm">Annuler</button>
        </>
      )}
      {error && <span role="alert" className="text-xs text-danger">{error}</span>}
    </div>
  );
}
