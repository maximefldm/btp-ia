"use client";

/** L'hébergeur refuse un envoi de plus de 4,5 Mo. */
const MAX_TOTAL = 4_200_000;

/** Du plus fidèle au plus léger : on ne descend que si l'envoi ne passe pas. */
const STEPS = [[3200, 0.9], [2560, 0.86], [2048, 0.82], [1600, 0.78]] as const;

async function shrink(f: File, side: number, quality: number): Promise<File> {
  if (!f.type.startsWith("image/")) return f;
  const url = URL.createObjectURL(f);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
    const cv = document.createElement("canvas");
    cv.width = Math.round(img.naturalWidth * k);
    cv.height = Math.round(img.naturalHeight * k);
    const g = cv.getContext("2d")!;
    g.imageSmoothingQuality = "high";
    g.drawImage(img, 0, 0, cv.width, cv.height);
    const blob = await new Promise<Blob | null>((done) => cv.toBlob(done, "image/jpeg", quality));
    return blob && blob.size < f.size ? new File([blob], f.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" }) : f;
  } catch {
    return f; // Format non lu par le navigateur : le fichier part tel quel.
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Les photos partent telles quelles, avec leur date, tant que l'envoi passe. Sinon elles sont réduites juste ce qu'il faut. */
export async function prepareFiles(input: HTMLInputElement) {
  const files = [...(input.files ?? [])], weight = (l: File[]) => l.reduce((n, f) => n + f.size, 0);
  input.setCustomValidity("");
  if (weight(files) <= MAX_TOTAL) return;
  input.setCustomValidity("Un instant, les photos se préparent.");
  let out = files;
  for (const [side, quality] of STEPS) {
    // Une par une : plusieurs grandes photos ouvertes ensemble épuisent la mémoire du téléphone.
    const next: File[] = [];
    for (const f of files) next.push(await shrink(f, side, quality));
    out = next;
    if (weight(out) <= MAX_TOTAL) break;
  }
  // Une autre sélection a pu être faite entre-temps.
  if (files.some((f, i) => input.files?.[i] !== f)) return;
  if (out.some((f, i) => f !== files[i])) {
    const dt = new DataTransfer();
    out.forEach((f) => dt.items.add(f));
    input.files = dt.files;
  }
  input.setCustomValidity(weight(out) > MAX_TOTAL ? "Envoi trop lourd (4 Mo maximum) : choisissez moins de fichiers à la fois." : "");
}

/** Choix de fichiers : les photos de téléphone ne sont réduites que si l'envoi est trop lourd. */
export function FileInput({ label, name = "files", accept = "image/*,application/pdf", ...rest }: { label: string; name?: string; accept?: string; multiple?: boolean; required?: boolean; capture?: "environment" }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-xs font-medium text-muted">{label}</span>
      <input {...rest} type="file" name={name} accept={accept} onChange={(e) => void prepareFiles(e.currentTarget)} className="block w-full text-sm file:mr-3 file:rounded-lg file:border file:border-line file:bg-paper file:px-3 file:py-1.5 file:text-sm file:text-ink" />
    </label>
  );
}
