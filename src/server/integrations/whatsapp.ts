import "server-only";
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { AppError } from "../lib/errors";
import { httpJson, readSecrets, type Connection } from "./connections";
import { redirectUri } from "./mail";

/**
 * WhatsApp Business Platform (API Cloud de Meta), modèle « Tech Provider » :
 * chaque entreprise relie SON numéro WhatsApp Business via l'inscription intégrée (Embedded Signup),
 * BTP Pro reçoit un jeton propre à cette entreprise, s'abonne à ses messages et répond en son nom.
 * Aucune session de navigateur ni WhatsApp Web : uniquement l'API officielle.
 */

const V = () => process.env.META_GRAPH_VERSION || "v26.0";
const G = (path: string) => `https://graph.facebook.com/${V()}/${path}`;

/** Adresse de la fenêtre d'inscription intégrée (flux par redirection, sans SDK JavaScript tiers). */
export function whatsappAuthorizeUrl(state: string) {
  const extras: Record<string, unknown> = { setup: {}, sessionInfoVersion: "3" };
  // Coexistence : l'entreprise garde l'application WhatsApp Business sur son téléphone.
  if (process.env.META_WA_COEXISTENCE === "1") extras.featureType = "whatsapp_business_app_onboarding";
  const q = new URLSearchParams({
    client_id: process.env.META_APP_ID ?? "",
    config_id: process.env.META_WA_CONFIG_ID ?? "",
    redirect_uri: redirectUri("whatsapp"),
    response_type: "code",
    override_default_response_type: "true",
    state,
    extras: JSON.stringify(extras),
  });
  return `https://www.facebook.com/${V()}/dialog/oauth?${q}`;
}

export interface WaSecrets { token: string; pin?: string }

/** Échange du code, découverte du compte WhatsApp Business partagé et du numéro, abonnement aux webhooks. */
export async function whatsappOnboard(code: string) {
  const appId = process.env.META_APP_ID ?? "";
  const appSecret = process.env.META_APP_SECRET ?? "";
  const t = await httpJson<{ access_token: string }>(G(`oauth/access_token?${new URLSearchParams({ client_id: appId, client_secret: appSecret, code, redirect_uri: redirectUri("whatsapp") })}`));
  const token = t.access_token;
  const dbg = await httpJson<{ data: { granular_scopes?: { scope: string; target_ids?: string[] }[] } }>(G(`debug_token?${new URLSearchParams({ input_token: token, access_token: `${appId}|${appSecret}` })}`));
  const wabaId = dbg.data.granular_scopes?.find((s) => s.scope === "whatsapp_business_management")?.target_ids?.[0];
  if (!wabaId) throw new AppError("Aucun compte WhatsApp Business partagé : recommencez l'inscription jusqu'au bout", "invalid");
  const auth = { Authorization: `Bearer ${token}` };
  const phones = await httpJson<{ data: { id: string; display_phone_number: string; verified_name?: string }[] }>(G(`${wabaId}/phone_numbers?fields=id,display_phone_number,verified_name`), { headers: auth });
  const phone = phones.data[0];
  if (!phone) throw new AppError("Aucun numéro dans le compte WhatsApp Business", "invalid");
  await httpJson(G(`${wabaId}/subscribed_apps`), { method: "POST", headers: auth });
  let pin: string | undefined;
  if (process.env.META_WA_COEXISTENCE !== "1") {
    pin = String(randomInt(0, 1_000_000)).padStart(6, "0");
    // Un numéro déjà enregistré renvoie une erreur sans gravité : on continue.
    await httpJson(G(`${phone.id}/register`), { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ messaging_product: "whatsapp", pin }) }).catch((e) => console.warn("[whatsapp] register", (e as Error).message));
  }
  return { wabaId, phoneNumberId: phone.id, display: phone.display_phone_number, name: phone.verified_name ?? null, secrets: { token, pin } as WaSecrets };
}

/**
 * Envoi d'un message texte. Rappel des règles WhatsApp : un message libre n'est possible que dans les 24 h
 * qui suivent le dernier message du client ; au-delà, il faut un modèle validé par Meta.
 */
export async function whatsappSend(c: Connection, to: string, text: string) {
  const { token } = readSecrets<WaSecrets>(c);
  const r = await httpJson<{ messages?: { id: string }[] }>(G(`${c.externalId}/messages`), {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to: to.replace(/[^\d]/g, ""), type: "text", text: { body: text.slice(0, 4096), preview_url: false } }),
  });
  return { id: r.messages?.[0]?.id };
}

/** Signature X-Hub-Signature-256 calculée avec le secret de l'application Meta sur le corps brut. */
export function verifyMetaSignature(raw: string, header: string | null) {
  const secret = process.env.META_APP_SECRET;
  if (!secret || !header?.startsWith("sha256=")) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(raw).digest("hex"));
  const got = Buffer.from(header.slice(7));
  return expected.length === got.length && timingSafeEqual(expected, got);
}

export interface WaInbound { phoneNumberId: string; id: string; from: string; name: string | null; text: string; at: Date; type: string }

const LABELS: Record<string, string> = { image: "[Photo]", audio: "[Message vocal]", video: "[Vidéo]", document: "[Document]", location: "[Position]", sticker: "[Autocollant]", contacts: "[Contact]" };

/** Extrait les messages reçus d'une notification webhook (les accusés de lecture sont ignorés). */
export function parseWhatsappWebhook(payload: unknown): WaInbound[] {
  type Change = { value?: { metadata?: { phone_number_id?: string }; contacts?: { wa_id: string; profile?: { name?: string } }[]; messages?: { id: string; from: string; timestamp: string; type: string; text?: { body?: string }; button?: { text?: string }; interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } }; image?: { caption?: string }; document?: { caption?: string; filename?: string }; location?: { latitude: number; longitude: number; name?: string; address?: string } }[] } };
  const out: WaInbound[] = [];
  const entries = (payload as { entry?: { changes?: Change[] }[] })?.entry ?? [];
  for (const e of entries)
    for (const ch of e.changes ?? []) {
      const v = ch.value;
      const pid = v?.metadata?.phone_number_id;
      if (!pid) continue;
      for (const m of v?.messages ?? []) {
        const contact = v?.contacts?.find((c) => c.wa_id === m.from);
        let text = m.text?.body ?? m.button?.text ?? m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? "";
        if (!text) text = [LABELS[m.type] ?? `[${m.type}]`, m.image?.caption ?? m.document?.caption ?? m.document?.filename ?? (m.location ? `${m.location.name ?? ""} ${m.location.address ?? ""} (${m.location.latitude}, ${m.location.longitude})`.trim() : "")].filter(Boolean).join(" ");
        out.push({ phoneNumberId: pid, id: m.id, from: m.from, name: contact?.profile?.name ?? null, text: text.slice(0, 20_000), at: new Date(Number(m.timestamp) * 1000), type: m.type });
      }
    }
  return out;
}
