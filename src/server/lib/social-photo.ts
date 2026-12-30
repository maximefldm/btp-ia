import "server-only";
import sharp, { type Sharp } from "sharp";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { withSystem } from "../db";
import { documents } from "../db/schema";
import { appUrl } from "../integrations/connections";
import { sign, verifySignature } from "./crypto";
import { photoVersion } from "./photo-versions";
import { storage } from "./storage";

/**
 * Photo prête pour un réseau social : redressée, en JPEG, sans position GPS ni données de l'appareil.
 * Instagram n'accepte que des formats entre 4:5 et 1,91:1 et recadre toutes les photos comme la première :
 * une photo hors format est posée entière sur un fond flou tiré d'elle-même, rien n'est coupé.
 */

const LIMITS = { limitInputPixels: 220_000_000 };
const WIDTH = 1440; // largeur maximale gardée par Instagram

async function source(companyId: string, id: string) {
  const [doc] = await withSystem((tx) => tx.select().from(documents).where(and(eq(documents.id, id), eq(documents.companyId, companyId), eq(documents.kind, "photo"), isNull(documents.deletedAt))));
  const v = doc && (await photoVersion(doc, "view"));
  return v ? (v.bytes ?? (await storage().get(v.key))) : null;
}

/** null : photo supprimée ou illisible. `ratio` : format commun imposé (Instagram). */
export async function socialPhoto(companyId: string, id: string, ratio?: number): Promise<Buffer | null> {
  const bytes = await source(companyId, id);
  if (!bytes) return null;
  try {
    const img = await sharp(bytes, LIMITS).rotate().flatten({ background: "#fff" }).toBuffer({ resolveWithObject: true });
    const jpeg = (s: Sharp) => s.toColourspace("srgb").jpeg({ quality: 90, mozjpeg: true }).toBuffer();
    if (!ratio) return await jpeg(sharp(img.data, LIMITS).resize(2048, 2048, { fit: "inside", withoutEnlargement: true }));
    const height = Math.round(WIDTH / ratio);
    if (Math.abs(img.info.width / img.info.height / ratio - 1) < 0.02) return await jpeg(sharp(img.data, LIMITS).resize(WIDTH, height, { fit: "cover" }));
    const back = await sharp(img.data, LIMITS).resize(WIDTH, height, { fit: "cover" }).blur(40).modulate({ brightness: 0.8 }).toBuffer();
    const front = await sharp(img.data, LIMITS).resize(WIDTH, height, { fit: "inside" }).toBuffer();
    return await jpeg(sharp(back).composite([{ input: front, gravity: "centre" }]));
  } catch (e) {
    console.warn("[social] photo", id, (e as Error).message);
    return null;
  }
}

/** Format commun d'une publication Instagram : celui de la première photo, ramené dans les limites. */
export async function instagramRatio(companyId: string, id: string) {
  const bytes = await source(companyId, id);
  const m = bytes && (await sharp(bytes, LIMITS).metadata().catch(() => null));
  if (!m?.width || !m.height) return null;
  const turned = (m.orientation ?? 1) >= 5; // photo couchée dans le fichier
  const r = turned ? m.height / m.width : m.width / m.height;
  return Math.round(Math.min(1.91, Math.max(0.8, r)) * 1000) / 1000;
}

// ---------- Adresse signée ----------

const ticket = z.object({ c: z.uuid(), d: z.uuid(), r: z.number().min(0.8).max(1.91).nullable(), e: z.number() });

/** Adresse temporaire d'une photo : Instagram vient la chercher lui-même, sans compte. */
export function socialPhotoPath(companyId: string, id: string, ratio: number | null, hours: number) {
  const body = Buffer.from(JSON.stringify({ c: companyId, d: id, r: ratio, e: Date.now() + hours * 3_600_000 })).toString("base64url");
  return `/api/social/${body}.${sign(`social:${body}`)}`;
}
export const socialPhotoUrl = (companyId: string, id: string, ratio: number) => `${appUrl()}${socialPhotoPath(companyId, id, ratio, 2)}`;

export async function openSocialPhoto(token: string) {
  const [body, sig, extra] = token.split(".");
  if (!body || !sig || extra !== undefined || !verifySignature(`social:${body}`, sig)) return null;
  const t = ticket.parse(JSON.parse(Buffer.from(body, "base64url").toString("utf8")));
  return t.e < Date.now() ? null : socialPhoto(t.c, t.d, t.r ?? undefined);
}
