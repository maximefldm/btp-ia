"use client";
import clsx from "clsx";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Captions, CaptionsOff, FileText, Maximize2, Mic, MicOff, Minimize2, Phone, PhoneOff, SwitchCamera, Video, VideoOff } from "lucide-react";
import { callColleague, callLength, onCallColleague, onCheckIncoming, type CallTarget } from "@/lib/calls";
import { onPhoneCall, phoneRingDone, phoneTalking } from "@/lib/native-calls";
import { CallSession, type CallView } from "@/lib/call-session";
import { ring } from "@/lib/ringtone";
import type { NoteMove } from "@/lib/call-notes";
import { NotesConsent, NotesLive, type NotesOffer } from "./call-notes";

type Incoming = { id: string; name: string; video: boolean };
type Current = { session: CallSession; name: string; target: CallTarget | null };

/** Image d'un des deux appareils, toujours sans le son : la voix passe par la balise audio, qui survit à la réduction. */
function Picture({ stream, mirror, className, label }: { stream: MediaStream; mirror?: boolean; className?: string; label: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream;
  }, [stream]);
  return <video ref={ref} autoPlay playsInline muted aria-label={label} className={clsx(className, mirror && "-scale-x-100")} />;
}

function Voice({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    ref.current.srcObject = stream;
    void ref.current.play().catch(() => {});
  }, [stream]);
  return <audio ref={ref} autoPlay />;
}

function Round({ label, tone = "plain", on, onClick, children }: { label: string; tone?: "plain" | "red" | "green"; on?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on} className="press flex w-20 flex-col items-center gap-1.5 text-xs text-white">
      <span className={clsx("flex h-15 w-15 items-center justify-center rounded-full", tone === "red" ? "bg-danger-fill" : tone === "green" ? "bg-ok-fill" : on ? "bg-white text-black" : "bg-white/15")}>{children}</span>
      {label}
    </button>
  );
}

function Clock({ since }: { since: number }) {
  const [now, setNow] = useState(since);
  useEffect(() => {
    const first = setTimeout(() => setNow(Date.now()), 0);
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => (clearTimeout(first), clearInterval(t));
  }, []);
  return <span className="tabular-nums">{callLength(Math.max(0, Math.floor((now - since) / 1000)))}</span>;
}

const WAIT: Partial<Record<CallView["phase"], string>> = { preparing: "Préparation de l'appel", ringing: "Ça sonne", connecting: "Mise en relation", lost: "Réseau coupé, on rétablit la liaison" };

