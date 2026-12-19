import "server-only";
import { AppError } from "./errors";

/** Lit un fichier CSV envoyé par formulaire. Excel enregistre souvent en Windows-1252 : bascule si l'UTF-8 n'est pas valide. */
export async function readCsvFile(file: FormDataEntryValue | null, maxBytes = 2_000_000) {
  if (!(file instanceof File) || !file.size) throw new AppError("Choisissez un fichier CSV", "invalid");
  if (file.size > maxBytes) throw new AppError(`Fichier trop volumineux (${Math.round(maxBytes / 1_000_000)} Mo maximum)`, "limit");
  const buf = new Uint8Array(await file.arrayBuffer());
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder("windows-1252").decode(buf);
  }
}
