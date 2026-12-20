import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { AppError } from "../lib/errors";
import { appUrl } from "./connections";

/**
 * Téléphonie (Twilio, compte de l'éditeur) : BTP Pro attribue un numéro à chaque entreprise.
 * Le patron renvoie son portable vers ce numéro (sur non-réponse ou en permanence) ; l'agent vocal décroche,
 * prend le message et le dépose dans la boîte de réception. Les SMS reçus sur ce numéro y arrivent aussi.
 */

const sid = () => process.env.TWILIO_ACCOUNT_SID ?? "";
const API = () => `https://api.twilio.com/2010-04-01/Accounts/${sid()}`;
const authHeader = () => ({ Authorization: `Basic ${Buffer.from(`${sid()}:${process.env.TWILIO_AUTH_TOKEN ?? ""}`).toString("base64")}` });

async function twilio<T>(path: string, init: { method?: string; form?: Record<string, string> } = {}): Promise<T> {
  const res = await fetch(`${API()}${path}`, {
    method: init.method ?? (init.form ? "POST" : "GET"),
    headers: { ...authHeader(), ...(init.form ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) },
    body: init.form ? new URLSearchParams(init.form) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status === 204) return {} as T;
  const json = (await res.json().catch(() => ({}))) as { message?: string };
  if (!res.ok) throw new AppError(`Twilio a refusé la demande : ${String(json.message ?? res.status).slice(0, 200)}`, "invalid");
  return json as T;
}

const hooks = () => ({
  VoiceUrl: `${appUrl()}/api/telephony/voice`,
  VoiceMethod: "POST",
  SmsUrl: `${appUrl()}/api/telephony/sms`,
  SmsMethod: "POST",
});

export interface TwilioNumber { sid: string; phoneNumber: string; purchased: boolean }

/**
 * Achète un numéro français pour l'entreprise. En France, Twilio exige un dossier réglementaire
 * (adresse + justificatifs) : TWILIO_ADDRESS_SID / TWILIO_BUNDLE_SID si l'éditeur en a un.
 */
export async function buyNumber(friendlyName: string, kind: "Local" | "Mobile" = "Local"): Promise<TwilioNumber> {
  const avail = await twilio<{ available_phone_numbers: { phone_number: string }[] }>(`/AvailablePhoneNumbers/FR/${kind}.json?VoiceEnabled=true&PageSize=5`);
  const pick = avail.available_phone_numbers[0]?.phone_number;
  if (!pick) throw new AppError("Aucun numéro français disponible pour le moment", "invalid");
  const form: Record<string, string> = { PhoneNumber: pick, FriendlyName: friendlyName.slice(0, 64), ...hooks() };
  if (process.env.TWILIO_ADDRESS_SID) form.AddressSid = process.env.TWILIO_ADDRESS_SID;
  if (process.env.TWILIO_BUNDLE_SID) form.BundleSid = process.env.TWILIO_BUNDLE_SID;
  const n = await twilio<{ sid: string; phone_number: string }>("/IncomingPhoneNumbers.json", { form });
  return { sid: n.sid, phoneNumber: n.phone_number, purchased: true };
}

/** Rattache un numéro déjà présent dans le compte Twilio de l'éditeur (et y pointe les webhooks). */
export async function attachNumber(e164: string): Promise<TwilioNumber> {
  const r = await twilio<{ incoming_phone_numbers: { sid: string; phone_number: string }[] }>(`/IncomingPhoneNumbers.json?PhoneNumber=${encodeURIComponent(e164)}`);
  const n = r.incoming_phone_numbers[0];
  if (!n) throw new AppError("Ce numéro n'existe pas dans le compte téléphonique de BTP Pro", "not_found");
  await twilio(`/IncomingPhoneNumbers/${n.sid}.json`, { form: hooks() });
  return { sid: n.sid, phoneNumber: n.phone_number, purchased: false };
}

/** Libère un numéro acheté pour l'entreprise ; un numéro rattaché est seulement détaché. */
export async function releaseNumber(n: TwilioNumber) {
  if (n.purchased) await twilio(`/IncomingPhoneNumbers/${n.sid}.json`, { method: "DELETE" });
  else await twilio(`/IncomingPhoneNumbers/${n.sid}.json`, { form: { VoiceUrl: "", SmsUrl: "" } });
}

export async function sendSms(from: string, to: string, body: string) {
  const r = await twilio<{ sid: string }>("/Messages.json", { form: { From: from, To: to, Body: body.slice(0, 1600) } });
  return { id: r.sid };
}

/** Validation X-Twilio-Signature : HMAC-SHA1(URL complète + paramètres triés), clé = jeton du compte. */
export function verifyTwilioSignature(url: string, params: Record<string, string>, header: string | null) {
  const token = process.env.TWILIO_AUTH_TOKEN;
  if (!token || !header) return false;
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join("");
  const expected = Buffer.from(createHmac("sha1", token).update(data).digest("base64"));
  const got = Buffer.from(header);
  return expected.length === got.length && timingSafeEqual(expected, got);
}

const esc = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]!);

/** Réponse TwiML : phrases dites en français, écoute éventuelle de la réponse de l'appelant. */
export function twiml(o: { say: string[]; gatherAction?: string; hangup?: boolean }) {
  const voice = process.env.TWILIO_VOICE || "Google.fr-FR-Neural2-A";
  const say = (t: string) => `<Say language="fr-FR" voice="${esc(voice)}">${esc(t)}</Say>`;
  let body = "";
  if (o.gatherAction) {
    body += `<Gather input="speech" language="fr-FR" speechTimeout="auto" timeout="6" action="${esc(o.gatherAction)}" method="POST">${o.say.map(say).join("")}</Gather>`;
    body += say("Je n'ai rien entendu. Nous vous rappellerons dès que possible. Au revoir.") + "<Hangup/>";
  } else {
    body += o.say.map(say).join("") + (o.hangup ? "<Hangup/>" : "");
  }
  return `<?xml version="1.0" encoding="UTF-8"?><Response>${body}</Response>`;
}

/** Codes de renvoi d'appel des opérateurs mobiles français (GSM). */
export function forwardingCodes(e164: string) {
  return [
    { label: "Si je ne réponds pas (recommandé)", code: `**61*${e164}#` },
    { label: "Si je suis occupé", code: `**67*${e164}#` },
    { label: "Si mon téléphone est éteint", code: `**62*${e164}#` },
    { label: "Tous les appels", code: `**21*${e164}#` },
    { label: "Annuler tous les renvois", code: "##002#" },
  ];
}
