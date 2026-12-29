import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { and, asc, desc, eq, inArray, notLike, isNull, sql } from "drizzle-orm";
import { auditLogs, documents, siteDefects, siteZones, users } from "../db/schema";
import { withSystem } from "../db";
import { record } from "../events/record";
import { scanBytes } from "../lib/antivirus";
import { sign, verifySignature } from "../lib/crypto";
import { AppError, notFound } from "../lib/errors";
import { envLimit } from "../lib/limits";
import { storage } from "../lib/storage";
import { assertSiteAccess, requirePerm, type Ctx } from "../permissions";
import { sniff, takenDate, visibleDocumentScope } from "./documents";
import { mutate, parse, read, zId } from "./_base";
import { assertQuota } from "./support";

/**
 * Originaux des photos et des vidéos. La version légère arrive d'abord (elle crée la fiche, tout le monde la voit),
 * l'original suit en morceaux, directement vers le stockage, et reprend où il en était après une coupure.
 */

const MB = 1024 * 1024;
/** Taille acceptée par fichier : dépend de l'abonnement au stockage (50 Mo sur Supabase gratuit). */
export const maxOriginalBytes = () => envLimit("STORAGE_MAX_FILE_MB", 50) * MB;
/** Plus petit morceau admis par les stockages S3 : une coupure ne fait perdre que cela. */
const PART = 5 * MB;
const TICKET_MS = 7 * 86_400_000;
const SCAN_MAX = 100 * MB;

const MEDIA = /^(image\/(jpeg|png|webp|heic)|video\/(mp4|webm|quicktime))$/;
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov" };

const ticketInput = z.object({ documentId: zId, key: z.string().max(100), uploadId: z.string().max(2000), size: z.number().int().positive(), until: z.number(), ticket: z.string().max(200) });
type Ticket = z.infer<typeof ticketInput>;
const seal = (ctx: Ctx, t: Omit<Ticket, "ticket">) => `original:${ctx.userId}:${t.documentId}:${t.key}:${t.uploadId}:${t.size}:${t.until}`;

/** Fiche qui attend encore son original. Seule la personne qui a pris la photo peut l'envoyer. */
async function pending(ctx: Ctx, id: string) {
  requirePerm(ctx, "documents.write");
  const [doc] = await read(ctx, async (tx) => tx.select().from(documents).where(and(eq(documents.id, id), eq(documents.uploadedBy, ctx.userId), await visibleDocumentScope(tx, ctx))));
  if (!doc) throw notFound("Photo");
  return doc;
}

const tooBig = (max: number) => new AppError(`Fichier trop lourd pour l'espace de stockage (${Math.round(max / MB)} Mo maximum par fichier)`, "limit");

/** Ouvre l'envoi. `done` : l'original est déjà là. `direct` : pas d'envoi en morceaux avec ce stockage, passer par l'application. */
export async function startOriginal(ctx: Ctx, input: unknown) {
  const d = parse(z.object({ documentId: zId, size: z.number().int().positive() }), input);
  const doc = await pending(ctx, d.documentId);
  if (!doc.originalPending) return { state: "done" as const };
  const max = maxOriginalBytes();
  if (d.size > max) throw tooBig(max);
  await assertQuota(ctx.companyId, "storage", d.size);
  const st = storage();
  if (!st.parts) return { state: "direct" as const };
  const key = `${ctx.companyId}/${randomUUID()}`;
  const t = { documentId: doc.id, key, uploadId: await st.parts.start(key, "application/octet-stream"), size: d.size, until: Date.now() + TICKET_MS };
  return { state: "parts" as const, partSize: PART, upload: { ...t, ticket: sign(seal(ctx, t)) } };
}

function checked(ctx: Ctx, input: unknown) {
  const t = parse(ticketInput, input);
  if (!t.key.startsWith(`${ctx.companyId}/`) || !verifySignature(seal(ctx, t), t.ticket)) throw new AppError("Envoi non reconnu", "forbidden");
  return t;
}

/** Où en est l'envoi, et les adresses des prochains morceaux. `gone` : à recommencer du début. */
export async function originalParts(ctx: Ctx, input: unknown) {
  const { upload, numbers } = parse(z.object({ upload: ticketInput, numbers: z.array(z.number().int().min(1).max(10_000)).max(20).default([]) }), input);
  const t = checked(ctx, upload);
  if (!(await pending(ctx, t.documentId)).originalPending) return { state: "done" as const };
  const parts = storage().parts;
  const got = t.until > Date.now() && parts ? await parts.done(t.key, t.uploadId) : null;
  if (!got || !parts) return { state: "gone" as const };
  const received = got.map((p) => p.number);
  const need = numbers.filter((n) => !received.includes(n));
  const urls = need.length ? await parts.urls(t.key, t.uploadId, need) : [];
  return { state: "parts" as const, received, urls: need.map((n, i) => ({ number: n, url: urls[i] })) };
}

/** Tous les morceaux sont là : le fichier est recollé, contrôlé, et devient l'original de la fiche. */
export async function finishOriginal(ctx: Ctx, input: unknown) {
  const t = checked(ctx, input);
  if (!(await pending(ctx, t.documentId)).originalPending) return { state: "done" as const };
  const st = storage();
  const got = st.parts ? await st.parts.done(t.key, t.uploadId) : null;
  if (!got || !st.parts) {
    // Recollé par un essai précédent dont la réponse s'est perdue.
    if ((await st.size?.(t.key).catch(() => 0)) !== t.size) return { state: "gone" as const };
  } else {
    if (got.reduce((n, p) => n + p.size, 0) !== t.size) return { state: "missing" as const };
    await st.parts.finish(t.key, t.uploadId, got.sort((a, b) => a.number - b.number));
  }
  await attach(ctx, t.documentId, t.key, t.size);
  return { state: "done" as const };
}

