"use client";

/** L'hébergeur refuse un envoi de plus de 4,5 Mo. */
const MAX_TOTAL = 4_200_000;

export async function shrink(f: File): Promise<File> {
  if (!f.type.startsWith("image/") || f.size < 900_000) return f;
  try {
    const img = await createImageBitmap(f);
    const k = Math.min(1, 2200 / Math.max(img.width, img.height));
    const cv = document.createElement("canvas");
    cv.width = Math.round(img.width * k);
    cv.height = Math.round(img.height * k);
    cv.getContext("2d")!.drawImage(img, 0, 0, cv.width, cv.height);
    const blob = await new Promise<Blob | null>((done) => cv.toBlob(done, "image/jpeg", 0.85));
    return blob && blob.size < f.size ? new File([blob], f.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" }) : f;
  } catch {
    return f; // Format non lu par le navigateur : le fichier part tel quel.
  }
}

/** Réduit les photos choisies et bloque un envoi trop lourd. */
export async function prepareFiles(input: HTMLInputElement) {
  const files = [...(input.files ?? [])];
  input.setCustomValidity("");
  if (!files.length) return;
  input.setCustomValidity("Un instant, les photos se préparent.");
  const out = await Promise.all(files.map(shrink));
  // Une autre sélection a pu être faite entre-temps.
  if (files.some((f, i) => input.files?.[i] !== f)) return;
  if (out.some((f, i) => f !== files[i])) {
    const dt = new DataTransfer();
    out.forEach((f) => dt.items.add(f));
    input.files = dt.files;
  }
  input.setCustomValidity(out.reduce((n, f) => n + f.size, 0) > MAX_TOTAL ? "Envoi trop lourd (4 Mo maximum) : choisissez moins de fichiers à la fois." : "");
}

/** Choix de fichiers : les photos de téléphone sont réduites avant l'envoi, en restant lisibles. */
export function FileInput({ label, name = "files", accept = "image/*,application/pdf", ...rest }: { label: string; name?: string; accept?: string; multiple?: boolean; required?: boolean; capture?: "environment" }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-xs font-medium text-muted">{label}</span>
      <input {...rest} type="file" name={name} accept={accept} onChange={(e) => void prepareFiles(e.currentTarget)} className="block w-full text-sm file:mr-3 file:rounded-lg file:border file:border-line file:bg-paper file:px-3 file:py-1.5 file:text-sm file:text-ink" />
    </label>
  );
}
