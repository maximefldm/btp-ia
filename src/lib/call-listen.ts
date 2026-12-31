import { PHRASE_MAX_SECONDS } from "./call-notes";
import { TurnDetector } from "./turns";
import { pcmToWav } from "./wav";

/**
 * Écoute le micro déjà ouvert pour l'appel et le découpe en phrases. Micro coupé, la piste est muette : rien ne part.
 * `phrase` reçoit le moment où la phrase a commencé.
 */
export class PhraseListener {
  private detector: TurnDetector;
  private nodes: AudioNode[];
  private seconds = 0;
  private closed = false;

  constructor(private ctx: AudioContext, voice: MediaStreamTrack, private phrase: (wav: File, startedAt: number) => void) {
    this.detector = new TurnDetector(ctx.sampleRate);
    const src = ctx.createMediaStreamSource(new MediaStream([voice])), cut = ctx.createBiquadFilter(), mute = ctx.createGain();
    // Le bruit sourd des moteurs est sous la voix.
    cut.type = "highpass";
    cut.frequency.value = 110;
    mute.gain.value = 0;
    // AudioWorklet demanderait un fichier à part, que la règle de sécurité des pages refuse.
    const tap = ctx.createScriptProcessor(4096, 1, 1);
    tap.onaudioprocess = (e) => {
      if (this.closed) return;
      const block = e.inputBuffer.getChannelData(0), event = this.detector.feed(block);
      if (this.detector.active) this.seconds += block.length / ctx.sampleRate;
      if (event === "end" || this.seconds >= PHRASE_MAX_SECONDS) this.send(false);
    };
    src.connect(cut).connect(tap).connect(mute).connect(ctx.destination);
    this.nodes = [src, cut, tap, mute];
    void ctx.resume().catch(() => {});
  }

  private send(force: boolean) {
    this.seconds = 0;
    const pcm = this.detector.take(force), rate = this.ctx.sampleRate;
    if (!pcm) return;
    const startedAt = Date.now() - (pcm.length / rate) * 1000;
    void pcmToWav(pcm, rate).then((f) => this.phrase(f, startedAt)).catch((e) => console.error("[appel écrit]", e));
  }

  /** `flush` : la phrase en cours part quand même, l'appel est raccroché au milieu d'un mot. */
  close(flush: boolean) {
    if (this.closed) return;
    this.closed = true;
    if (flush && this.detector.active) this.send(true);
    for (const n of this.nodes) n.disconnect();
  }
}