/** Stockage sans envoi en morceaux (serveur local) : le fichier passe par l'application. */
export async function putOriginal(ctx: Ctx, documentId: string, bytes: Uint8Array) {
  const doc = await pending(ctx, parse(zId, documentId));
  if (!doc.originalPending) return;
  if (bytes.length > maxOriginalBytes()) throw tooBig(maxOriginalBytes());
  await assertQuota(ctx.companyId, "storage", bytes.length);
  const key = `${ctx.companyId}/${randomUUID()}`;
  await storage().put(key, bytes, "application/octet-stream");
  await attach(ctx, doc.id, key, bytes.length);
}

async function attach(ctx: Ctx, documentId: string, key: string, size: number) {
  const st = storage();
  let mine = true; // tant que la fiche ne pointe pas sur ce fichier, un refus l'efface
  try {
    const { bytes: head } = await st.range(key, 0, Math.min(size, 131_072) - 1);
    const type = sniff(head);
    if (!type || !MEDIA.test(type.mime)) throw new AppError("Ce fichier n'est ni une photo ni une vidéo", "invalid");
    // Un fichier reconnu comme image ou vidéo n'est jamais exécuté ; l'antivirus le relit quand même jusqu'à 100 Mo.
    if (process.env.CLAMAV_HOST && size <= SCAN_MAX) {
      const scan = await scanBytes(await st.get(key));
      if (scan.status === "infected") {
        await withSystem((s) => s.insert(auditLogs).values({ companyId: ctx.companyId, userId: ctx.userId, actor: "system", action: "document.virus_blocked", entityType: "document", entityId: documentId, data: { signature: scan.signature } }));
        throw new AppError(`Fichier refusé : menace détectée (${scan.signature})`, "invalid");
      }
    }
    await mutate(ctx, async (tx) => {
      const [doc] = await tx.select().from(documents).where(eq(documents.id, documentId)).for("update");
      if (!doc) throw notFound("Photo");
      if (!doc.originalPending) {
        mine = doc.storageKey !== key; // même envoi confirmé deux fois
        if (!mine) return;
        throw new AppError("Original déjà reçu", "conflict");
      }
      if (type.mime.startsWith("video/") !== (doc.kind === "video")) throw new AppError("Le fichier ne correspond pas à la fiche", "invalid");
      await tx.update(documents).set({
        storageKey: key,
        previewKey: doc.storageKey, // la version légère reçue en premier
        mimeType: type.mime,
        sizeBytes: size,
        name: `${doc.name.replace(/\.[^.]+$/, "")}.${EXT[type.mime]}`,
        takenAt: (type.mime === "image/jpeg" ? takenDate(head) : null) ?? doc.takenAt,
        originalPending: false,
      }).where(eq(documents.id, doc.id));
      await record(tx, ctx, { type: "document.original_received", entityType: "document", entityId: doc.id, payload: { siteId: doc.siteId, name: doc.name, sizeBytes: size } });
    });
  } catch (e) {
    if (!(e instanceof AppError)) throw e;
    if (mine) await st.remove(key).catch(() => undefined);
    if (e.code !== "conflict") throw e;
  }
}

/** Photos et vidéos d'un chantier, de la plus récente à la plus ancienne, pour la page Photos et l'appareil photo. */
export async function siteMedia(ctx: Ctx, siteId: string, limit = 600) {
  requirePerm(ctx, "documents.read");
  const id = parse(zId, siteId);
  // Les images tirées d'un film pour l'IA ne sont pas montrées : le film entier l'est.
  return read(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "documents.read", id);
    const at = sql<Date>`coalesce(${documents.takenAt}, ${documents.createdAt})`.mapWith(documents.createdAt);
    const [items, zones] = await Promise.all([
      tx.select({
        id: documents.id, kind: documents.kind, name: documents.name, description: documents.description, at, takenAt: documents.takenAt, zoneId: documents.zoneId,
        width: documents.width, height: documents.height, durationS: documents.durationS, sizeBytes: documents.sizeBytes, mimeType: documents.mimeType, pending: documents.originalPending,
        visibility: documents.visibility, author: users.name,
        defect: sql<boolean>`exists (select 1 from ${siteDefects} where ${siteDefects.documentId} = ${documents.id} and ${siteDefects.status} in ('open', 'fixed'))`,
      }).from(documents).leftJoin(users, eq(users.id, documents.uploadedBy))
        .where(and(eq(documents.siteId, id), inArray(documents.kind, ["photo", "video"]), notLike(documents.name, "extrait-video-%"), isNull(documents.replacedAt), await visibleDocumentScope(tx, ctx)))
        .orderBy(desc(at)).limit(limit),
      tx.select({ id: siteZones.id, name: siteZones.name }).from(siteZones).where(and(eq(siteZones.siteId, id), isNull(siteZones.deletedAt))).orderBy(asc(siteZones.name)),
    ]);
    return { items: items.map((i) => ({ ...i, at: i.at.toISOString(), takenAt: i.takenAt?.toISOString() ?? null })), zones };
  });
}
export type SiteMedia = Awaited<ReturnType<typeof siteMedia>>;
export type MediaItem = SiteMedia["items"][number];
