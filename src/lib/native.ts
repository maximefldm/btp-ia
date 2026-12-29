import { Capacitor } from "@capacitor/core";

/** Pont vers le téléphone quand la page tourne dans l'application installée depuis un magasin. */
export const isNative = () => Capacitor.isNativePlatform();
export const isIosApp = () => Capacitor.getPlatform() === "ios";
/** Version construite avec les clés de notification : sans elles, demander un abonnement ferme l'application Android. */
export const nativePushBuilt = () => isNative() && / BTPIA-App\/\S+ push/.test(` ${navigator.userAgent}`);

const base64 = (blob: Blob) =>
  new Promise<string>((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(",")[1] ?? "");
    r.onerror = () => no(r.error);
    r.readAsDataURL(blob);
  });

const EXT: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/json": "json", "text/csv": "csv", "application/zip": "zip", "model/vnd.usdz+zip": "usdz", "video/mp4": "mp4" };

/** Nom du fichier : celui du lien, sinon celui annoncé par le serveur, sinon d'après le type. */
export function fileName(wanted: string | null, disposition: string | null, mime: string) {
  const star = disposition?.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  const plain = disposition?.match(/filename="?([^";]+)"?/i)?.[1];
  let name = wanted || plain || "document";
  if (!wanted && star) {
    try {
      name = decodeURIComponent(star);
    } catch {}
  }
  name = name.replace(/[^\p{L}\p{N} ._()-]/gu, "_").replace(/^\.+/, "").slice(-120) || "document";
  const ext = EXT[mime.split(";")[0].trim()];
  return /\.\w{2,5}$/.test(name) || !ext ? name : `${name}.${ext}`;
}

/** Télécharge avec la session de la page, puis ouvre dans le lecteur du téléphone (PDF, photo, réalité augmentée). */
export async function openNativeFile(href: string, wanted: string | null) {
  let data: string, mime: string, disposition: string | null = null;
  const inline = href.match(/^data:([^;,]+);base64,([\s\S]*)$/);
  if (inline) [, mime, data] = inline;
  else {
    const res = await fetch(href, { credentials: "same-origin" });
    if (!res.ok || (res.redirected && new URL(res.url).pathname === "/login")) throw new Error(res.status === 401 || res.redirected ? "Session expirée : reconnectez-vous." : "Ce fichier n'est pas disponible.");
    const blob = await res.blob();
    mime = blob.type || (res.headers.get("content-type") ?? "");
    disposition = res.headers.get("content-disposition");
    data = await base64(blob);
  }
  const [{ Filesystem, Directory }, { FileViewer }] = await Promise.all([import("@capacitor/filesystem"), import("@capacitor/file-viewer")]);
  // Un seul dossier, vidé à chaque ouverture : aucun document de l'entreprise ne s'accumule sur le téléphone.
  await Filesystem.rmdir({ path: "ouverts", directory: Directory.Cache, recursive: true }).catch(() => {});
  const { uri } = await Filesystem.writeFile({ path: `ouverts/${fileName(wanted, disposition, mime)}`, data, directory: Directory.Cache, recursive: true });
  try {
    await FileViewer.openDocumentFromLocalPath({ path: uri });
  } catch {
    // Aucun lecteur pour ce type (ex. export JSON) : la personne choisit où l'envoyer.
    const { Share } = await import("@capacitor/share");
    await Share.share({ files: [uri] }).catch(() => {});
  }
}

/** Au-delà, le fichier tiendrait mal en mémoire : il se télécharge, il ne se partage pas. */
const SHARE_MAX = 80 * 1024 * 1024;

/** Feuille de partage du téléphone (WhatsApp, email, enregistrer dans Photos). false : la personne l'a fermée ou elle n'existe pas ici. */
export async function shareFile(href: string, name: string, size: number): Promise<boolean> {
  if (size > SHARE_MAX) throw new Error("Vidéo trop lourde pour être partagée d'ici. Montrez-la au client dans son espace, ou téléchargez-la.");
  const res = await fetch(href, { credentials: "same-origin" });
  if (!res.ok) throw new Error("Ce fichier n'est pas disponible.");
  const blob = await res.blob();
  if (isNative()) {
    const [{ Filesystem, Directory }, { Share }] = await Promise.all([import("@capacitor/filesystem"), import("@capacitor/share")]);
    await Filesystem.rmdir({ path: "partages", directory: Directory.Cache, recursive: true }).catch(() => {});
    const { uri } = await Filesystem.writeFile({ path: `partages/${fileName(name, null, blob.type)}`, data: await base64(blob), directory: Directory.Cache, recursive: true });
    return Share.share({ files: [uri] }).then(() => true, () => false);
  }
  const file = new File([blob], name, { type: blob.type });
  if (!navigator.canShare?.({ files: [file] })) return false;
  return navigator.share({ files: [file] }).then(() => true, () => false);
}
/** Plusieurs photos et leur texte vers l'application choisie. Certaines (Instagram) ignorent le texte : il est aussi copié. */
export async function sharePost(hrefs: string[], text: string): Promise<boolean> {
  await navigator.clipboard?.writeText(text).catch(() => {});
  const blobs = await Promise.all(hrefs.map(async (h) => {
    const res = await fetch(h);
    if (!res.ok) throw new Error("Photo indisponible. Rechargez la page.");
    return res.blob();
  }));
  if (isNative()) {
    const [{ Filesystem, Directory }, { Share }] = await Promise.all([import("@capacitor/filesystem"), import("@capacitor/share")]);
    await Filesystem.rmdir({ path: "partages", directory: Directory.Cache, recursive: true }).catch(() => {});
    const files: string[] = [];
    for (const [i, b] of blobs.entries()) files.push((await Filesystem.writeFile({ path: `partages/photo-${i + 1}.jpg`, data: await base64(b), directory: Directory.Cache, recursive: true })).uri);
    return Share.share({ text, ...(files.length ? { files } : {}) }).then(() => true, () => false);
  }
  const files = blobs.map((b, i) => new File([b], `photo-${i + 1}.jpg`, { type: "image/jpeg" }));
  return navigator.share({ text, ...(files.length ? { files } : {}) }).then(() => true, () => false);
}
export const canShareFiles = () => isNative() || (typeof navigator !== "undefined" && !!navigator.canShare?.({ files: [new File([""], "a.jpg", { type: "image/jpeg" })] }));
