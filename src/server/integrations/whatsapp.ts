import "server-only";
import { createHmac, createPublicKey, timingSafeEqual, verify } from "node:crypto";
import { AppError } from "../lib/errors";

/**
 * WhatsApp Business par Telnyx (compte de l'éditeur, une seule facture : Telnyx paie Meta et nous facture).
 * Chaque entreprise relie SON numéro sur la page d'inscription hébergée par Telnyx, en mode « coexistence » :
 * elle garde l'application WhatsApp Business sur son téléphone, avec le même numéro.
 * Uniquement l'API officielle, aucune session WhatsApp Web.
 */

const API = "https://api.telnyx.com/v2";

async function telnyx<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method: init.method ?? (init.body ? "POST" : "GET"),
    headers: { Authorization: `Bearer ${process.env.TELNYX_API_KEY ?? ""}`, ...(init.body ? { "Content-Type": "application/json" } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => null)) as { data?: T; errors?: { title?: string; detail?: string }[] } | null;
  if (!res.ok) throw new AppError(`WhatsApp a refusé la demande : ${String(json?.errors?.[0]?.detail ?? json?.errors?.[0]?.title ?? `HTTP ${res.status}`).slice(0, 300)}`, "invalid");
  return json?.data as T;
}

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
  await telnyx(`/whatsapp/phone_numbers/${encodeURIComponent(e164)}/profile`, { method: "PATCH", body: { profile_id: process.env.TELNYX_MESSAGING_PROFILE_ID } });
  // Prévient quand le patron débranche son numéro depuis son téléphone. Sans « messages » : ils arrivent déjà par le profil.
  await telnyx(`/whatsapp/business_accounts/${encodeURIComponent(wabaId)}/settings`, { method: "PATCH", body: { webhook_enabled: true, webhook_url: webhookUrl, webhook_events: ["account_update"] } }).catch((e) => console.warn("[whatsapp] réglages du compte", (e as Error).message));
}

/**
 * Envoi d'un message texte. Rappel des règles WhatsApp : un message libre n'est possible que dans les 24 h
 * qui suivent le dernier message du client ; au-delà, il faut un modèle validé par Meta.
 */
export async function whatsappSend(from: string, to: string, text: string) {
  const r = await telnyx<{ id?: string }>("/messages/whatsapp", { body: { from, to, type: "WHATSAPP", messaging_profile_id: process.env.TELNYX_MESSAGING_PROFILE_ID, whatsapp_message: { type: "text", text: { body: text.slice(0, 4096), preview_url: false } } } });
  return { id: r?.id };
}

/** Signature Telnyx : Ed25519 sur « horodatage|corps brut », refusée au-delà de 5 minutes. */
export function verifyTelnyxSignature(raw: string, signature: string | null, timestamp: string | null) {
  const key = Buffer.from(process.env.TELNYX_PUBLIC_KEY ?? "", "base64");
  if (key.length !== 32 || !signature || !timestamp || !/^\d{1,12}$/.test(timestamp)) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const sig = Buffer.from(signature, "base64");
  if (sig.length !== 64) return false;
  // Clé brute de 32 octets précédée de l'en-tête DER d'une clé publique Ed25519.
  const pub = createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), key]), format: "der", type: "spki" });
  return verify(null, Buffer.from(`${timestamp}|${raw}`), pub, sig);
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
  | { kind: "in" | "echo"; number: string; contact: string; id: string; text: string; at: Date; type: string }
  | { kind: "failed"; id: string }
  | { kind: "account"; wabaId: string; event: string };

/** Traduit une notification Telnyx. null : rien à faire (accusé d'envoi, message supprimé, SMS…). */
export function parseTelnyxEvent(json: unknown): WaEvent | null {
  const d = (json as { data?: { event_type?: string; payload?: Payload } } | null)?.data;
  const p = d?.payload;
  if (!p) return null;
  if (d.event_type === "whatsapp.account.update") return p.waba_id && p.event ? { kind: "account", wabaId: p.waba_id, event: p.event } : null;
  if (p.type !== "WHATSAPP") return null;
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
  return { kind: echo ? "echo" : "in", number, contact: /^\d+$/.test(other) ? `+${other}` : other, id, text: waText(p.body), at: seconds > 0 ? new Date(seconds * 1000) : new Date(), type: p.body.type ?? "text" };
}
