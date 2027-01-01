import "server-only";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { and, eq, isNull } from "drizzle-orm";
import { withTenant } from "../db";
import { documents } from "../db/schema";
import { storage } from "./storage";

type Doc = typeof documents.$inferSelect;
/** Formats que le serveur sait redimensionner. Un HEIC d'iPhone arrive toujours avec sa version légère, faite par le téléphone. */
const RASTER = ["image/jpeg", "image/png", "image/webp"];
/** En dessous, l'original se charge aussi vite qu'une copie réduite. */
const LIGHT_ENOUGH = 700_000;

/**
 * Image à montrer : `thumb` (grilles, 480 px) ou `view` (plein écran, 2 048 px). Faite une fois depuis l'original, puis gardée.
 * null : rien à montrer (vidéo sans image d'attente, format inconnu) ; l'original reste téléchargeable.
 */
export async function photoVersion(doc: Doc, size: "thumb" | "view"): Promise<{ key: string; mime: string; bytes?: Uint8Array } | null> {
  if (size === "thumb" && doc.thumbKey) return { key: doc.thumbKey, mime: "image/webp" };
  if (size === "view" && doc.previewKey) return { key: doc.previewKey, mime: "image/jpeg" };
  const raster = RASTER.includes(doc.mimeType);
  if (size === "view" && raster && doc.sizeBytes <= LIGHT_ENOUGH) return { key: doc.storageKey, mime: doc.mimeType };
  const source = doc.previewKey ?? (raster ? doc.storageKey : null);
  if (!source) return null;
  const img = sharp(await storage().get(source), { limitInputPixels: 220_000_000 }).rotate();
  const out = size === "thumb"
    ? img.resize(480, 480, { fit: "inside", withoutEnlargement: true }).webp({ quality: 78 })
    // Le profil de couleurs du téléphone (Display P3) est gardé : les teintes restent celles de l'original.
    : img.resize(2048, 2048, { fit: "inside", withoutEnlargement: true }).keepIccProfile().flatten({ background: "#fff" }).jpeg({ quality: 86, mozjpeg: true });
  const bytes = await out.toBuffer().catch(() => null);
  if (!bytes) return null;
  const key = `${doc.companyId}/${randomUUID()}`, mime = size === "thumb" ? "image/webp" : "image/jpeg";
  await storage().put(key, bytes, mime);
  const col = size === "thumb" ? documents.thumbKey : documents.previewKey;
  const kept = await withTenant(doc.companyId, (tx) => tx.update(documents).set(size === "thumb" ? { thumbKey: key } : { previewKey: key }).where(and(eq(documents.id, doc.id), isNull(col))).returning({ id: documents.id }));
  // Faite au même moment par une autre demande : la sienne est gardée.
  if (!kept.length) await storage().remove(key).catch(() => undefined);
  return { key, mime, bytes };
}
