import { isIosApp, isNative } from "./native";

/** Dictée de l'appareil, gratuite : celle du navigateur (Chrome, Edge, Safari), ou celle d'Android dans l'application installée. */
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
type Ctor = new () => Recognition;
const androidApp = () => typeof window !== "undefined" && isNative() && !isIosApp();
/** L'application Android annonce cette API sans la fournir. */
export const getCtor = (): Ctor | null => {
  if (typeof window === "undefined" || androidApp()) return null;
  const w = window as unknown as { SpeechRecognition?: Ctor; webkitSpeechRecognition?: Ctor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};
export const canDictate = () => androidApp() || !!getCtor();

export interface Dictation { stop: () => void; cancel: () => void }
const REFUSED = "Micro refusé. Autorisez-le dans les réglages de l'appareil.";
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** Chrome sur Android renvoie la phrase entière à chaque étape au lieu de la suite : on ne la répète pas. */
export function joinResults(parts: string[]) {
  let out = "";
  for (const p of parts.map((x) => x.trim()).filter(Boolean)) {
    if (norm(p).startsWith(norm(out))) out = p;
    else if (!norm(out).endsWith(norm(p))) out = `${out} ${p}`;
  }
  return out.replace(/\s+/g, " ").trim();
}

/**
 * Écoute jusqu'à `silence` secondes sans nouveau mot (0 : jusqu'à stop). `onEnd` est appelé une seule fois,
 * avec un texte vide si rien n'a été dit.
 */
export function dictate({ onText, onEnd, silence = 0 }: { onText: (text: string) => void; onEnd: (text: string, error?: string) => void; silence?: number }): Dictation {
  let text = "", error: string | undefined, over = false, timer: ReturnType<typeof setTimeout> | undefined;
  const end = () => {
    if (over) return;
    over = true;
    clearTimeout(timer);
    onEnd(text, text ? undefined : error);
  };
  const heard = (t: string) => {
    if (over || !t || t === text) return;
    onText((text = t));
    if (silence) {
      clearTimeout(timer);
      timer = setTimeout(stop, silence * 1000);
    }
  };
  let halt = () => {};
  function stop() {
    halt();
    // Certains navigateurs oublient d'annoncer la fin.
    clearTimeout(timer);
    timer = setTimeout(end, 1500);
  }
  const cancel = () => { over = true; clearTimeout(timer); halt(); };

  if (androidApp()) {
    void (async () => {
      const { SpeechRecognition: S } = await import("@capacitor-community/speech-recognition");
      const off: { remove: () => Promise<void> }[] = [];
      const close = () => { off.splice(0).forEach((h) => void h.remove()); };
      halt = () => { void S.stop().catch(() => {}); if (over) close(); };
      try {
        if (!(await S.available()).available) throw new Error("La dictée n'est pas disponible sur ce téléphone.");
        if ((await S.requestPermissions()).speechRecognition !== "granted") throw new Error(REFUSED);
        off.push(await S.addListener("partialResults", (r) => heard(r.matches?.[0] ?? "")));
        off.push(await S.addListener("listeningState", (s) => { if (s.status === "stopped") setTimeout(() => { close(); end(); }, 300); }));
        if (over) return close();
        await S.start({ language: "fr-FR", partialResults: true, popup: false, maxResults: 1 });
      } catch (e) {
        close();
        error = e instanceof Error ? e.message : "La dictée ne répond pas.";
        end();
      }
    })();
    return { stop, cancel };
  }

  const C = getCtor();
  if (!C) throw new Error("Ce navigateur ne sait pas dicter. Ouvrez l'application avec Chrome, Edge ou Safari.");
  const r = new C();
  r.lang = "fr-FR";
  r.interimResults = true;
  r.continuous = true;
  r.onresult = (e) => heard(joinResults(Array.from({ length: e.results.length }, (_, i) => e.results[i][0].transcript)));
  r.onerror = (e) => {
    if (e.error === "not-allowed" || e.error === "service-not-allowed") error = REFUSED;
    else if (e.error === "network") error = "Pas de réseau : la dictée ne peut pas fonctionner.";
    else if (e.error === "audio-capture") error = "Aucun micro trouvé.";
  };
  r.onend = end;
  halt = () => { try { r.stop(); } catch {} };
  r.start();
  return { stop, cancel };
}
