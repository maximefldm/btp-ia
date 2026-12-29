import { CameraPreview } from "@capgo/camera-preview";
import { Directory, Filesystem } from "@capacitor/filesystem";
import { Capacitor, type PluginListenerHandle } from "@capacitor/core";
import { isIosApp, isNative } from "./native";
import { blank, lighten, type Prepared } from "./photo";

/**
 * L'appareil photo de BTP IA. Deux moteurs derrière la même façade : celui du téléphone dans l'application
 * (tous les objectifs, 24 ou 48 mégapixels, 4K), celui du navigateur ailleurs.
 */

export type Mode = "photo" | "video";
export type Flash = "off" | "auto" | "on";
export interface Rect { x: number; y: number; width: number; height: number }
export interface Lens { zooms: number[]; zoom: number; flash: Flash[]; min: number; max: number }
export interface Options { mode: Mode; front: boolean; rect: Rect; maxMegapixels: 24 | 48; video4k: boolean }

export interface Engine {
  start(o: Options): Promise<Lens>;
  /** Place de l'image à l'écran (téléphone tourné, fenêtre redimensionnée). */
  place(rect: Rect): void;
  zoom(level: number): Promise<void>;
  flash(f: Flash, mode: Mode): Promise<void>;
  focus(x: number, y: number): void;
  photo(): Promise<Prepared>;
  /** `maxBytes` : arrêt net avant que le fichier dépasse ce que le stockage accepte. */
  record(maxBytes: number): Promise<void>;
  /** null : l'enregistrement n'a rien donné. */
  finish(): Promise<Prepared | null>;
  /** Poids de la vidéo en cours, quand il est connu. */
  recorded(): number | null;
  /** Faux quand le téléphone a repris la caméra pendant que l'application était cachée. */
  alive(): boolean;
  /** Le téléphone a coupé l'enregistrement (appel, mémoire pleine). */
  onCut: (() => void) | null;
  stop(): Promise<void>;
}

export class CameraRefused extends Error {}
export class CameraMissing extends Error {}

