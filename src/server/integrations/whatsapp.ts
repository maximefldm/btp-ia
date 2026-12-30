import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { AppError } from "../lib/errors";
import { messagingProfileId, telnyx } from "./telnyx";

/**
 * WhatsApp Business par Telnyx (compte de l'éditeur, une seule facture : Telnyx paie Meta et nous facture).
 * Chaque entreprise relie SON numéro sur la page d'inscription hébergée par Telnyx, en mode « coexistence » :
 * elle garde l'application WhatsApp Business sur son téléphone, avec le même numéro.
 * Uniquement l'API officielle, aucune session WhatsApp Web.
 */

/** Page d'inscription à ouvrir par le patron, valable 24 h. */
export async function createSignup() {
  const s = await telnyx<{ id: string; url: string }>("/whatsapp/hosted_signups", { body: { app_id: process.env.META_APP_ID, signup_type: "coexistence" } });
  if (!s?.id || !s.url?.startsWith("https://")) throw new AppError("WhatsApp n'a pas ouvert la page d'inscription, réessayez", "invalid");
  return { id: s.id, url: s.url };
}

/** Résultat de l'inscription : null tant que le patron n'a pas terminé. */
export async function signupResult(signupId: string) {
  const [s] = (await telnyx<{ status?: string; waba_id?: string }[]>(`/whatsapp/signup?${new URLSearchParams({ "filter[hosted_signup_id]": signupId })}`)) ?? [];
  if (s?.status === "FAILURE") return { failed: true as const };
  return s?.status === "SUCCESS" && s.waba_id ? { failed: false as const, wabaId: s.waba_id } : null;
}

export interface WaNumber { phone_number?: string; verified_name?: string; display_name?: string; is_on_biz_app?: boolean; coexistence_state?: string | null }

export async function wabaNumber(wabaId: string) {
  const list = (await telnyx<WaNumber[]>(`/whatsapp/business_accounts/${encodeURIComponent(wabaId)}/phone_numbers`)) ?? [];
  return list.find((n) => n.is_on_biz_app) ?? list[0] ?? null;
}

export const waNumber = (e164: string) => telnyx<WaNumber>(`/whatsapp/phone_numbers/${encodeURIComponent(e164)}`);

/** Dirige les messages du numéro vers notre profil de messagerie, donc vers /api/webhooks/telnyx. */
export async function routeNumber(e164: string, wabaId: string, webhookUrl: string) {
  await telnyx(`/whatsapp/phone_numbers/${encodeURIComponent(e164)}/profile`, { method: "PATCH", body: { profile_id: await messagingProfileId() } });
  // Prévient quand le patron débranche son numéro depuis son téléphone. Sans « messages » : ils arrivent déjà par le profil.
  await telnyx(`/whatsapp/business_accounts/${encodeURIComponent(wabaId)}/settings`, { method: "PATCH", body: { webhook_enabled: true, webhook_url: webhookUrl, webhook_events: ["account_update"] } }).catch((e) => console.warn("[whatsapp] réglages du compte", (e as Error).message));
}

/**
 * Envoi d'un message texte. Rappel des règles WhatsApp : un message libre n'est possible que dans les 24 h
 * qui suivent le dernier message du client ; au-delà, il faut un modèle validé par Meta.
 */
export async function whatsappSend(from: string, to: string, text: string) {
  const r = await telnyx<{ id?: string }>("/messages/whatsapp", { body: { from, to, type: "WHATSAPP", messaging_profile_id: await messagingProfileId(), whatsapp_message: { type: "text", text: { body: text.slice(0, 4096), preview_url: false } } } });
  return { id: r?.id };
}

/**
 * Envoi d'un son que WhatsApp vient chercher à l'adresse donnée. `voice` : vrai message vocal (Opus, mono, fichier Ogg) ;
 * sinon il arrive comme un fichier audio, à écouter aussi.
 */
export async function whatsappSendAudio(from: string, to: string, link: string, voice: boolean) {
  const r = await telnyx<{ id?: string }>("/messages/whatsapp", { body: { from, to, type: "WHATSAPP", messaging_profile_id: await messagingProfileId(), whatsapp_message: { type: "audio", audio: { link, ...(voice ? { voice: true } : {}) } } } });
  return { id: r?.id };
}

/** Où prendre le son d'un message reçu : adresse chez Telnyx, sinon identifiant du fichier chez Meta. */
export interface WaVoice { url?: string; id?: string; mime?: string; number: string }

