"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AudioLines, Camera, Keyboard, Mic, MicOff, Paperclip, X } from "lucide-react";
import clsx from "clsx";
import { fillForm, onOpenVoiceTalk, openAssistant, openVoiceTalk, readPage, voiceTalkClosed } from "@/lib/assistant";
import { canDictate, dictate, type Dictation } from "@/lib/dictation";
import { openMicrophone, type Microphone } from "@/lib/microphone";
import { createSpeaker, unlockVoice, type Speaker } from "@/lib/speaker";
import { ActionForm } from "./action-form";
import { AssistantActions, type AssistantAction } from "./assistant-actions";
import { AssistantViews } from "./assistant-views";
import type { ChatView } from "@/lib/assistant-views";
import { AssistantTrustForm } from "./assistant-trust";
import type { TrustProps } from "./chat-panel";
import { noteRecipients, sendNoteAction } from "@/app/_actions/ai";

/** ready : un modèle d'IA répond. server : transcription par le serveur, sinon dictée de l'appareil. natural : voix naturelle branchée. */
export type VoiceTalkProps = { ready: boolean; server: boolean; natural: boolean; leader: boolean; confidence: TrustProps };

/** Sans un mot pendant ce temps, le micro se coupe. */
const IDLE_MS = 60_000;
type Step = "trust" | "starting" | "listening" | "hearing" | "transcribing" | "working" | "speaking" | "paused";
const STATE: Record<Step, string> = { trust: "", starting: "J'ouvre le micro…", listening: "Je vous écoute", hearing: "Je vous écoute", transcribing: "Je réfléchis…", working: "Je m'en occupe…", speaking: "Touchez le rond pour me couper", paused: "En pause. Touchez le rond pour reprendre" };

/** Bouton rond « Parler avec l'assistant », pour une zone de saisie. */
export function TalkButton({ conversationId, className, size = 20 }: { conversationId?: string | null; className?: string; size?: number }) {
  return (
    <button type="button" onClick={() => openVoiceTalk(conversationId)} aria-label="Parler avec l'assistant" title="Parler avec l'assistant" className={clsx("press flex items-center justify-center", className ?? "h-10 w-10 rounded-xl bg-brand text-brand-ink")}>
      <AudioLines size={size} aria-hidden />
    </button>
  );
}

/**
 * Conversation à voix haute, plein écran : on parle, l'assistant répond à voix haute, puis écoute de nouveau, sans rien toucher.
 * Mêmes droits, mêmes validations et même conversation que par écrit.
 */