const stamp = () => {
  const d = new Date(), p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}h${p(d.getMinutes())}m${p(d.getSeconds())}`;
};

/** Application : le module caméra affiche l'image derrière la page, rendue transparente. */
class NativeEngine implements Engine {
  onCut: (() => void) | null = null;
  private front = false;
  private poster: Blob | null = null;
  private since = 0;
  private size = { width: 0, height: 0 };
  private side = 1080;
  private cut: { videoFilePath: string } | null = null;
  private subs: PluginListenerHandle[] = [];

  async start(o: Options): Promise<Lens> {
    const sound = o.mode === "video";
    const ask = await CameraPreview.requestPermissions({ disableAudio: !sound, showSettingsAlert: false });
    if (ask.camera !== "granted") throw new CameraRefused();
    this.front = o.front;
    this.side = o.video4k ? 2160 : 1080;
    const { width, height } = o.rect;
    try {
      await CameraPreview.start({
        position: o.front ? "front" : "rear",
        x: Math.round(o.rect.x),
        y: Math.round(o.rect.y),
        aspectRatio: sound ? "16:9" : "4:3",
        aspectMode: "contain",
        toBack: true,
        storeToFile: true,
        force: true,
        // Micro refusé : la vidéo se fait quand même, sans le son.
        disableAudio: !sound || ask.microphone !== "granted",
        enableVideoMode: sound,
        videoQuality: sound ? (o.video4k ? "2160p" : "1080p") : "high",
        ...(sound ? { videoStabilizationMode: "auto" as const } : { captureResolution: o.maxMegapixels === 48 ? { width: 8064, height: 6048 } : { width: 5712, height: 4284 } }),
      });
    } catch (e) {
      throw /permission|denied|authori/i.test(String((e as Error).message)) ? new CameraRefused() : new CameraMissing((e as Error).message);
    }
    await CameraPreview.setPreviewSize({ x: Math.round(o.rect.x), y: Math.round(o.rect.y), width: Math.round(width), height: Math.round(height) }).catch(() => {});
    this.subs.push(
      await CameraPreview.addListener("recordingFinished", (r) => { this.cut = r; this.onCut?.(); }),
      await CameraPreview.addListener("cameraInterrupted", () => this.onCut?.()),
    );
    const [zooms, range, flashes] = await Promise.all([
      CameraPreview.getZoomButtonValues().then((r) => r.values, () => [1]),
      CameraPreview.getZoom().catch(() => null),
      CameraPreview.getSupportedFlashModes().then((r) => r.result as string[], () => [] as string[]),
    ]);
    const usable = [...new Set(zooms.map((z) => Math.round(z * 10) / 10))].filter((z) => !range || (z >= Math.floor(range.min * 10) / 10 && z <= range.max)).slice(0, 5);
    return { zooms: usable.length ? usable : [1], zoom: 1, flash: (["off", "auto", "on"] as const).filter((f) => flashes.includes(f) || (sound && f === "on" && flashes.includes("torch"))), min: range?.min ?? 1, max: Math.min(range?.max ?? 1, 15) };
  }
  place(r: Rect) {
    void CameraPreview.setPreviewSize({ x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }).catch(() => {});
  }
  async zoom(level: number) { await CameraPreview.setZoom({ level, ramp: false, autoFocus: true }); }
  async flash(f: Flash, mode: Mode) { await CameraPreview.setFlashMode({ flashMode: mode === "video" ? (f === "off" ? "off" : "torch") : f }).catch(() => {}); }
  focus(x: number, y: number) { void CameraPreview.setFocus({ x, y }).catch(() => {}); }

  async photo(): Promise<Prepared> {
    const at = new Date();
    const { value } = await CameraPreview.capture({ quality: 97, photoQualityPrioritization: "quality", orientation: "device" });
    const { data } = await Filesystem.readFile({ path: value });
    void Filesystem.deleteFile({ path: value }).catch(() => {});
    return lighten(new File([typeof data === "string" ? bytes(data) : data], `Photo ${stamp()}.jpg`, { type: "image/jpeg" }), at);
  }
  async record(maxBytes: number) {
    this.cut = null;
    // Image d'attente : prise juste avant, le film ne se relit pas pendant l'enregistrement.
    this.poster = await CameraPreview.captureSample({ quality: 85 }).then((r) => new Blob([bytes(r.value)], { type: "image/jpeg" }), () => null);
    if (this.poster) this.size = await createImageBitmap(this.poster).then((b) => ({ width: b.width, height: b.height }), () => ({ width: 0, height: 0 }));
    this.since = Date.now();
    await CameraPreview.startRecordVideo({ videoCodec: "hvc1", maxFileSize: maxBytes });
  }
  async finish(): Promise<Prepared | null> {
    const seconds = (Date.now() - this.since) / 1000, at = new Date(this.since);
    const r = this.cut ?? (await CameraPreview.stopRecordVideo().catch(() => this.cut));
    if (!r?.videoFilePath) return null;
    const name = `Vidéo ${stamp()}.mp4`, path = `envois/${crypto.randomUUID()}.mp4`;
    const from = r.videoFilePath.startsWith("file:") || !r.videoFilePath.startsWith("/") ? r.videoFilePath : `file://${r.videoFilePath}`;
    // Sorti du dossier temporaire, que le téléphone vide quand il manque de place.
    await Filesystem.mkdir({ path: "envois", directory: Directory.Data, recursive: true }).catch(() => {});
    await Filesystem.rename({ from, to: path, toDirectory: Directory.Data });
    const { size } = await Filesystem.stat({ path, directory: Directory.Data });
    // Mesures lues dans le film ; à défaut, celles qui ont été demandées.
    const upright = this.size.height >= this.size.width, long = (this.side * 16) / 9, uri = await Filesystem.getUri({ path, directory: Directory.Data }).catch(() => null);
    const real = (uri && (await measure(Capacitor.convertFileSrc(uri.uri)))) || { width: upright ? this.side : long, height: upright ? long : this.side, durationS: seconds };
    return {
      file: this.poster ?? (await blank()),
      name: name.replace(".mp4", ".jpg"),
      original: { source: { path }, name, mime: "video/mp4", size, video: true, ...real, takenAt: at.toISOString() },
    };
  }
  recorded() { return null; }
  alive() { return true; }
  async stop() {
    for (const s of this.subs.splice(0)) void s.remove();
    await CameraPreview.stop({ force: true }).catch(() => {});
  }
}