export async function whatsappMedia(m: WaVoice, max: number): Promise<Uint8Array> {
  const get = (url: string, headers?: HeadersInit) => fetch(url, { headers, signal: AbortSignal.timeout(20_000) }).catch(() => null);
  let res = m.url?.startsWith("https://") ? await get(m.url) : null;
  // L'adresse expire, parfois avec une page d'erreur à la place du son : l'identifiant reste valable plus longtemps.
  if ((!res?.ok || /json|html|xml/.test(res.headers.get("content-type") ?? "")) && m.id) res = await get(`https://api.telnyx.com/v2/whatsapp/media/${encodeURIComponent(m.number)}/${encodeURIComponent(m.id)}`, { Authorization: `Bearer ${process.env.TELNYX_API_KEY ?? ""}` });
  if (!res?.ok) throw new AppError("Ce message vocal n'est plus disponible chez WhatsApp. Écoutez-le sur votre téléphone.", "not_found");
  if (Number(res.headers.get("content-length")) > max) throw new AppError("Message vocal trop long", "limit");
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > max) throw new AppError("Message vocal trop long", "limit");
  return bytes;
}

/** Signature X-Hub-Signature-256 calculée avec le secret de l'application Meta sur le corps brut (demandes des publicités). */
export function verifyMetaSignature(raw: string, header: string | null) {
  const secret = process.env.META_APP_SECRET;
  if (!secret || !header?.startsWith("sha256=")) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(raw).digest("hex"));
  const got = Buffer.from(header.slice(7));
  return expected.length === got.length && timingSafeEqual(expected, got);
}

const LABELS: Record<string, string> = { image: "[Photo]", audio: "[Message vocal]", video: "[Vidéo]", document: "[Document]", location: "[Position]", sticker: "[Autocollant]", contacts: "[Contact]", reaction: "[Réaction]" };

interface WaBody {
  id?: string; foreign_id?: string; from?: string; from_user_id?: string; timestamp?: string; type?: string;
  text?: { body?: string }; button?: { text?: string };
  interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } };
  image?: { caption?: string }; video?: { caption?: string }; document?: { caption?: string; filename?: string };
  location?: { latitude: number; longitude: number; name?: string; address?: string };
  reaction?: { emoji?: string };
  audio?: { url?: string; link?: string; id?: string; mime_type?: string };
  edit?: { message?: WaBody };
}
interface Payload { id?: string; type?: string; direction?: string; from?: { phone_number?: string }; to?: string | { phone_number?: string; status?: string }[]; body?: WaBody; waba_id?: string; event?: string }

function waText(m: WaBody): string {
  if (m.edit) return `[Message modifié] ${waText(m.edit.message ?? {})}`.trim();
  const text = m.text?.body ?? m.button?.text ?? m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? "";
  if (text) return text.slice(0, 20_000);
  const more = m.image?.caption ?? m.video?.caption ?? m.document?.caption ?? m.document?.filename ?? m.reaction?.emoji ?? (m.location ? `${m.location.name ?? ""} ${m.location.address ?? ""} (${m.location.latitude}, ${m.location.longitude})`.trim() : "");
  return [LABELS[m.type ?? ""] ?? `[${m.type ?? "message"}]`, more].filter(Boolean).join(" ").slice(0, 20_000);
}

export type WaEvent =
  | { kind: "in" | "echo"; number: string; contact: string; id: string; text: string; at: Date; type: string; voice?: WaVoice }
  | { kind: "failed"; id: string }
  | { kind: "account"; wabaId: string; event: string };

/** Traduit une notification Telnyx. null : rien à faire (accusé d'envoi, message supprimé, SMS…). */
export function parseTelnyxEvent(json: unknown): WaEvent | null {
  const d = (json as { data?: { event_type?: string; payload?: Payload } } | null)?.data;
  const p = d?.payload;
  if (!p) return null;
  if (d.event_type === "whatsapp.account.update") return p.waba_id && p.event ? { kind: "account", wabaId: p.waba_id, event: p.event } : null;
  // Un SMS non remis se signale comme un WhatsApp non remis.
  if (p.type !== "WHATSAPP" && d.event_type !== "message.finalized") return null;
  const to = typeof p.to === "string" ? p.to : p.to?.[0]?.phone_number;
  if (d.event_type === "message.finalized") {
    const status = Array.isArray(p.to) ? p.to[0]?.status : undefined;
    return p.id && (status === "sending_failed" || status === "delivery_failed") ? { kind: "failed", id: p.id } : null;
  }
  const echo = d.event_type === "message.echo";
  if (!p.body || (!echo && d.event_type !== "message.received") || p.body.type === "revoke") return null;
  // Client qui cache son numéro : Meta donne un identifiant, utilisable pour répondre.
  const other = echo ? to || p.body.from_user_id : p.from?.phone_number || p.body.from || p.body.from_user_id;
  const number = echo ? p.from?.phone_number : to;
  const id = p.body.foreign_id ?? p.id;
  if (!other || !number || !id) return null;
  const seconds = Number(p.body.timestamp);
  return { kind: echo ? "echo" : "in", number, contact: /^\d+$/.test(other) ? `+${other}` : other, id, text: waText(p.body), at: seconds > 0 ? new Date(seconds * 1000) : new Date(), type: p.body.type ?? "text", ...(p.body.type === "audio" && p.body.audio ? { voice: { url: p.body.audio.url ?? p.body.audio.link, id: p.body.audio.id, mime: p.body.audio.mime_type, number } } : {}) };
}