export function VoiceTalk({ ready, server, natural, leader, confidence }: VoiceTalkProps) {
  const router = useRouter();
  const path = usePathname();
  const dialog = useRef<HTMLDialogElement>(null);
  const orb = useRef<HTMLSpanElement>(null);
  const photo = useRef<HTMLInputElement>(null);
  const [step, setStepState] = useState<Step>("paused");
  const [heard, setHeard] = useState("");
  const [reply, setReply] = useState("");
  const [actions, setActions] = useState<AssistantAction[]>([]);
  const [views, setViews] = useState<ChatView[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kept, setKept] = useState<File | null>(null);
  const [files, setFiles] = useState<{ id: string; name: string }[]>([]);
  const [uploading, setUploading] = useState(false);
  const [phoneVoice, setPhoneVoice] = useState(false);
  const [chosen, setChosen] = useState(false);
  const mustChoose = !!confidence.groups.length && !confidence.trust && !chosen;

  // Tout ce que lisent les rappels du micro et de la voix, qui survivent aux rendus.
  const live = useRef({
    step: "paused" as Step,
    turn: 0, // une réponse arrivée après une coupure ou une fermeture est ignorée
    ctx: null as AudioContext | null,
    mic: null as Microphone | null,
    dictation: null as Dictation | null,
    speaker: null as Speaker | null,
    lock: null as WakeLockSentinel | null,
    useServer: server,
    natural,
    lastVoice: 0,
    conversationId: null as string | null,
    spoken: false,
    files: [] as { id: string; name: string }[],
  }).current;

  const setStep = (s: Step) => { live.step = s; setStepState(s); };

  function release() {
    live.turn++;
    live.mic?.close();
    live.dictation?.cancel();
    live.speaker?.stop();
    void live.ctx?.close().catch(() => {});
    void live.lock?.release().catch(() => {});
    live.mic = live.dictation = live.speaker = live.ctx = live.lock = null;
  }
  function pause(message?: string) {
    release();
    if (message) setError(message);
    setStep("paused");
  }

  function open(id: string | null) {
    live.conversationId = id;
    live.spoken = false;
    live.files = [];
    setConversationId(id);
    setHeard("");
    setReply("");
    setActions([]); setViews([]);
    setKept(null);
    setFiles([]);
    if (!dialog.current?.open) dialog.current?.showModal();
    if (mustChoose) return setStep("trust");
    void start();
  }
  function close(write = false) {
    release();
    setStep("paused");
    dialog.current?.close();
    if (live.conversationId && live.spoken) voiceTalkClosed(live.conversationId, write);
    else if (write) openAssistant();
  }

  /** Toujours appelé dans un appui : les téléphones n'ouvrent le micro et le son qu'à cette condition. */
  async function start() {
    release();
    const turn = live.turn;
    setError(null);
    setStep("starting");
    try {
      if (live.useServer || natural) {
        live.ctx = new AudioContext();
        void live.ctx.resume();
      }
      unlockVoice();
      live.natural = natural;
      const ctx = (live.ctx ??= new AudioContext());
      live.speaker = createSpeaker(ctx, natural, () => { live.natural = false; setPhoneVoice(true); });
      navigator.wakeLock?.request("screen").then((l) => (live.turn === turn || live.ctx === ctx ? (live.lock = l) : void l.release()), () => {});
      if (live.useServer) {
        const mic = await openMicrophone(ctx, {
          start: () => {
            live.lastVoice = Date.now();
            if (live.step === "speaking") { live.turn++; live.speaker?.stop(); }
            setStep("hearing");
          },
          nothing: () => live.step === "hearing" && setStep("listening"),
          phrase: (wav) => void transcribe(wav),
          lost: () => pause("Le micro a été coupé, sans doute par un appel."),
        });
        if (live.turn !== turn) return mic.close();
        live.mic = mic;
      }
      live.speaker.chime();
      live.lastVoice = Date.now();
      listen();
    } catch (e) {
      if (live.turn === turn) pause(e instanceof Error ? e.message : "Micro indisponible.");
    }
  }

  function listen() {
    const turn = ++live.turn;
    if (Date.now() - live.lastVoice > IDLE_MS) return pause();
    setStep("listening");
    if (live.mic) return live.mic.listen();
    live.dictation?.cancel();
    try {
      live.dictation = dictate({
        silence: 1.6,
        onText: (t) => {
          if (live.turn !== turn) return;
          live.lastVoice = Date.now();
          if (live.step === "listening") { setReply(""); setActions([]); setViews([]); setStep("hearing"); }
          setHeard(t);
        },
        onEnd: (t, err) => {
          if (live.turn !== turn) return;
          if (t) return void ask(t);
          if (err) return pause(err);
          setTimeout(() => live.turn === turn && listen(), 250); // silence : l'appareil arrête seul, on continue d'écouter
        },
      });
    } catch (e) {
      pause(e instanceof Error ? e.message : "La dictée ne répond pas.");
    }
  }

  async function transcribe(wav: File) {
    const turn = ++live.turn;
    live.mic?.ignore();
    live.dictation?.cancel();
    setKept(null);
    setError(null);
    setStep("transcribing");
    try {
      const fd = new FormData();
      fd.set("audio", wav);
      const res = await fetch("/api/ai/voice", { method: "POST", body: fd });
      const data = await res.json().catch(() => ({}));
      if (live.turn !== turn) return;
      if (res.ok) return void ask(data.text);
      if (data.silent) return listen();
      if (canDictate() && live.mic) {
        // Transcription en panne ou plafond atteint : l'appareil prend le relais.
        live.useServer = false;
        live.mic.close();
        live.mic = null;
        setError("Je n'ai pas bien reçu. Pouvez-vous répéter ?");
        return listen();
      }
      pause(data.error ?? "La transcription a échoué.");
    } catch {
      if (live.turn !== turn) return;
      setKept(wav);
      pause("Pas de réseau. Votre phrase est gardée tant que cet écran reste ouvert.");
    }
  }

  async function ask(text: string) {
    const turn = ++live.turn, joined = live.files;
    live.mic?.ignore();
    setHeard(text);
    setReply("");
    setActions([]); setViews([]);
    setError(null);
    if (!ready) return pause();
    setStep("working");
    live.files = [];
    setFiles([]);
    // Un long silence ferait croire à une panne, surtout sans regarder l'écran.
    let wait: Promise<void> | undefined;
    const patience = setTimeout(() => { if (live.turn === turn) wait = live.speaker?.say("Un instant, je regarde."); }, 3500);
    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId: live.conversationId, message: [text, ...joined.map((f) => `[Pièce jointe : ${f.name}, document ${f.id}]`)].join("\n"), voice: true, path, siteId: path.match(/^\/sites\/([0-9a-f-]{36})/)?.[1], page: path === "/" || path === "/assistant" ? undefined : readPage(path) }),
      });
      const data = await res.json();
      clearTimeout(patience);
      if (res.ok) {
        live.conversationId = data.conversationId;
        live.spoken = true;
        if (data.fill?.length) fillForm(path, data.fill);
        if (data.actions?.length) router.refresh();
      }
      if (live.turn !== turn) return;
      if (!res.ok) return pause(data.error ?? "L'assistant n'a pas pu répondre.");
      setConversationId(data.conversationId);
      setReply(data.reply);
      setActions(data.actions ?? []);
      setViews(data.views ?? []);
      await wait;
      if (live.turn !== turn) return;
      setStep("speaking");
      // Couper l'assistant en parlant : seulement avec la voix naturelle, dont le navigateur sait retirer l'écho.
      if (live.natural) live.mic?.guard();
      await live.speaker?.say(data.reply);
      if (live.turn !== turn) return;
      live.lastVoice = Date.now();
      listen();
    } catch {
      clearTimeout(patience);
      // La demande a pu arriver : ne pas la relancer toute seule.
      if (live.turn === turn) pause("Connexion perdue pendant la réponse. Vérifiez si c'est fait avant de recommencer.");
    }
  }

  function tapOrb() {
    if (step === "paused") return void start();
    if (step === "speaking") {
      live.turn++;
      live.speaker?.stop();
      live.lastVoice = Date.now();
      return listen();
    }
    if (step === "hearing" || step === "listening") {
      live.mic?.finish();
      if (step === "hearing") live.dictation?.stop();
    }
  }

  async function attach(file: File) {
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const siteId = path.match(/^\/sites\/([0-9a-f-]{36})/)?.[1];
      if (siteId) fd.append("siteId", siteId);
      const res = await fetch("/api/ai/attach", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      live.files = [...live.files, { id: data.id, name: data.name }];
      setFiles(live.files);
      setError(null);
    } catch (e) {
      setError((e instanceof Error && e.message) || "La photo n'est pas partie.");
    } finally {
      setUploading(false);
    }
  }

  const openRef = useRef(open);
  useEffect(() => { openRef.current = open; });
  useEffect(() => onOpenVoiceTalk((id) => openRef.current(id)), []);
  const releaseRef = useRef(release);
  useEffect(() => () => releaseRef.current(), []);
  // Écran éteint ou autre application : le micro ne reste jamais ouvert en cachette.
  useEffect(() => {
    const h = () => {
      if (!document.hidden) photoOpen.current = false;
      else if ((live.ctx || live.dictation) && !photoOpen.current) pause();
    };
    document.addEventListener("visibilitychange", h);
    return () => document.removeEventListener("visibilitychange", h);
  });
  const photoOpen = useRef(false);

  // Le rond suit la voix : celle de la personne, puis celle de l'assistant.
  const moving = step === "listening" || step === "hearing" || step === "speaking";
  useEffect(() => {
    if (!moving) return;
    let id = 0, size = 0;
    const tick = () => {
      const level = live.step === "speaking" ? (live.speaker?.level() ?? 0) : (live.mic?.level() ?? 0) * 1.6;
      size += (Math.min(1, level * 5) - size) * 0.25;
      orb.current?.style.setProperty("--voice", size.toFixed(3));
      // Silence prolongé : la limite est vérifiée ici, la phrase suivante ne viendrait jamais.
      if (live.step === "listening" && Date.now() - live.lastVoice > IDLE_MS) return pause();
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `live` et `pause` ne changent pas de sens entre deux rendus
  }, [moving]);

  const round = "press flex h-18 w-18 items-center justify-center rounded-full disabled:opacity-40";
  return (
    <dialog ref={dialog} onCancel={(e) => { e.preventDefault(); close(); }} aria-label="Parler avec l'assistant" className="voice-talk m-0 h-dvh max-h-none w-full max-w-none p-0 text-ink">
      <div className="mx-auto flex h-full max-w-2xl flex-col px-5 pb-[max(1.5rem,var(--safe-bottom))] pt-[max(0.75rem,var(--safe-top))]">
        <div className="flex h-12 shrink-0 items-center justify-between">
          <span className="w-12" />
          <span className="text-base font-semibold">Vous parlez ensemble</span>
          <button type="button" onClick={() => close(true)} aria-label="Continuer par écrit" title="Continuer par écrit" className="press flex h-12 w-12 items-center justify-center rounded-2xl border border-line-2 bg-paper"><Keyboard size={22} aria-hidden /></button>
        </div>

        {step === "trust" ? (
          <div className="min-h-0 flex-1 overflow-y-auto py-4">
            <h2 className="text-2xl font-semibold">Que peut-il faire seul ?</h2>
            <p className="mb-4 mt-1 text-base text-ink-2">Vous pourrez changer d&apos;avis dans Paramètres, Mon assistant.</p>
            <AssistantTrustForm groups={confidence.groups} submit="C'est parti" onSaved={() => { setChosen(true); void start(); }} />
          </div>
        ) : (
          <>
            <div className={clsx("flex shrink-0 justify-center", actions.length || views.length || !ready ? "py-6" : "py-[6vh]")}>
              <button type="button" onClick={tapOrb} disabled={step === "starting" || step === "transcribing" || step === "working"} aria-label={step === "speaking" ? "Couper l'assistant" : step === "paused" ? "Reprendre la conversation" : "J'ai fini de parler"} className="rounded-full">
                <span ref={orb} data-step={step} className={clsx("voice-orb", (actions.length > 0 || views.length > 0 || (!ready && heard)) && "voice-orb-small")} />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto text-center">
              <p role="status" className="text-base text-muted">{step === "speaking" && live.natural && live.mic ? "Parlez pour me couper" : STATE[step]}</p>
              {error && <p role="alert" className="mt-3 text-lg text-danger">{error}</p>}
              {heard && <p className="mt-3 text-lg text-ink-2 [overflow-wrap:anywhere]">« {heard} »</p>}
              {reply && <p className="mt-3 whitespace-pre-wrap text-2xl font-medium leading-snug [overflow-wrap:anywhere]">{reply}</p>}
              {!heard && !reply && step !== "paused" && <p className="mt-3 text-lg text-ink-2">{leader ? "« Et demain, je commence par quoi ? »" : "« Dis au patron que le chantier est terminé, on part »"}</p>}
              {actions.length > 0 && conversationId && <div className="mt-4 text-left"><AssistantActions large actions={actions} conversationId={conversationId} /></div>}
              {views.length > 0 && <div className="mt-4 text-left"><AssistantViews key={reply} views={views} conversationId={conversationId} live /></div>}
              {step === "paused" && kept && <button type="button" onClick={() => void resend()} className="press mt-4 h-14 w-full rounded-xl border border-line-2 text-lg font-semibold">Renvoyer ma phrase</button>}
              {step === "paused" && heard && (!ready || (error && !reply)) && <SendNote key={heard} text={heard} ready={ready} />}
              {phoneVoice && step === "listening" && <p className="mt-4 text-sm text-muted">Je parle avec la voix de votre appareil pour le moment.</p>}
            </div>
            {(files.length > 0 || uploading) && (
              <ul aria-label="Photos jointes" className="flex shrink-0 flex-wrap justify-center gap-2 pt-3 text-sm">
                {files.map((f) => <li key={f.id} className="flex items-center gap-1.5 rounded-full border border-line-2 bg-paper px-3 py-1"><Paperclip size={14} aria-hidden /> {f.name}</li>)}
                <li className="px-1 py-1 text-muted">{uploading ? "Envoi de la photo…" : "Dites-moi quoi en faire."}</li>
              </ul>
            )}
            <div className="flex shrink-0 items-center justify-center gap-5 pt-5">
              <input ref={photo} type="file" accept="image/*" capture="environment" className="hidden" tabIndex={-1} aria-hidden onChange={(e) => { photoOpen.current = false; const f = e.target.files?.[0]; e.target.value = ""; if (f) void attach(f); }} />
              <button type="button" disabled={uploading || !ready} onClick={() => { photoOpen.current = true; photo.current?.click(); }} aria-label="Montrer une photo" className={clsx(round, "border border-line-2 bg-paper")}><Camera size={28} aria-hidden /></button>
              <button type="button" onClick={() => (step === "paused" ? void start() : pause())} aria-pressed={step === "paused"} aria-label={step === "paused" ? "Rouvrir le micro" : "Couper le micro"} className={clsx(round, step === "paused" ? "border border-line-2 bg-paper" : "bg-ink text-on-ink")}>{step === "paused" ? <MicOff size={28} aria-hidden /> : <Mic size={28} aria-hidden />}</button>
              <button type="button" onClick={() => close()} aria-label="Terminer la conversation" className={clsx(round, "bg-danger-fill text-white")}><X size={30} aria-hidden /></button>
            </div>
          </>
        )}
      </div>
    </dialog>
  );

  /** Phrase gardée après une coupure : on rouvre d'abord le micro et le son, dans l'appui. */
  async function resend() {
    const wav = kept!;
    await start();
    if (live.ctx) void transcribe(wav);
  }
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
    <div className="mt-5 rounded-xl border border-line bg-paper p-4 text-left">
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
