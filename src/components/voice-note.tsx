"use client";
import { useEffect, useRef, useState } from "react";
import { Pause, Play, Send, Trash2 } from "lucide-react";
import { clock, VOICE_BARS, VOICE_MAX_SECONDS } from "@/lib/messages";

export interface VoiceClip { file: File; seconds: number; peaks: number[] }

/** Ramène la forme du son à un nombre fixe de barres, la plus forte à 100. */
function toBars(levels: number[]) {
  if (!levels.length) return [];
  const n = Math.min(VOICE_BARS, levels.length), top = Math.max(...levels, 0.05);
  return Array.from({ length: n }, (_, i) => Math.round((Math.max(...levels.slice(Math.floor((i * levels.length) / n), Math.max(Math.floor(((i + 1) * levels.length) / n), Math.floor((i * levels.length) / n) + 1))) / top) * 100));
}

/** Barre d'enregistrement : prend la place de la saisie tant que la personne parle. */
export function VoiceRecorder({ onSend, onClose, bitrate }: { bitrate?: number; onSend: (c: VoiceClip) => void; onClose: (error?: string) => void }) {
  const [seconds, setSeconds] = useState(0);
  const [levels, setLevels] = useState<number[]>([]);
  const finish = useRef<(send: boolean) => void>(() => {});
  const cb = useRef({ onSend, onClose });
  useEffect(() => { cb.current = { onSend, onClose }; });

  useEffect(() => {
    let gone = false, send = false, timer: ReturnType<typeof setInterval> | undefined, stream: MediaStream | undefined, audio: AudioContext | undefined, rec: MediaRecorder | undefined;
    const release = () => {
      clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
      void audio?.close().catch(() => {});
      audio = undefined;
    };
    void (async () => {
      if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices) return cb.current.onClose("Cet appareil n'enregistre pas la voix.");
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, noiseSuppression: true, echoCancellation: true, autoGainControl: true } });
      } catch {
        return gone ? undefined : cb.current.onClose("Micro indisponible ou refusé. Autorisez-le dans les réglages.");
      }
      if (gone) return release();
      const type = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((t) => MediaRecorder.isTypeSupported(t));
      const bits: Blob[] = [], heard: number[] = [], start = performance.now();
      rec = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), ...(bitrate ? { audioBitsPerSecond: bitrate } : {}) });
      audio = new AudioContext();
      const ear = audio.createAnalyser(), wave = new Uint8Array(1024);
      ear.fftSize = 1024;
      audio.createMediaStreamSource(stream).connect(ear);
      rec.ondataavailable = (e) => e.data.size && bits.push(e.data);
      rec.onstop = () => {
        const length = Math.min(VOICE_MAX_SECONDS, (performance.now() - start) / 1000);
        release();
        if (gone && !send) return;
        const mime = rec!.mimeType || type || "audio/webm";
        if (send && bits.length && length >= 0.6) cb.current.onSend({ file: new File(bits, mime.includes("mp4") ? "message-vocal.m4a" : "message-vocal.weba", { type: mime }), seconds: Math.round(length * 10) / 10, peaks: toBars(heard) });
        cb.current.onClose(send && length < 0.6 ? "Message trop court : appuyez, parlez, puis envoyez." : undefined);
      };
      finish.current = (s) => { send = s; if (rec!.state !== "inactive") rec!.stop(); };
      // Micro coupé par un appel : ce qui a été dit part quand même, comme si la personne avait envoyé.
      stream.getTracks()[0].addEventListener("ended", () => finish.current(true));
      rec.start(1000);
      timer = setInterval(() => {
        ear.getByteTimeDomainData(wave);
        heard.push(Math.sqrt(wave.reduce((n, v) => n + ((v - 128) / 128) ** 2, 0) / wave.length));
        setLevels(heard.slice(-60));
        const s = (performance.now() - start) / 1000;
        setSeconds(s);
        if (s >= VOICE_MAX_SECONDS) finish.current(true);
      }, 100);
    })();
    return () => {
      gone = true;
      if (rec && rec.state !== "inactive") rec.stop();
      else release();
    };
  }, []);

  return (
    <div className="flex h-12 items-center gap-2" role="group" aria-label="Enregistrement d'un message vocal">
      <button type="button" onClick={() => { finish.current(false); onClose(); }} aria-label="Supprimer l'enregistrement" className="press flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-danger"><Trash2 size={20} aria-hidden /></button>
      <div className="flex h-11 min-w-0 flex-1 items-center gap-3 rounded-full bg-bubble-in px-4">
        <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full bg-danger" />
        <span role="timer" className="w-9 shrink-0 text-sm font-medium tabular-nums">{clock(seconds)}</span>
        <span aria-hidden className="flex h-7 min-w-0 flex-1 items-center justify-end gap-[2px] overflow-hidden">
          {levels.map((l, i) => <span key={i} className="w-[3px] shrink-0 rounded-full bg-accent" style={{ height: `${Math.min(100, 12 + l * 420)}%` }} />)}
        </span>
      </div>
      <button type="button" onClick={() => finish.current(true)} aria-label="Envoyer le message vocal" className="press flex h-12 w-12 shrink-0 items-center justify-center rounded-full brand-fill"><Send size={20} aria-hidden /></button>
    </div>
  );
}