/** Écran d'appel, posé une fois dans l'application : il sonne sur toutes les pages et l'appel continue quand on en change. */
export function CallCenter({ notes: offer }: { /** Absent : l'écriture des appels n'est pas activée. */ notes?: NotesOffer }) {
  const router = useRouter();
  const [incoming, setIncoming] = useState<Incoming | null>(null);
  const [current, setCurrent] = useState<Current | null>(null);
  const [view, setView] = useState<CallView | null>(null);
  const [small, setSmall] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const live = useRef<CallSession | null>(null);
  const refused = useRef(new Set<string>());
  /** Appel décroché sur le téléphone encore verrouillé : rien d'autre que l'appel ne doit se voir. */
  const [locked, setLocked] = useState(false);
  const [phoneRings, setPhoneRings] = useState<string | null>(null);
  const box = useRef<HTMLDialogElement>(null);

  const open = useCallback((name: string, target: CallTarget | null, id?: string) => {
    const session: CallSession = new CallSession({ id }, () => {
      if (live.current !== session) return;
      setView(session.view);
      if (session.view.phase !== "ended") return;
      // Raccroché par la personne : l'écran se ferme aussitôt. Sinon il dit pourquoi.
      if (!session.view.reason && !session.view.notes?.total) {
        live.current = null;
        setCurrent(null);
        setView(null);
      }
      router.refresh();
    });
    live.current = session;
    setIncoming(null);
    setProblem(null);
    setSmall(false);
    setLocked(false);
    setAsking(false);
    setView(session.view);
    setCurrent({ session, name, target });
    return session;
  }, [router]);

  const dial = useCallback((t: CallTarget) => {
    if (live.current && live.current.view.phase !== "ended") return setSmall(false);
    void open(t.name, t).dial(t);
  }, [open]);
  useEffect(() => onCallColleague(dial), [dial]);

  const look = useCallback(async () => {
    if (live.current && live.current.view.phase !== "ended") return;
    const res = await fetch("/api/calls").catch(() => null);
    if (!res?.ok) return;
    const { call } = (await res.json()) as { call: Incoming | null };
    if (live.current && live.current.view.phase !== "ended") return;
    setIncoming((was) => (call && !refused.current.has(call.id) ? (was?.id === call.id ? was : call) : null));
  }, []);
  // Application des magasins : l'écran d'appel du téléphone a sonné, on prend la suite.
  useEffect(
    () =>
      onPhoneCall({
        ringing: setPhoneRings,
        answered: (c) => {
          setPhoneRings(null);
          if (live.current && live.current.view.phase !== "ended") return void phoneTalking(null);
          // Voix seule : la caméra ne s'allume que d'un appui.
          void open(c.name, null, c.id).answer(false);
          setLocked(c.locked);
        },
        hangUp: () => void live.current?.hangUp(),
      }),
    [open],
  );

  // Ouverture de l'application (souvent depuis la notification), retour sur l'onglet, flux temps réel.
  useEffect(() => {
    const first = setTimeout(look, 0);
    const back = () => document.visibilityState === "visible" && void look();
    document.addEventListener("visibilitychange", back);
    const off = onCheckIncoming(() => void look());
    return () => {
      clearTimeout(first);
      document.removeEventListener("visibilitychange", back);
      off();
    };
  }, [look]);

  // Tant que ça sonne : vérifie que l'appelant n'a pas renoncé et que personne n'a décroché ailleurs.
  const ringingId = incoming?.id;
  // L'iPhone montre déjà son propre écran d'appel : un seul des deux sonne.
  const elsewhere = !!ringingId && phoneRings === ringingId;
  useEffect(() => {
    if (!ringingId) return;
    const t = setInterval(look, 1500);
    return () => {
      clearInterval(t);
      void phoneRingDone(ringingId);
      void navigator.serviceWorker?.getRegistration().then(async (r) => (await r?.getNotifications({ tag: "call" }))?.forEach((n) => n.close())).catch(() => {});
    };
  }, [ringingId, look]);
  const sounds = !!ringingId && !elsewhere;
  useEffect(() => (sounds ? ring("incoming") : undefined), [sounds]);

  const waiting = view?.phase === "ringing";
  useEffect(() => (waiting ? ring("waiting") : undefined), [waiting]);

  // Écran allumé pendant l'appel : verrouillé, un téléphone couperait le micro d'une page.
  const talking = !!current && view?.phase !== "ended";
  useEffect(() => {
    if (!talking) return;
    let lock: WakeLockSentinel | null = null;
    let done = false;
    const keep = async () => {
      if (document.visibilityState !== "visible") return;
      const l = await navigator.wakeLock?.request("screen").catch(() => null);
      if (done) void l?.release();
      else lock = l ?? null;
    };
    void keep();
    const leave = () => void live.current?.hangUp();
    document.addEventListener("visibilitychange", keep);
    window.addEventListener("pagehide", leave);
    return () => {
      done = true;
      void lock?.release();
      document.removeEventListener("visibilitychange", keep);
      window.removeEventListener("pagehide", leave);
    };
  }, [talking]);

  // Demande d'accord pendant que l'appel est réduit : elle s'affiche en grand, on ne répond pas à ce qu'on ne voit pas.
  const asked = talking && view?.notes?.status === "asked" && !view.notes.mine;
  useEffect(() => {
    if (!asked) return;
    const t = setTimeout(() => setSmall(false), 0);
    return () => clearTimeout(t);
  }, [asked]);

  // Application : le micro reste ouvert quand on change d'application ou que l'écran s'éteint.
  const partner = talking ? current!.name : null;
  const linked = talking && view?.phase !== "preparing";
  useEffect(() => void phoneTalking(partner, linked), [partner, linked]);

  // Fenêtre du navigateur : au-dessus de tout quand elle est ouverte en grand, sans bloquer la page une fois réduite.
  const shown = (!!incoming && !elsewhere) || !!current;
  const reduced = small && talking && !incoming && !locked;
  useEffect(() => {
    const d = box.current;
    if (!d) return;
    if (d.open) d.close();
    if (shown && reduced) d.show();
    else if (shown) d.showModal();
    // Aucun bouton présélectionné : une touche frappée au mauvais moment ne doit ni refuser ni décrocher.
    if (d.open) d.focus();
  }, [shown, reduced]);

  if (!shown) return null;

  const close = () => {
    live.current = null;
    setCurrent(null);
    setView(null);
  };
  const refuse = (c: Incoming) => {
    refused.current.add(c.id);
    setIncoming(null);
    void new CallSession({ id: c.id }, () => {}).hangUp();
  };
  const accept = (c: Incoming, video: boolean) => void open(c.name, null, c.id).answer(video);

  const s = current?.session;
  const name = incoming?.name ?? current?.name ?? "";
  const ended = view?.phase === "ended";
  const remoteImage = !incoming && view?.remote && view.remoteCamera ? view.remote : null;
  const localImage = !incoming && view?.local && view.camera ? view.local : null;
  const pictures = !!(remoteImage || localImage);
  const notes = incoming ? null : view?.notes, writing = notes?.status === "on";
  const reading = !!notes && !pictures && (writing || notes.lines.length > 0);
  const status = incoming ? (incoming.video ? "Vous appelle en vidéo" : "Vous appelle") : ended ? (view?.reason ?? "Appel terminé") : view?.phase === "active" && view.since ? <><Clock since={view.since} />{view.remoteMuted && " · micro coupé"}{writing && " · appel écrit"}</> : WAIT[view?.phase ?? "preparing"];
  const move = async (m: NoteMove) => {
    setAsking(false);
    setProblem((await s?.moveNotes(m)) ?? null);
  };
  const consent = !ended && !incoming && offer && (asked || asking);
  const turn = async (on: boolean, back?: boolean) => setProblem((await s?.setCamera(on, back)) ?? null);

  return (
    <>
      {view?.remote && <Voice stream={view.remote} />}
      <dialog
        ref={box}
        tabIndex={-1}
        aria-label={incoming ? `${name} vous appelle` : `Appel avec ${name}`}
        onCancel={(e) => {
          e.preventDefault(); // Échap ne raccroche jamais
          if (ended) close();
          else if (!incoming) setSmall(true);
        }}
        onClose={() => {
          // Deuxième appui sur Échap : le navigateur ferme malgré tout. L'appel ne doit pas disparaître de l'écran.
          if (box.current?.open) return;
          if (incoming) box.current?.showModal();
          else if (talking) setSmall(true);
        }}
        className={clsx(
          "overflow-hidden bg-night outline-none text-white backdrop:bg-black/70",
          reduced
            ? "fixed inset-x-3 bottom-auto top-[calc(3.75rem+var(--safe-top))] z-50 m-0 mx-auto w-auto max-w-sm rounded-full border border-white/20 shadow-2xl"
            : clsx("m-0 h-dvh max-h-none w-screen max-w-none md:m-auto md:h-[min(40rem,90dvh)] md:rounded-card md:border md:border-white/15", pictures ? "md:w-[min(60rem,92vw)]" : "md:w-104"),
        )}
      >
        {reduced ? (
          <div className="flex items-center gap-2 py-1.5 pl-4 pr-1.5">
            <button type="button" onClick={() => setSmall(false)} className="press min-w-0 flex-1 text-left">
              <span className="block truncate text-sm font-semibold">{name}</span>
              <span className="block truncate text-xs text-white/75">{status}</span>
            </button>
            <button type="button" onClick={() => setSmall(false)} aria-label="Agrandir l'appel" className="press flex h-11 w-11 items-center justify-center rounded-full bg-white/15"><Maximize2 size={18} aria-hidden /></button>
            <button type="button" onClick={() => void s?.hangUp()} aria-label="Raccrocher" className="press flex h-11 w-11 items-center justify-center rounded-full bg-danger-fill"><PhoneOff size={18} aria-hidden /></button>
          </div>
        ) : (
          <div className="relative flex h-full flex-col">
            {remoteImage && <Picture stream={remoteImage} label={`Caméra de ${name}`} className="absolute inset-0 h-full w-full object-contain" />}
            {localImage && <Picture stream={localImage} mirror={!view?.back} label="Votre caméra" className={remoteImage ? "absolute right-4 top-[calc(5.5rem+var(--safe-top))] z-10 w-28 rounded-xl border border-white/25 md:w-44" : "absolute inset-0 h-full w-full object-contain"} />}
            <div className={clsx("relative px-6 pt-[calc(1.25rem+var(--safe-top))]", pictures && "bg-gradient-to-b from-black/75 to-transparent pb-8")}>
              <div className="flex min-h-10 items-start gap-3">
                {pictures && <p className="min-w-0 flex-1"><span className="block truncate text-lg font-semibold">{name}</span><span className="text-sm text-white/85" aria-live="polite">{status}</span></p>}
                {!incoming && !ended && !locked && <button type="button" onClick={() => setSmall(true)} aria-label="Réduire l'appel" className="press ml-auto flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/15"><Minimize2 size={18} aria-hidden /></button>}
              </div>
            </div>
            {reading && notes && (
              <>
                <div className="px-6 text-center"><p className="truncate text-xl font-semibold tracking-tight">{name}</p><p className="text-sm text-white/80" aria-live="polite">{status}</p></div>
                <NotesLive notes={notes} name={name} />
              </>
            )}
            {!pictures && !reading && (
              <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
                <span aria-hidden className="flex h-28 w-28 items-center justify-center rounded-full bg-white/12 text-4xl font-semibold">{name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase()}</span>
                <p className="text-2xl font-semibold tracking-tight">{name}</p>
                <p className="text-base text-white/80" aria-live="polite">{status}</p>
              </div>
            )}
            <div className={clsx("relative mt-auto px-4 pb-[calc(2rem+var(--safe-bottom))] pt-8", pictures && "bg-gradient-to-t from-black/80 to-transparent")}>
              {problem && <p role="alert" className="mb-4 text-center text-sm">{problem}</p>}
              {pictures && writing && notes && <NotesLive notes={notes} name={name} captions />}
              {consent ? <NotesConsent name={name} offer={offer} mine={!asked} onMove={(m) => void move(m)} onCancel={() => setAsking(false)} />
                : !ended && notes && !writing && <p role="status" className="mb-4 text-center text-sm text-white/85">{notes.status === "asked" ? `En attente de l'accord de ${name}. Rien n'est écrit pour l'instant.` : notes.status === "refused" ? (notes.refusedByMe ? "Vous avez refusé : l'appel n'est pas écrit." : `${name} préfère que l'appel ne soit pas écrit.`) : "L'appel n'est plus écrit."}</p>}
              {ended && notes && notes.lines.length > 0 && <p role="status" className="mb-4 text-center text-sm text-white/85">Le brief se prépare. Vous serez prévenu quand il est prêt.</p>}
              <div className={clsx("flex flex-wrap justify-center gap-y-4", offer ? "gap-x-1.5" : "gap-x-3")}>
                {incoming ? (
                  <>
                    <Round label="Refuser" tone="red" onClick={() => refuse(incoming)}><PhoneOff size={24} aria-hidden /></Round>
                    {incoming.video && <Round label="Avec caméra" onClick={() => accept(incoming, true)}><Video size={24} aria-hidden /></Round>}
                    <Round label="Répondre" tone="green" onClick={() => accept(incoming, false)}><Phone size={24} aria-hidden /></Round>
                  </>
                ) : ended ? (
                  <>
                    <Round label="Fermer" onClick={close}><PhoneOff size={24} aria-hidden /></Round>
                    {notes && notes.lines.length > 0 && !locked && <Round label="Voir le brief" onClick={() => { const id = s?.callId; close(); if (id) router.push(`/messages/appels/${id}`); }}><FileText size={24} aria-hidden /></Round>}
                    {current?.target && <Round label="Rappeler" tone="green" onClick={() => dial(current.target!)}><Phone size={24} aria-hidden /></Round>}
                  </>
                ) : (
                  <>
                    <Round label={view?.muted ? "Micro coupé" : "Micro"} on={view?.muted} onClick={() => s?.mute(!view?.muted)}>{view?.muted ? <MicOff size={24} aria-hidden /> : <Mic size={24} aria-hidden />}</Round>
                    {/* Allumée en cours d'appel, la caméra montre le chantier : c'est celle de l'arrière. */}
                    {view?.since && <Round label="Caméra" on={view.camera} onClick={() => void turn(!view.camera, true)}>{view.camera ? <Video size={24} aria-hidden /> : <VideoOff size={24} aria-hidden />}</Round>}
                    {view?.since && view.camera && <Round label="Retourner" onClick={() => void turn(true, !view.back)}><SwitchCamera size={24} aria-hidden /></Round>}
                    {offer && view?.phase === "active" && (writing
                      ? <Round label="Ne plus écrire" on onClick={() => void move("stop")}><CaptionsOff size={24} aria-hidden /></Round>
                      : offer.ask && !asked && notes?.status !== "asked" && !(notes?.status === "refused" && !notes.refusedByMe) && <Round label="Écrire l'appel" onClick={() => setAsking(true)}><Captions size={24} aria-hidden /></Round>)}
                    <Round label="Raccrocher" tone="red" onClick={() => void s?.hangUp()}><PhoneOff size={24} aria-hidden /></Round>
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </dialog>
    </>
  );
}

/** Boutons « Appeler » et « Vidéo » d'une personne. */
export function CallButtons({ to, name, compact }: { to: string; name: string; compact?: boolean }) {
  const style = clsx("press inline-flex items-center justify-center gap-2 text-sm font-medium", compact ? "h-10 rounded-full bg-soft" : "h-11 rounded-lg border border-line-2 bg-paper hover:bg-soft");
  return (
    <span className="flex shrink-0 gap-2">
      <button type="button" onClick={() => callColleague({ to, name, video: true })} aria-label={`Appel vidéo avec ${name}`} title="Appel vidéo" className={clsx(style, compact ? "w-10" : "w-11")}><Video size={18} aria-hidden /></button>
      <button type="button" onClick={() => callColleague({ to, name, video: false })} aria-label={`Appeler ${name}`} className={clsx(style, compact ? "min-w-10 sm:px-3.5" : "px-4")}><Phone size={18} aria-hidden /><span className={compact ? "hidden sm:inline" : undefined}>Appeler</span></button>
    </span>
  );
}
