import "server-only";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { withSystem } from "../db";
import { companies, inboxMessages } from "../db/schema";
import { transcribeFor, speechConfigured } from "../ai/speech";
import { appUrl } from "../integrations/connections";
import { whatsappMedia, type WaVoice } from "../integrations/whatsapp";
import { scanBytes } from "../lib/antivirus";
import { sign, verifySignature } from "../lib/crypto";
import { AppError, notFound } from "../lib/errors";
import { oggChannels, webmToOgg } from "../lib/ogg-opus";
import { storage } from "../lib/storage";
import { requirePerm, type Ctx } from "../permissions";
import { read } from "./_base";
import { sniff } from "./documents";
import { assertQuota } from "./support";

/** Messages vocaux de la boîte de réception (WhatsApp). Le son est gardé avec le message et suit sa durée de conservation. */

/** Rangé dans inbox_messages.meta.voice. Sans `key` : pas encore téléchargé, `media` dit où le prendre. */
export interface InboxVoice { key?: string; mime?: string; seconds?: number; peaks?: number[]; media?: WaVoice }
export const voiceOf = (meta: Record<string, unknown>) => meta.voice as InboxVoice | undefined;

const MAX_BYTES = 16 * 1024 * 1024; // limite de WhatsApp
const LABEL = "[Message vocal]";

async function save(companyId: string, bytes: Uint8Array, mime: string) {
  await assertQuota(companyId, "storage", bytes.length);
  if ((await scanBytes(bytes)).status === "infected") throw new AppError("Fichier refusé : menace détectée", "invalid");
  const key = `${companyId}/${randomUUID()}`;
  await storage().put(key, bytes, mime);
  return key;
}

const patch = (id: string, voice: InboxVoice) => withSystem((tx) => tx.update(inboxMessages).set({ meta: sql`${inboxMessages.meta} || ${JSON.stringify({ voice })}::jsonb` }).where(eq(inboxMessages.id, id)));

/** Le texte du vocal remplace l'étiquette : lisible d'un coup d'œil, et compris par l'assistant. */
export async function transcribeVoice(id: string) {
  if (!speechConfigured()) return;
  const [m] = await withSystem((tx) => tx.select().from(inboxMessages).where(eq(inboxMessages.id, id)));
  const v = m && voiceOf(m.meta);
  if (!v?.key || m.body !== LABEL) return;
  const [c] = await withSystem((tx) => tx.select({ settings: companies.settings }).from(companies).where(eq(companies.id, m.companyId)));
  if (c?.settings.disabledModules?.includes("ai")) return;
  const bytes = await storage().get(v.key);
  const text = await transcribeFor(m.companyId, null, new File([new Uint8Array(bytes)], v.mime === "audio/mp4" ? "vocal.m4a" : "vocal.ogg", { type: v.mime }), [], v.seconds);
  await withSystem((tx) => tx.update(inboxMessages).set({ body: `${LABEL} ${text}` }).where(eq(inboxMessages.id, id)));
}

/** Télécharge le vocal d'un client. Un échec se rattrape à la première écoute. */
export async function fetchVoice(id: string): Promise<InboxVoice | null> {
  const [m] = await withSystem((tx) => tx.select().from(inboxMessages).where(eq(inboxMessages.id, id)));
  const v = m && voiceOf(m.meta);
  if (!v) return null;
  if (v.key) return v;
  if (!v.media) return null;
  const bytes = await whatsappMedia(v.media, MAX_BYTES);
  const type = sniff(bytes);
  const mime = type?.mime === "video/mp4" ? "audio/mp4" : type?.mime === "video/webm" ? "audio/webm" : type?.mime === "audio/ogg" ? type.mime : /^audio\/(mpeg|aac|amr)/.exec(v.media.mime ?? "")?.[0];
  if (!mime) throw new AppError("Ce message vocal n'est pas lisible", "invalid");
  const { media: _done, ...rest } = v;
  const out: InboxVoice = { ...rest, key: await save(m.companyId, bytes, mime), mime };
  await patch(id, out);
  return out;
}

/** Vocal reçu : son puis texte. Ne fait jamais échouer la réception du message. */
export async function receiveVoice(id: string) {
  try {
    await fetchVoice(id);
    await transcribeVoice(id);
  } catch (e) {
    console.error("[inbox] vocal", id, (e as Error).message);
  }
}

/** Écoute depuis l'application. */
export async function openInboxVoice(ctx: Ctx, id: string) {
  requirePerm(ctx, "inbox.read");
  const [m] = await read(ctx, (tx) => tx.select({ id: inboxMessages.id }).from(inboxMessages).where(eq(inboxMessages.id, id)));
  const v = m && (await fetchVoice(m.id));
  if (!v?.key) throw notFound("Message vocal");
  return { bytes: await storage().get(v.key), mime: v.mime! };
}

export const voiceInput = z.object({ seconds: z.coerce.number().min(0).max(600), peaks: z.array(z.number().min(0).max(100)).max(60) });

/** Prépare un vocal enregistré ici : un vrai message vocal WhatsApp si possible, sinon un fichier audio à écouter. */
export async function prepareVoice(ctx: Ctx, bytes: Uint8Array, info: { seconds: number; peaks: number[] }) {
  if (!bytes.length) throw new AppError("Enregistrement vide", "invalid");
  if (bytes.length > 4_000_000) throw new AppError("Message vocal trop long", "limit");
  const type = sniff(bytes)?.mime;
  const ogg = type === "video/webm" ? webmToOgg(bytes) : type === "audio/ogg" ? bytes : null;
  if (!ogg && type !== "video/mp4") throw new AppError("Enregistrement illisible : réessayez", "invalid");
  const out = ogg ?? bytes, mime = ogg ? "audio/ogg" : "audio/mp4";
  const voice: InboxVoice = { key: await save(ctx.companyId, out, mime), mime, seconds: info.seconds, peaks: info.peaks };
  return { voice, native: !!ogg && oggChannels(ogg) === 1, url: voiceUrl(voice.key!, mime) };
}

// ---------- Adresse signée : WhatsApp vient chercher le son lui-même, sans compte ----------

const ticket = z.object({ k: z.string(), m: z.enum(["audio/ogg", "audio/mp4"]), e: z.number() });
function voiceUrl(key: string, mime: string) {
  const body = Buffer.from(JSON.stringify({ k: key, m: mime, e: Date.now() + 2 * 3_600_000 })).toString("base64url");
  return `${appUrl()}/api/inbox/public/${body}.${sign(`inbox-voice:${body}`)}`;
}
export async function openVoiceTicket(token: string) {
  const [body, sig, extra] = token.split(".");
  if (!body || !sig || extra !== undefined || !verifySignature(`inbox-voice:${body}`, sig)) return null;
  const t = ticket.parse(JSON.parse(Buffer.from(body, "base64url").toString("utf8")));
  return t.e < Date.now() ? null : { bytes: await storage().get(t.k), mime: t.m };
}