const FLAT = Array.from({ length: VOICE_BARS }, () => 30);
const SPEEDS = [1, 1.5, 2];
let playing: HTMLAudioElement | null = null;

/** Lecture d'un message vocal : la forme du son sert de barre d'avancement. Un seul vocal à la fois. */
export function VoicePlayer({ src, seconds, peaks, mine }: { src: string; seconds?: number; peaks?: number[]; mine: boolean }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [on, setOn] = useState(false);
  const [at, setAt] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [length, setLength] = useState(seconds ?? 0);
  const [failed, setFailed] = useState(false);
  const bars = peaks?.length ? peaks : FLAT;
  const done = length ? at / length : 0;
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setAt(audio.current?.currentTime ?? 0), 100);
    return () => clearInterval(t);
  }, [on]);

  function toggle() {
    const a = audio.current!;
    if (!a.paused) return a.pause();
    if (playing !== a) playing?.pause();
    playing = a;
    a.playbackRate = speed;
    a.play().catch((e: Error) => e.name !== "AbortError" && setFailed(true));
  }
  return (
    <div className="flex w-64 max-w-full items-center gap-2.5 py-1">
      <audio ref={audio} src={src} preload="none" onPlay={() => { setOn(true); setFailed(false); }} onPause={() => setOn(false)} onEnded={(e) => { setOn(false); setAt(0); e.currentTarget.currentTime = 0; }} onDurationChange={(e) => !seconds && Number.isFinite(e.currentTarget.duration) && setLength(e.currentTarget.duration)} />
      <button type="button" onClick={toggle} aria-label={on ? "Mettre en pause" : "Écouter le message vocal"} className={`press flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${mine ? "bg-ink text-bubble-out" : "brand-fill"}`}>
        {on ? <Pause size={18} fill="currentColor" aria-hidden /> : <Play size={18} fill="currentColor" className="ml-0.5" aria-hidden />}
      </button>
      <div className="min-w-0 flex-1">
        <div className="relative flex h-7 items-center gap-[2px] rounded has-focus-visible:outline-2 has-focus-visible:outline-accent">
          {bars.map((p, i) => <span key={i} aria-hidden className={`min-w-0 flex-1 rounded-full ${i / bars.length < done ? (mine ? "bg-ink" : "bg-accent") : "bg-[var(--bubble-muted)] opacity-55"}`} style={{ height: `${Math.max(12, p)}%` }} />)}
          <input type="range" min={0} max={length || 1} step={0.1} value={Math.min(at, length || 1)} disabled={!length} aria-label="Position dans le message vocal" aria-valuetext={clock(at)} onChange={(e) => { const t = Number(e.target.value); setAt(t); if (audio.current) audio.current.currentTime = t; }} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
        </div>
        <p className="text-[11px] tabular-nums text-[var(--bubble-muted)]">{failed ? "Lecture impossible" : on || at ? clock(at) : length ? clock(length) : "Vocal"}</p>
      </div>
      <button type="button" onClick={() => { const s = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]; setSpeed(s); if (audio.current) audio.current.playbackRate = s; }} aria-label={`Vitesse de lecture : ${speed}`} className="press mb-3 h-7 w-10 shrink-0 rounded-full bg-ink/10 text-xs font-semibold tabular-nums">{String(speed).replace(".", ",")}×</button>
    </div>
  );
}
