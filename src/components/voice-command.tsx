"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { isNative } from "@/lib/native";
import { Keyboard, Mic, Square, X } from "lucide-react";
import clsx from "clsx";
import { toWav } from "@/lib/wav";
import { openAssistant } from "@/lib/assistant";
import { ActionForm } from "./action-form";
import { AssistantActions, type AssistantAction } from "./assistant-actions";
import { AssistantTrustForm } from "./assistant-trust";
import type { TrustProps } from "./chat-panel";
import { getCtor, type Recognition } from "./voice-button";
import { noteRecipients, sendNoteAction } from "@/app/_actions/ai";

/** ready : un modèle d'IA répond. server : transcription par le serveur, sinon dictée du navigateur. */
export type VoiceProps = { ready: boolean; server: boolean; leader: boolean; confidence: TrustProps };

/** 2 minutes, limite d'envoi de l'hébergeur en WAV. */
const MAX_SECONDS = 120;
type Step = "trust" | "listening" | "transcribing" | "working" | "done" | "stopped";
type Recorder = { stop: () => void; cancel: () => void };

/**
 * Gros bouton de l'accueil sur téléphone, sous le pouce, toujours visible au-dessus des onglets : on appuie, on parle, on appuie de nouveau, l'assistant agit.
 * Plein écran pendant l'échange, avec de grandes cibles pour des doigts gantés.
 */
