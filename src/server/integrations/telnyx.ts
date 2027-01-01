import "server-only";
import { createPublicKey, verify } from "node:crypto";
import { AppError } from "../lib/errors";
import { appUrl } from "./connections";

/** Compte Telnyx de l'éditeur : téléphone, SMS et WhatsApp de toutes les entreprises, sur une seule facture. */

const API = "https://api.telnyx.com/v2";

export async function telnyx<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method: init.method ?? (init.body ? "POST" : "GET"),
    headers: { Authorization: `Bearer ${process.env.TELNYX_API_KEY ?? ""}`, ...(init.body ? { "Content-Type": "application/json" } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const json = (await res.json().catch(() => null)) as { data?: T; errors?: { title?: string; detail?: string }[] } | null;
  if (!res.ok) throw new AppError(`L'opérateur a refusé la demande : ${String(json?.errors?.[0]?.detail ?? json?.errors?.[0]?.title ?? `HTTP ${res.status}`).slice(0, 300)}`, "invalid");
  // Certaines adresses (assistants, dossiers) répondent sans enveloppe « data ».
  return (json && "data" in json ? json.data : json) as T;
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

/** Corps d'une notification si elle vient bien de Telnyx, sinon null. */
export async function readTelnyx(req: Request) {
  const raw = await req.text();
  if (raw.length > 1_000_000) return null;
  return verifyTelnyxSignature(raw, req.headers.get("telnyx-signature-ed25519"), req.headers.get("telnyx-timestamp")) ? raw : null;
}

/** Profil de messagerie commun (SMS et WhatsApp), créé tout seul au premier besoin. SMS vers la France seulement. */
let profile: string | undefined;
export async function messagingProfileId() {
  if (process.env.TELNYX_MESSAGING_PROFILE_ID) return process.env.TELNYX_MESSAGING_PROFILE_ID;
  if (profile) return profile;
  const name = "BTP IA";
  const found = (await telnyx<{ id: string; name?: string }[]>(`/messaging_profiles?${new URLSearchParams({ "filter[name]": name })}`))?.find((p) => p.name === name);
  profile = (found ?? (await telnyx<{ id: string }>("/messaging_profiles", { body: { name, whitelisted_destinations: ["FR"], webhook_url: `${appUrl()}/api/webhooks/telnyx`, webhook_api_version: "2" } }))).id;
  return profile;
}
