import type { OriginalFile } from "./offline/store";
import { queueAdd } from "./offline/store";

/**
 * Photos et vidéos en qualité d'origine. L'original n'est jamais modifié : on fabrique à côté une image légère,
 * qui part la première et sert à l'affichage. L'original suit en morceaux (offline/originals.ts).
 */

/** L'hébergeur refuse un envoi de plus de 4,5 Mo. */
export const LIGHT_MAX = 4_000_000;
const SIDE = 2048;
/** Formats que tous les navigateurs affichent : une photo légère de ce type part seule, sans copie. */
const PLAIN = ["image/jpeg", "image/png", "image/webp"];

export interface Prepared { file: Blob; name: string; original?: OriginalFile }

async function draw(src: CanvasImageSource, w: number, h: number, quality = 0.86): Promise<Blob> {
  const k = Math.min(1, SIDE / Math.max(w, h));
  const cv = document.createElement("canvas");
  cv.width = Math.max(1, Math.round(w * k));
  cv.height = Math.max(1, Math.round(h * k));
  const g = cv.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  g.drawImage(src, 0, 0, cv.width, cv.height);
  const blob = await new Promise<Blob | null>((ok) => cv.toBlob(ok, "image/jpeg", quality));
  cv.width = cv.height = 0; // Safari garde sinon la mémoire de l'image
  if (!blob) throw new Error("Image illisible");
  return blob;
}

/** Image neutre quand le navigateur ne sait pas lire le fichier : l'original part quand même. */
export async function blank(): Promise<Blob> {
  const cv = document.createElement("canvas");
  cv.width = 640;
  cv.height = 480;
  const g = cv.getContext("2d")!;
  g.fillStyle = "#1b2233";
  g.fillRect(0, 0, 640, 480);
  return new Promise((ok, no) => cv.toBlob((b) => (b ? ok(b) : no(new Error("Image illisible"))), "image/jpeg", 0.8));
}

/** Image d'attente d'une vidéo, sa taille et sa durée. */
export async function videoPoster(file: Blob): Promise<{ poster: Blob; width: number | null; height: number | null; durationS: number | null }> {
  const url = URL.createObjectURL(file), v = document.createElement("video");
  v.muted = v.playsInline = true;
  v.preload = "auto";
  const wait = (event: string) => new Promise<void>((ok, no) => {
    const t = setTimeout(() => no(new Error("Vidéo illisible")), 8000);
    v.addEventListener(event, () => { clearTimeout(t); ok(); }, { once: true });
    v.addEventListener("error", () => { clearTimeout(t); no(new Error("Vidéo illisible")); }, { once: true });
  });
  try {
    const ready = wait("loadeddata");
    v.src = url;
    v.load();
    await ready;
    // Une vidéo enregistrée par le navigateur ne dit pas toujours sa durée.
    const durationS = Number.isFinite(v.duration) ? v.duration : null;
    const seeked = wait("seeked");
    v.currentTime = Math.min(0.5, (durationS ?? 1) / 2);
    await seeked;
    return { poster: await draw(v, v.videoWidth, v.videoHeight), width: v.videoWidth || null, height: v.videoHeight || null, durationS };
  } catch {
    return { poster: await blank(), width: null, height: null, durationS: null };
  } finally {
    v.removeAttribute("src");
    v.load();
    URL.revokeObjectURL(url);
  }
}

/** Prépare une photo ou une vidéo : ce qui part tout de suite, et l'original quand il est à part. */
export async function lighten(f: File, takenAt: Date | null = null): Promise<Prepared> {
  const stem = f.name.replace(/\.[^.]+$/, "") || "photo";
  const base = { source: f, name: f.name, mime: f.type, size: f.size, takenAt: takenAt?.toISOString() ?? null };
  if (f.type.startsWith("video/") || /\.(mov|mp4|webm|m4v)$/i.test(f.name)) {
    const p = await videoPoster(f);
    return { file: p.poster, name: `${stem}.jpg`, original: { ...base, video: true, width: p.width, height: p.height, durationS: p.durationS } };
  }
  const heic = /hei[cf]/i.test(f.type) || /\.hei[cf]$/i.test(f.name);
  if (!heic && !PLAIN.includes(f.type)) return { file: f, name: f.name };
  if (!heic && f.size <= LIGHT_MAX) return { file: f, name: f.name };
  let light: Blob, width: number | null = null, height: number | null = null;
  try {
    // Une balise image plutôt qu'un bitmap : le téléphone la réduit pendant la lecture, sans ouvrir 48 mégapixels en mémoire.
    const url = URL.createObjectURL(f), img = new Image();
    try {
      img.src = url;
      await img.decode();
      [width, height] = [img.naturalWidth, img.naturalHeight];
      light = await draw(img, width, height);
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    if (heic && f.size <= LIGHT_MAX) return { file: f, name: f.name };
    light = await blank();
  }
  return { file: light, name: `${stem}.jpg`, original: { ...base, video: false, width, height, durationS: null } };
}

/** Met une photo ou une vidéo dans la file de l'appareil. L'appelant lance ensuite l'envoi (flush). */
export async function queueShot(o: { owner: string; siteId: string; zoneId?: string | null; captureId?: string; description?: string | null; shot: Prepared; label: string; at?: Date }) {
  const id = crypto.randomUUID();
  await queueAdd({ id, owner: o.owner, kind: "photo", at: (o.at ?? new Date()).toISOString(), payload: { siteId: o.siteId, zoneId: o.zoneId ?? null, captureId: o.captureId, description: o.description ?? null, file: o.shot.file, name: o.shot.name, original: o.shot.original }, label: o.label });
  // Sans cela, le téléphone peut effacer la file quand il manque de place.
  void navigator.storage?.persist?.().catch(() => {});
  return id;
}