export function VoiceCommand({ ready, server, leader, confidence }: VoiceProps) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const recorder = useRef<Recorder | null>(null);
  // Chaque échange a son numéro : une réponse arrivée après fermeture est ignorée.
  const turn = useRef(0);
  const [step, setStep] = useState<Step>("stopped");
  const [seconds, setSeconds] = useState(0);
  const [heard, setHeard] = useState("");
  const [reply, setReply] = useState("");
  const [actions, setActions] = useState<AssistantAction[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [audio, setAudio] = useState<Blob | null>(null);
  const [chosen, setChosen] = useState(false);
  const mustChoose = !!confidence.groups.length && !confidence.trust && !chosen;

  useEffect(() => () => recorder.current?.cancel(), []);
  useEffect(() => {
    if (step !== "listening") return;
    if (seconds >= MAX_SECONDS) return recorder.current?.stop();
    const t = setTimeout(() => setSeconds((s) => s + 1), 1000);
    return () => clearTimeout(t);
  }, [step, seconds]);

  const fail = (message: string) => {
    setError(message);
    setStep("stopped");
  };

  function open() {
    dialog.current?.showModal();
    if (mustChoose) setStep("trust");
    else void listen();
  }
  function close() {
    turn.current++;
    recorder.current?.cancel();
    recorder.current = null;
    setConversationId(null);
    dialog.current?.close();
  }

  async function listen() {
    const id = ++turn.current;
    recorder.current?.cancel();
    recorder.current = null;
    setHeard("");
    setReply("");
    setActions([]);
    setError(null);
    setAudio(null);
    setSeconds(0);
    try {
      const r = server ? await recordAudio((blob) => turn.current === id && void transcribe(blob, id)) : dictate({ onText: (t) => turn.current === id && setHeard(t), onEnd: (t, err) => turn.current === id && (t ? void ask(t, id) : fail(err ?? "Je n'ai rien entendu. Rapprochez le téléphone et réessayez.")) });
      if (turn.current !== id) return r.cancel();
      recorder.current = r;
      setStep("listening");
    } catch (e) {
      if (turn.current === id) fail(e instanceof Error && e.name === "Error" ? e.message : "Micro refusé ou indisponible. Autorisez-le dans les réglages du téléphone.");
    }
  }

  async function transcribe(blob: Blob, id: number) {
    setAudio(blob);
    setError(null);
    setStep("transcribing");
    try {
      const fd = new FormData();
      fd.set("audio", await toWav(blob));
      const res = await fetch("/api/ai/voice", { method: "POST", body: fd });
      const data = await res.json();
      if (turn.current !== id) return;
      if (!res.ok) return fail(data.error ?? "La transcription a échoué.");
      setAudio(null);
      setHeard(data.text);
      await ask(data.text, id);
    } catch {
      if (turn.current === id) fail("Pas de réseau. Votre phrase est gardée tant que cet écran reste ouvert.");
    }
  }

  async function ask(text: string, id: number) {
    setHeard(text);
    if (!ready) return setStep("stopped");
    setStep("working");
    try {
      const res = await fetch("/api/ai/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ conversationId, message: text, voice: true }) });
      const data = await res.json();
      if (res.ok) router.refresh();
      if (turn.current !== id) return;
      if (!res.ok) return fail(data.error ?? "L'assistant n'a pas pu répondre.");
      setConversationId(data.conversationId);
      setReply(data.reply);
      setActions(data.actions ?? []);
      setStep("done");
    } catch {
      // La demande a pu arriver : ne pas la relancer toute seule.
      if (turn.current === id) fail("Connexion perdue pendant la réponse. Vérifiez si c'est fait avant de recommencer.");
    }
  }

  const busy = step === "transcribing" || step === "working";
  return (
    <div className="fixed inset-x-0 bottom-[calc(3.75rem+var(--safe-bottom))] z-10 border-t border-line bg-side px-4 pb-1 pt-3 md:hidden">
      <div className="flex gap-2">
        <button type="button" onClick={open} className="press flex h-15 flex-1 items-center justify-center gap-3 rounded-[18px] brand-fill text-lg font-semibold">
          <Mic size={26} aria-hidden /> Appuyer et parler
        </button>
        <button type="button" onClick={openAssistant} aria-label="Écrire à l'assistant" className="press flex h-15 w-15 shrink-0 items-center justify-center rounded-[18px] border border-line-2 bg-paper">
          <Keyboard size={24} aria-hidden />
        </button>
      </div>

      <dialog ref={dialog} onCancel={(e) => { e.preventDefault(); close(); }} aria-label="Parler à l'assistant" className="m-0 h-dvh max-h-none w-full max-w-none bg-canvas p-0 text-ink">
        <div className="flex h-full flex-col px-5 pb-[max(1.25rem,var(--safe-bottom))] pt-[max(0.75rem,var(--safe-top))]">
          <div className="flex items-center justify-between">
            <span className="text-base font-semibold">Assistant</span>
            <button type="button" onClick={close} aria-label="Fermer" className="press -mr-2 flex h-12 w-12 items-center justify-center rounded-full"><X size={26} /></button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto py-4" aria-live="polite">
            {step === "trust" && (
              <>
                <h2 className="text-2xl font-semibold">Que peut-il faire seul ?</h2>
                <p className="mb-4 mt-1 text-base text-ink-2">Vous pourrez changer d&apos;avis dans Paramètres, Assistant.</p>
                <AssistantTrustForm groups={confidence.groups} submit="C'est parti" onSaved={() => { setChosen(true); setStep("stopped"); }} />
              </>
            )}
            {step === "listening" && (
              <>
                <h2 className="text-3xl font-semibold">Je vous écoute</h2>
                <p className="mt-1 text-lg tabular-nums text-ink-2">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</p>
                {!heard && <p className="mt-6 text-lg text-ink-2">{leader ? "« Dis à Karim de passer chez Point P avant 8 heures »" : "« Dis au patron que le chantier est terminé, on part »"}</p>}
              </>
            )}
            {heard && <p className="mt-2 text-xl font-medium leading-snug [overflow-wrap:anywhere]">« {heard} »</p>}
            {busy && <p className="mt-4 text-lg text-ink-2">{step === "transcribing" ? "J'écris ce que vous avez dit…" : "Je m'en occupe…"}</p>}
            {step === "done" && (
              <>
                <p className="mt-4 whitespace-pre-wrap text-lg leading-relaxed">{reply}</p>
                {actions.length > 0 && conversationId && <AssistantActions large actions={actions} conversationId={conversationId} />}
              </>
            )}
            {error && <p role="alert" className="mt-4 text-lg text-danger">{error}</p>}
            {step === "stopped" && audio && <button type="button" onClick={() => void transcribe(audio, ++turn.current)} className="press mt-4 h-14 w-full rounded-xl border border-line-2 text-lg font-semibold">Renvoyer ma phrase</button>}
            {step === "stopped" && heard && <SendNote key={heard} text={heard} ready={ready} />}
            {step === "stopped" && !heard && !error && !audio && <p className="text-lg text-ink-2">Appuyez sur le micro et parlez normalement.</p>}
          </div>

          {step !== "trust" && (
            <button
              type="button"
              disabled={busy}
              onClick={() => (step === "listening" ? recorder.current?.stop() : void listen())}
              className={clsx("press flex h-24 w-full shrink-0 items-center justify-center gap-3 rounded-2xl text-xl font-semibold text-white disabled:opacity-40", step === "listening" ? "bg-danger-fill" : "bg-brand")}
            >
              {step === "listening" ? <><Square size={28} fill="currentColor" aria-hidden /> J&apos;ai fini</> : <><Mic size={30} aria-hidden /> {step === "done" ? "Répondre" : "Parler"}</>}
            </button>
          )}
        </div>
      </dialog>
    </div>
  );
}

/** Sans réponse de l'IA, la phrase n'est pas perdue : elle part telle quelle à la personne choisie. */
function SendNote({ text, ready }: { text: string; ready: boolean }) {
  const [people, setPeople] = useState<Awaited<ReturnType<typeof noteRecipients>> | null>(null);
  useEffect(() => {
    let on = true;
    noteRecipients().then((p) => on && setPeople(p), () => on && setPeople([]));
    return () => { on = false; };
  }, []);
  if (!people?.length) return ready || !people ? null : <p className="mt-4 text-lg text-ink-2">L&apos;assistant n&apos;est pas encore activé.</p>;
  return (
    <div className="mt-5 rounded-xl border border-line p-4">
      <p className="mb-3 text-base font-semibold">{ready ? "L'envoyer comme message ?" : "L'assistant n'est pas encore activé. L'envoyer comme message ?"}</p>
      <ActionForm action={sendNoteAction} submit="Envoyer" className="space-y-3">
        <select name="to" aria-label="Destinataire" className="min-h-12 w-full rounded-lg border border-line-2 bg-paper px-3">
          {people.map((p) => <option key={p.membershipId} value={p.membershipId}>{p.name}{p.role === "owner" ? " (patron)" : ""}</option>)}
        </select>
        <textarea name="body" defaultValue={text} rows={3} maxLength={4000} aria-label="Message" className="w-full rounded-lg border border-line-2 bg-paper p-3" />
      </ActionForm>
    </div>
  );
}

async function recordAudio(onDone: (blob: Blob) => void): Promise<Recorder> {
  if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices) throw new Error("Ce navigateur n'enregistre pas la voix.");
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, noiseSuppression: true, echoCancellation: true, autoGainControl: true } });
  const release = () => stream.getTracks().forEach((t) => t.stop());
  try {
    const type = ["audio/webm;codecs=opus", "audio/mp4"].find((t) => MediaRecorder.isTypeSupported(t));
    const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    const chunks: Blob[] = [];
    let cancelled = false;
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      release();
      if (!cancelled) onDone(new Blob(chunks, { type: rec.mimeType }));
    };
    rec.start();
    const stop = () => rec.state !== "inactive" && rec.stop();
    return { stop, cancel: () => { cancelled = true; stop(); } };
  } catch (e) {
    release();
    throw e;
  }
}

function dictate({ onText, onEnd }: { onText: (text: string) => void; onEnd: (text: string, error?: string) => void }): Recorder {
  const Ctor = getCtor();
  if (!Ctor) throw new Error(isNative() ? "La dictée n'est pas encore activée. Écrivez votre demande." : "Ce navigateur ne sait pas dicter. Ouvrez l'application avec Chrome ou Safari.");
  const r: Recognition = new Ctor();
  let text = "";
  let error: string | undefined;
  let cancelled = false;
  r.lang = "fr-FR";
  r.interimResults = true;
  r.continuous = true;
  r.onresult = (e) => {
    text = Array.from({ length: e.results.length }, (_, i) => e.results[i][0].transcript).join(" ").replace(/\s+/g, " ").trim();
    onText(text);
  };
  r.onerror = (e) => {
    if (e.error === "not-allowed" || e.error === "service-not-allowed") error = "Micro refusé. Autorisez-le dans les réglages du téléphone.";
    else if (e.error === "network") error = "Pas de réseau : la dictée ne peut pas fonctionner.";
  };
  r.onend = () => !cancelled && onEnd(text, error);
  r.start();
  return { stop: () => r.stop(), cancel: () => { cancelled = true; r.stop(); } };
}