/** Taille et durée d'un film gardé sur l'appareil, sans le charger en entier. */
function measure(url: string) {
  return new Promise<{ width: number; height: number; durationS: number } | null>((done) => {
    const v = document.createElement("video"), end = (r: { width: number; height: number; durationS: number } | null) => { clearTimeout(t); v.removeAttribute("src"); done(r); };
    const t = setTimeout(() => end(null), 3000);
    v.preload = "metadata";
    v.onloadedmetadata = () => end(v.videoWidth && Number.isFinite(v.duration) ? { width: v.videoWidth, height: v.videoHeight, durationS: v.duration } : null);
    v.onerror = () => end(null);
    v.src = url;
  });
}

function bytes(base64: string) {
  const bin = atob(base64), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

type ZoomCaps = MediaTrackCapabilities & { zoom?: { min: number; max: number }; torch?: boolean };
interface StillCapture { takePhoto(o?: { imageWidth?: number; imageHeight?: number; fillLightMode?: string }): Promise<Blob>; getPhotoCapabilities(): Promise<{ imageWidth?: { max: number }; imageHeight?: { max: number }; fillLightMode?: string[] }> }
declare global { interface Window { ImageCapture?: new (t: MediaStreamTrack) => StillCapture } }

/** Navigateur : la plus grande image que la caméra veut bien donner, et une vidéo jusqu'à la 4K. */
class WebEngine implements Engine {
  onCut: (() => void) | null = null;
  private stream: MediaStream | null = null;
  private rec: MediaRecorder | null = null;
  private parts: Blob[] = [];
  private since = 0;
  private light: Flash = "off";
  private still: StillCapture | null = null;
  constructor(private view: HTMLVideoElement) {}

  private get track() { return this.stream?.getVideoTracks()[0]; }
  async start(o: Options): Promise<Lens> {
    if (!navigator.mediaDevices?.getUserMedia) throw new CameraMissing();
    await this.stop();
    const video: MediaTrackConstraints = { facingMode: o.front ? "user" : "environment", ...(o.mode === "photo" ? { width: { ideal: 4032 }, height: { ideal: 3024 } } : { width: { ideal: o.video4k ? 3840 : 1920 }, height: { ideal: o.video4k ? 2160 : 1080 }, frameRate: { ideal: 30 } }) };
    const audio = o.mode === "video" ? { echoCancellation: false, noiseSuppression: true } : false;
    const open = (a: MediaStreamConstraints["audio"]) => navigator.mediaDevices.getUserMedia({ video, audio: a });
    try {
      this.stream = await open(audio).catch((e) => { if (!audio) throw e; return open(false); }); // micro refusé : vidéo sans le son
    } catch (e) {
      throw ["NotAllowedError", "SecurityError"].includes((e as Error).name) ? new CameraRefused() : new CameraMissing();
    }
    this.view.srcObject = this.stream;
    await this.view.play().catch(() => {});
    const track = this.track!, caps = (track.getCapabilities?.() ?? {}) as ZoomCaps;
    try { this.still = window.ImageCapture ? new window.ImageCapture(track) : null; } catch { this.still = null; }
    const fill = o.mode === "photo" ? ((await this.still?.getPhotoCapabilities().catch(() => null))?.fillLightMode ?? []) : [];
    const z = caps.zoom;
    return {
      zooms: z ? [0.5, 1, 2, 5].filter((v) => v >= z.min && v <= z.max) : [1],
      zoom: 1,
      flash: o.mode === "photo" ? (fill.length ? ["off", ...(fill.includes("auto") ? ["auto" as const] : []), ...(fill.includes("flash") ? ["on" as const] : [])] : []) : caps.torch ? ["off", "on"] : [],
      min: z?.min ?? 1,
      max: z?.max ?? 1,
    };
  }
  place() {}
  async zoom(level: number) { await this.track?.applyConstraints({ advanced: [{ zoom: level } as MediaTrackConstraintSet] }).catch(() => {}); }
  async flash(f: Flash, mode: Mode) {
    this.light = f;
    if (mode === "video") await this.track?.applyConstraints({ advanced: [{ torch: f !== "off" } as MediaTrackConstraintSet] }).catch(() => {});
  }
  focus() {}

  async photo(): Promise<Prepared> {
    const at = new Date(), name = `Photo ${stamp()}.jpg`;
    // La photo du capteur quand le navigateur la donne, sinon l'image affichée, à sa taille réelle.
    if (this.still) {
      const caps = await this.still.getPhotoCapabilities().catch(() => null);
      const size = caps?.imageWidth?.max && caps.imageHeight?.max ? { imageWidth: caps.imageWidth.max, imageHeight: caps.imageHeight.max } : {};
      const light = caps?.fillLightMode?.length ? { fillLightMode: this.light === "on" ? "flash" : this.light } : {};
      const blob = await this.still.takePhoto({ ...size, ...light }).catch(() => this.still!.takePhoto().catch(() => null));
      if (blob?.size) return lighten(new File([blob], name, { type: blob.type || "image/jpeg" }), at);
    }
    const cv = document.createElement("canvas");
    cv.width = this.view.videoWidth;
    cv.height = this.view.videoHeight;
    cv.getContext("2d")!.drawImage(this.view, 0, 0);
    const blob = await new Promise<Blob | null>((ok) => cv.toBlob(ok, "image/jpeg", 0.95));
    if (!blob) throw new Error("La photo n'a pas pu être prise.");
    return lighten(new File([blob], name, { type: "image/jpeg" }), at);
  }
  async record(maxBytes: number) {
    if (typeof MediaRecorder === "undefined" || !this.stream) throw new Error("Ce navigateur n'enregistre pas de vidéo.");
    const type = ["video/mp4;codecs=hvc1", "video/mp4;codecs=avc1.640033,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t));
    const { width = 1920 } = this.track?.getSettings() ?? {};
    this.parts = [];
    this.rec = new MediaRecorder(this.stream, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: width >= 3000 ? 40_000_000 : 16_000_000, audioBitsPerSecond: 160_000 });
    this.rec.ondataavailable = (e) => {
      if (e.data.size) this.parts.push(e.data);
      if ((this.recorded() ?? 0) > maxBytes * 0.92) this.onCut?.();
    };
    this.rec.onerror = () => this.onCut?.();
    this.rec.start(1000);
    this.since = Date.now();
  }
  alive() { return this.track?.readyState === "live"; }
  recorded() { return this.parts.reduce((n, p) => n + p.size, 0); }
  async finish(): Promise<Prepared | null> {
    const rec = this.rec;
    if (!rec) return null;
    const seconds = (Date.now() - this.since) / 1000, at = new Date(this.since);
    if (rec.state !== "inactive") await new Promise<void>((ok) => { rec.onstop = () => ok(); rec.stop(); });
    this.rec = null;
    const type = (rec.mimeType || "video/webm").split(";")[0], blob = new Blob(this.parts, { type });
    this.parts = [];
    if (!blob.size) return null;
    const p = await lighten(new File([blob], `Vidéo ${stamp()}.${type.includes("mp4") ? "mp4" : "webm"}`, { type }), at);
    if (p.original) p.original.durationS ??= seconds;
    return p;
  }
  async stop() {
    if (this.rec && this.rec.state !== "inactive") this.rec.stop();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = this.still = this.rec = null;
    this.view.srcObject = null;
  }
}

export const cameraEngine = (view: HTMLVideoElement): Engine => (isNative() ? new NativeEngine() : new WebEngine(view));
/** Poids approximatif d'une vidéo, pour prévenir avant que le fichier soit trop lourd pour le stockage (octets par seconde). */
export const videoRate = (video4k: boolean) => (video4k ? (isIosApp() ? 3_200_000 : 6_000_000) : isIosApp() ? 1_100_000 : 2_200_000);
