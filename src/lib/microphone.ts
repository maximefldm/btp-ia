import { TurnDetector } from "./turns";
import { pcmToWav } from "./wav";

export interface Microphone {
  /** Écoute la prochaine phrase. */
  listen: () => void;
  /** N'écoute plus que pour laisser la personne couper l'assistant. */
  guard: () => void;
  /** Le micro reste ouvert mais rien n'est retenu. */
  ignore: () => void;
  /** « J'ai fini », sans attendre le silence. false : rien n'a été dit. */
  finish: () => boolean;
  level: () => number;
  close: () => void;
}

/** Micro ouvert pendant toute la conversation : découpe ce qu'il entend en phrases. Rien ne sort de l'appareil avant la fin d'une phrase. */
export async function openMicrophone(ctx: AudioContext, on: { start: () => void; nothing: () => void; phrase: (wav: File) => void; lost: () => void }): Promise<Microphone> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("Cet appareil n'enregistre pas la voix.");
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, noiseSuppression: true, echoCancellation: true, autoGainControl: true } }).catch(() => {
    throw new Error("Micro refusé ou indisponible. Autorisez-le dans les réglages de l'appareil.");
  });
  const detector = new TurnDetector(ctx.sampleRate);
  let mode: "listen" | "guard" | "ignore" = "ignore", closed = false;
  const src = ctx.createMediaStreamSource(stream), cut = ctx.createBiquadFilter(), mute = ctx.createGain();
  // Le bruit sourd des moteurs est sous la voix.
  cut.type = "highpass";
  cut.frequency.value = 110;
  mute.gain.value = 0;
  // AudioWorklet demanderait un fichier à part, que la règle de sécurité des pages refuse.
  const tap = ctx.createScriptProcessor(2048, 1, 1);
  const send = (force = false) => {
    const pcm = detector.take(force);
    if (!pcm) return false;
    mode = "ignore";
    void pcmToWav(pcm, ctx.sampleRate).then((f) => !closed && on.phrase(f));
    return true;
  };
  tap.onaudioprocess = (e) => {
    if (closed) return;
    if (mode === "ignore") return detector.reset();
    const ev = detector.feed(e.inputBuffer.getChannelData(0));
    if (ev === "start") {
      if (mode === "guard") { mode = "listen"; detector.guarded = false; }
      on.start();
    } else if (ev === "end" && !send()) on.nothing(); // toux, porte qui claque
  };
  src.connect(cut).connect(tap).connect(mute).connect(ctx.destination);
  stream.getTracks()[0].addEventListener("ended", () => !closed && on.lost());
  return {
    listen: () => { mode = "listen"; detector.guarded = false; detector.reset(); },
    guard: () => { mode = "guard"; detector.guarded = true; detector.reset(); },
    ignore: () => { mode = "ignore"; },
    finish: () => mode === "listen" && detector.active && send(true),
    level: () => (mode === "ignore" ? 0 : detector.level),
    close: () => {
      closed = true;
      tap.onaudioprocess = null;
      for (const n of [src, cut, tap, mute]) n.disconnect();
      stream.getTracks().forEach((t) => t.stop());
    },
  };
}
