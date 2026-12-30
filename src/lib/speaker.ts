import { isIosApp, isNative } from "./native";
import { speechChunks } from "./turns";

const androidApp = () => isNative() && !isIosApp();
const nativeVoice = () => import("@capacitor-community/text-to-speech").then((m) => m.TextToSpeech);

/** La moins robotique des voix françaises de l'appareil. */
function bestVoice(): SpeechSynthesisVoice | null {
  const score = (v: SpeechSynthesisVoice) =>
    (/natural|neural|premium|enhanced|optimis|amélior|siri/i.test(v.name) ? 5 : 0) + (/google/i.test(v.name) ? 3 : 0) + (/fr[-_]FR/i.test(v.lang) ? 2 : 0) - (/compact|eloquence|espeak/i.test(v.name + v.voiceURI) ? 5 : 0);
  return speechSynthesis.getVoices().filter((v) => /^fr/i.test(v.lang)).sort((a, b) => score(b) - score(a))[0] ?? null;
}

export interface Speaker {
  /** Lit le texte ; se termine quand il est dit, ou coupé. */
  say: (text: string) => Promise<void>;
  stop: () => void;
  level: () => number;
  /** Petit son : « je vous écoute ». */
  chime: () => void;
}

/** À appeler pendant l'appui sur un bouton : sans cela, un iPhone refuse de parler ensuite. */
export function unlockVoice() {
  if (typeof speechSynthesis === "undefined") return;
  speechSynthesis.getVoices(); // la liste se charge au premier appel
  const u = new SpeechSynthesisUtterance(" ");
  u.volume = 0;
  speechSynthesis.speak(u);
}

/** Voix de l'assistant : la voix naturelle si elle est disponible, sinon celle de l'appareil, sans interrompre la réponse. */
export function createSpeaker(ctx: AudioContext, natural: boolean, onPhoneVoice: () => void): Speaker {
  let run = 0, source: AudioBufferSourceNode | null = null, abort = new AbortController(), release = () => {};
  const ear = ctx.createAnalyser(), wave = new Uint8Array(256);
  ear.fftSize = 256;
  ear.connect(ctx.destination);

  const load = async (text: string): Promise<AudioBuffer | null> => {
    try {
      const res = await fetch("/api/ai/speak", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }), signal: abort.signal });
      return res.ok ? await ctx.decodeAudioData(await res.arrayBuffer()) : null;
    } catch {
      return null;
    }
  };
  const play = (buffer: AudioBuffer) =>
    new Promise<void>((ok) => {
      release = ok;
      source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ear);
      source.onended = () => ok();
      source.start();
    });
  const phone = (text: string) =>
    new Promise<void>((ok) => {
      // Une voix d'appareil peut oublier d'annoncer la fin : la conversation ne doit pas rester bloquée.
      const t = setTimeout(ok, 4000 + text.length * 120), done = () => { clearTimeout(t); ok(); };
      release = done;
      if (androidApp()) return void nativeVoice().then((v) => v.speak({ text, lang: "fr-FR", rate: 1.05 })).then(done, done);
      if (typeof speechSynthesis === "undefined") return done();
      const u = new SpeechSynthesisUtterance(text), v = bestVoice();
      u.lang = v?.lang ?? "fr-FR";
      if (v) u.voice = v;
      u.rate = 1.05;
      u.onend = u.onerror = done;
      speechSynthesis.speak(u);
    });

  return {
    async say(text) {
      const id = ++run, chunks = speechChunks(text);
      const ready: (Promise<AudioBuffer | null> | undefined)[] = [];
      for (let i = 0; i < chunks.length && id === run; i++) {
        if (natural) {
          ready[i] ??= load(chunks[i]);
          if (chunks[i + 1]) ready[i + 1] ??= load(chunks[i + 1]);
          const sound = await ready[i];
          if (id !== run) return;
          if (sound) {
            await play(sound);
            continue;
          }
          natural = false;
          onPhoneVoice();
        }
        await phone(chunks[i]);
      }
    },
    stop() {
      run++;
      abort.abort();
      abort = new AbortController();
      try { source?.stop(); } catch {}
      source = null;
      if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
      if (androidApp()) void nativeVoice().then((v) => v.stop()).catch(() => {});
      release();
    },
    level() {
      if (!source) return 0;
      ear.getByteTimeDomainData(wave);
      return Math.sqrt(wave.reduce((n, v) => n + ((v - 128) / 128) ** 2, 0) / wave.length);
    },
    chime() {
      for (const [hz, at] of [[587, 0], [880, 0.09]]) {
        const osc = ctx.createOscillator(), gain = ctx.createGain(), t = ctx.currentTime + at;
        osc.frequency.value = hz;
        gain.gain.setValueAtTime(0, t);
        gain.gain.linearRampToValueAtTime(0.07, t + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.24);
      }
    },
  };
}
