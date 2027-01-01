import "server-only";
import { createSign, sign } from "node:crypto";
import { connect } from "node:http2";

/**
 * Notifications vers l'application installée depuis un magasin.
 * iPhone : service d'Apple (APNS_KEY = contenu du fichier .p8, APNS_KEY_ID, APNS_TEAM_ID).
 * Android : service de Google (FCM_SERVICE_ACCOUNT = contenu JSON du compte de service Firebase).
 */
export const APP_ID = "fr.btpia.app";
const e = process.env;
export const apnsConfigured = () => !!(e.APNS_KEY && e.APNS_KEY_ID && e.APNS_TEAM_ID);
export const fcmConfigured = () => !!e.FCM_SERVICE_ACCOUNT;

export interface PushNote { title: string; body: string; link: string; tag: string; urgent: boolean;
  /** Appel : la notification ne vaut que le temps de la sonnerie. */
  ringSeconds?: number;
  /** Appel qui fait sonner l'application comme un téléphone, même fermée. `key` ne sert qu'à cet appel (lib/call-key.ts). */
  call?: { id: string; name: string; video: boolean; key: string };
  /** Appel qui ne sonne plus : à retirer de l'écran. */
  callEnd?: string }
/** `gone` : l'application a été retirée du téléphone, l'abonnement est à effacer. */
export type PushResult = "sent" | "gone" | "failed";

const b64 = (v: object) => Buffer.from(JSON.stringify(v)).toString("base64url");
const pem = (k: string) => k.replace(/\\n/g, "\n");
let apple: { jwt: string; at: number } | null = null;
let google: { token: string; until: number } | null = null;

function appleJwt() {
  // Apple refuse un jeton de plus d'une heure, et un renouvellement plus fréquent que toutes les 20 minutes.
  if (apple && Date.now() - apple.at < 40 * 60_000) return apple.jwt;
  const body = `${b64({ alg: "ES256", kid: e.APNS_KEY_ID })}.${b64({ iss: e.APNS_TEAM_ID, iat: Math.floor(Date.now() / 1000) })}`;
  apple = { jwt: `${body}.${sign("sha256", Buffer.from(body), { key: pem(e.APNS_KEY!), dsaEncoding: "ieee-p1363" }).toString("base64url")}`, at: Date.now() };
  return apple.jwt;
}

/** `voip` : canal d'Apple réservé aux appels. L'application se réveille et affiche l'écran d'appel de l'iPhone. */
export async function sendApns(token: string, n: PushNote, voip = false): Promise<PushResult> {
  const host = e.APNS_HOST || "https://api.push.apple.com";
  return new Promise((done) => {
    const client = connect(host);
    const end = (r: PushResult) => {
      client.close();
      done(r);
    };
    client.on("error", (err) => (console.error("[apns]", err.message), done("failed")));
    const req = client.request({
      ":method": "POST", ":path": `/3/device/${token}`, authorization: `bearer ${appleJwt()}`,
      "apns-topic": voip ? `${APP_ID}.voip` : APP_ID, "apns-push-type": voip ? "voip" : "alert", "apns-priority": n.urgent ? "10" : "5",
      "apns-expiration": String(Math.floor(Date.now() / 1000) + (n.ringSeconds ?? 86_400)), "apns-collapse-id": n.tag.slice(0, 64),
    });
    let status = 0, text = "";
    req.setEncoding("utf8");
    req.setTimeout(10_000, () => (req.close(), end("failed")));
    req.on("response", (h) => (status = Number(h[":status"])));
    req.on("data", (d) => (text += d));
    req.on("error", () => end("failed"));
    req.on("end", () => {
      if (status === 200) return end("sent");
      if (status === 410 || /BadDeviceToken|DeviceTokenNotForTopic/.test(text)) return end("gone");
      console.error("[apns]", status, text.slice(0, 200));
      end("failed");
    });
    req.end(JSON.stringify(voip ? { aps: {}, ...n.call } : { aps: { alert: { title: n.title, body: n.body }, sound: "default", "thread-id": n.tag }, link: n.link }));
  });
}

async function googleToken(account: { client_email: string; private_key: string }) {
  if (google && google.until > Date.now()) return google.token;
  const now = Math.floor(Date.now() / 1000);
  const url = "https://oauth2.googleapis.com/token";
  const body = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({ iss: account.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging", aud: url, iat: now, exp: now + 3600 })}`;
  const assertion = `${body}.${createSign("RSA-SHA256").update(body).sign(pem(account.private_key), "base64url")}`;
  const res = await fetch(url, { method: "POST", body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }), signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Jeton Google refusé (${res.status})`);
  const t = (await res.json()) as { access_token: string; expires_in: number };
  google = { token: t.access_token, until: Date.now() + (t.expires_in - 120) * 1000 };
  return google.token;
}

const isCall = (n: PushNote) => !!(n.call || n.callEnd);
/** Un appel part sans texte à afficher : c'est l'application qui fait sonner (android CallMessaging). Google n'accepte que du texte. */
function fcmBody(n: PushNote) {
  if (n.call) return { data: { type: "call", id: n.call.id, name: n.call.name, key: n.call.key, video: n.call.video ? "1" : "" } };
  if (n.callEnd) return { data: { type: "call-end", id: n.callEnd } };
  return { notification: { title: n.title, body: n.body }, data: { link: n.link } };
}

export async function sendFcm(token: string, n: PushNote): Promise<PushResult> {
  try {
    const account = JSON.parse(e.FCM_SERVICE_ACCOUNT!) as { project_id: string; client_email: string; private_key: string };
    const res = await fetch(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, {
      method: "POST",
      headers: { authorization: `Bearer ${await googleToken(account)}`, "content-type": "application/json" },
      body: JSON.stringify({ message: { token, ...fcmBody(n), android: { priority: n.urgent ? "HIGH" : "NORMAL", ttl: `${n.ringSeconds ?? 86_400}s`, ...(isCall(n) ? {} : { collapse_key: n.tag, notification: { tag: n.tag } }) } } }),
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) return "sent";
    const text = await res.text();
    if (res.status === 404 || /UNREGISTERED/.test(text)) return "gone";
    console.error("[fcm]", res.status, text.slice(0, 200));
  } catch (err) {
    console.error("[fcm]", (err as Error).message);
  }
  return "failed";
}
