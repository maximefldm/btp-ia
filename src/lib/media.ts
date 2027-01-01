import { CAPTURE_LIMITS } from "./capture";
import { toWavChunks } from "./wav";

/** Enregistrement et lecture de vidéo dans le navigateur. Rien ne part d'ici : l'appelant décide de ce qui est envoyé. */

export interface LongRecorder { stop: () => Promise<void>; cancel: () => void }
/**
 * Enregistre longtemps en morceaux complets. Chaque morceau est rendu dès qu'il est fini : si le téléphone s'éteint, seul le dernier est perdu.
 * Le morceau suivant démarre avant l'arrêt du précédent, pour ne pas manger de mots.
 */
export async function recordLong(onPart: (part: Blob) => Promise<void> | void, onEnd?: () => void): Promise<LongRecorder> {
  if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices) throw new Error("Ce navigateur n'enregistre pas la voix.");
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, noiseSuppression: true, echoCancellation: true, autoGainControl: true } });
  const type = ["audio/webm;codecs=opus", "audio/mp4"].find((t) => MediaRecorder.isTypeSupported(t));
  let dropped = false;
  const begin = () => {
    const rec = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 32_000 }), bits: Blob[] = [];
    const done = new Promise<void>((ok) => {
      rec.ondataavailable = (e) => e.data.size && bits.push(e.data);
      rec.onstop = () => void Promise.resolve(!dropped && bits.length ? onPart(new Blob(bits, { type: rec.mimeType })) : undefined).then(() => ok(), () => ok());
    });
    rec.start();
    return { rec, done };
  };
  let now = begin();
  const parts = [now.done];
  const timer = setInterval(() => {
    const before = now;
    now = begin();
    parts.push(now.done);
    before.rec.stop();
  }, CAPTURE_LIMITS.chunkSeconds * 1000);
  const close = () => {
    clearInterval(timer);
    if (now.rec.state !== "inactive") now.rec.stop();
    stream.getTracks().forEach((t) => t.stop());
  };
  // Appel entrant ou micro débranché : ce qui a été dit est gardé.
  stream.getTracks()[0].addEventListener("ended", () => { clearInterval(timer); if (now.rec.state !== "inactive") now.rec.stop(); onEnd?.(); });
  return { stop: async () => { close(); await Promise.all(parts); }, cancel: () => { dropped = true; close(); } };
}

const until = (el: HTMLVideoElement, event: string) => new Promise<void>((ok, no) => {
  const late = setTimeout(() => no(new Error("vidéo")), 12_000);
  el.addEventListener(event, () => { clearTimeout(late); ok(); }, { once: true });
  el.addEventListener("error", () => { clearTimeout(late); no(new Error("vidéo")); }, { once: true });
});

/** Images réparties dans la vidéo, et son en morceaux. La vidéo elle-même reste sur le téléphone. */
export async function readVideo(file: File, withSound: boolean): Promise<{ frames: File[]; sound: File[]; seconds: number; cut: boolean }> {
  const url = URL.createObjectURL(file), video = document.createElement("video");
  try {
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.src = url;
    await until(video, "loadeddata");
    if (!Number.isFinite(video.duration)) {
      // Vidéo enregistrée par un navigateur : la durée n'est connue qu'après un saut à la fin.
      video.currentTime = 1e7;
      await until(video, "seeked");
    }
    const all = video.duration, seconds = Math.min(all, CAPTURE_LIMITS.videoSeconds);
    const n = Math.max(1, Math.min(CAPTURE_LIMITS.frames, Math.ceil(seconds / 3)));
    const cv = document.createElement("canvas"), k = Math.min(1, 1600 / Math.max(video.videoWidth, video.videoHeight));
    cv.width = Math.round(video.videoWidth * k);
    cv.height = Math.round(video.videoHeight * k);
    const frames: File[] = [];
    for (let i = 0; i < n; i++) {
      const at = ((i + 0.5) / n) * seconds;
      video.currentTime = at;
      await until(video, "seeked");
      cv.getContext("2d")!.drawImage(video, 0, 0, cv.width, cv.height);
      const jpg = await new Promise<Blob | null>((ok) => cv.toBlob(ok, "image/jpeg", 0.85));
      const time = `${Math.floor(at / 60)}min${String(Math.floor(at % 60)).padStart(2, "0")}`;
      if (jpg) frames.push(new File([jpg], `extrait-video-${time}.jpg`, { type: "image/jpeg" }));
    }
    // Lire le son demande de charger tout le fichier en mémoire : au-delà, on garde les images seules.
    const sound = withSound && file.size < 250_000_000 ? await toWavChunks(file, CAPTURE_LIMITS.chunkSeconds, CAPTURE_LIMITS.videoSeconds).catch(() => []) : [];
    return { frames, sound, seconds, cut: all > seconds + 1 };
  } finally {
    video.removeAttribute("src");
    URL.revokeObjectURL(url);
  }
}
