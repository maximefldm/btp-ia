import "server-only";
import { and, eq } from "drizzle-orm";
import { withSystem, withTenant, type Tx } from "../db";
import { companyConnections } from "../db/schema";
import { decrypt, encrypt, randomToken, sign, verifySignature } from "../lib/crypto";
import { AppError } from "../lib/errors";
import { isTestCompany } from "../lib/testers";

/**
 * Socle des branchements : chaque entreprise connecte SES comptes (boîte mail, WhatsApp, numéro, plateforme e-facture).
 * Une connexion par fournisseur et par entreprise. Les secrets (jetons OAuth, mots de passe d'application, clés API)
 * sont chiffrés au repos et ne sont jamais renvoyés au navigateur.
 */

export const PROVIDERS = ["gmail", "outlook", "imap", "whatsapp", "phone", "einvoice", "meta_ads", "google_ads", "google_business", "meta_social", "linkedin", "leboncoin", "lead_emails"] as const;
export type Provider = (typeof PROVIDERS)[number];
export const EMAIL_PROVIDERS: Provider[] = ["gmail", "outlook", "imap"];
export type Connection = typeof companyConnections.$inferSelect;

export function appUrl() {
  const u = process.env.APP_URL;
  if (!u) throw new AppError("APP_URL non configurée : impossible de construire l'adresse de retour", "invalid");
  return u.replace(/\/$/, "");
}

/** Le fournisseur est-il configuré côté éditeur (identifiants d'application) ? */
export function providerReady(p: Provider): { ok: boolean; missing: string[] } {
  const need: Record<Provider, string[]> = {
    gmail: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"],
    outlook: ["MICROSOFT_CLIENT_ID", "MICROSOFT_CLIENT_SECRET"],
    imap: [],
    whatsapp: ["TELNYX_API_KEY", "TELNYX_PUBLIC_KEY", "META_APP_ID"],
    phone: ["TELNYX_API_KEY", "TELNYX_PUBLIC_KEY"],
    einvoice: [],
    meta_ads: ["META_APP_ID", "META_APP_SECRET", "META_ADS_CONFIG_ID", "META_WEBHOOK_VERIFY_TOKEN"],
    // Projet Google Cloud avec l'API Google Ads activée : même client OAuth que Gmail.
    google_ads: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_ADS_ENABLED"],
    // Même client OAuth. Google n'ouvre l'API des fiches qu'après avoir accepté la demande d'accès du projet.
    google_business: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_BUSINESS_ENABLED"],
    // Publications sur les réseaux : autorisations de Meta séparées de celles des publicités.
    meta_social: ["META_APP_ID", "META_APP_SECRET", "META_SOCIAL_CONFIG_ID"],
    linkedin: ["LINKEDIN_CLIENT_ID", "LINKEDIN_CLIENT_SECRET"],
    leboncoin: [],
    lead_emails: [],
  };
  const missing = need[p].filter((k) => !process.env[k]);
  return { ok: missing.length === 0, missing };
}

export function readSecrets<T = Record<string, string>>(c: Pick<Connection, "secrets">): T {
  if (!c.secrets) return {} as T;
  return JSON.parse(decrypt(c.secrets)) as T;
}
export const sealSecrets = (s: Record<string, unknown>) => encrypt(JSON.stringify(s));

export async function getConnection(companyId: string, provider: Provider, tx?: Tx): Promise<Connection | null> {
  const q = (t: Tx) => t.select().from(companyConnections).where(and(eq(companyConnections.companyId, companyId), eq(companyConnections.provider, provider))).limit(1);
  const [row] = tx ? await q(tx) : await withTenant(companyId, q);
  return row ?? null;
}

/** Première connexion email active de l'entreprise (Gmail, Outlook puis IMAP). */
export async function getEmailConnection(companyId: string): Promise<Connection | null> {
  for (const p of EMAIL_PROVIDERS) {
    const c = await getConnection(companyId, p);
    if (c && c.status === "connected") return c;
  }
  return null;
}

/** Routage d'un webhook entrant vers l'entreprise propriétaire du compte (contexte système, sans session). */
export async function findByExternalId(provider: Provider, externalId: string): Promise<Connection | null> {
  const [row] = await withSystem((tx) =>
    tx.select().from(companyConnections).where(and(eq(companyConnections.provider, provider), eq(companyConnections.externalId, externalId), eq(companyConnections.status, "connected"))).limit(1),
  );
  return row ?? null;
}

export interface SaveConnection {
  companyId: string;
  provider: Provider;
  status?: "connected" | "pending";
  label?: string | null;
  externalId?: string | null;
  config?: Record<string, unknown>;
  secrets?: Record<string, unknown>;
  createdBy?: string | null;
}
/** Un compte de testeur ne relie ni boîte mail, ni numéro, ni publicité : ses données restent fausses et rien ne part. */
export async function refuseTestCompany(companyId: string, tx?: Tx) {
  if (await isTestCompany(companyId, tx)) throw new AppError("Compte de test : les connexions extérieures sont désactivées", "invalid");
}

export async function upsertConnection(tx: Tx, s: SaveConnection) {
  await refuseTestCompany(s.companyId, tx);
  const values = {
    companyId: s.companyId,
    provider: s.provider,
    status: s.status ?? "connected",
    label: s.label ?? null,
    externalId: s.externalId ?? null,
    config: s.config ?? {},
    secrets: s.secrets ? sealSecrets(s.secrets) : null,
    syncCursor: null,
    lastError: null,
    createdBy: s.createdBy ?? null,
  };
  const [row] = await tx
    .insert(companyConnections)
    .values(values)
    .onConflictDoUpdate({ target: [companyConnections.companyId, companyConnections.provider], set: { ...values, lastSyncAt: null } })
    .returning();
  return row;
}

/** Mise à jour technique (jeton rafraîchi, curseur de synchro, erreur) hors session. */
export async function patchConnection(id: string, patch: Partial<Pick<Connection, "status" | "syncCursor" | "lastSyncAt" | "lastError" | "config">> & { secrets?: Record<string, unknown> }) {
  const { secrets, ...rest } = patch;
  await withSystem((tx) => tx.update(companyConnections).set({ ...rest, ...(secrets ? { secrets: sealSecrets(secrets) } : {}) }).where(eq(companyConnections.id, id)));
}

// ---------- État OAuth signé (anti-CSRF) ----------

export interface OAuthState { c: string; u: string; p: Provider; n: string; e: number }
export const OAUTH_COOKIE = "btp_oauth";
/** Conversation avec l'assistant d'où part la connexion : seul un identifiant passe, jamais une adresse. */
export const OAUTH_TALK = "btp_oauth_talk";
export const talkBack = (id: string | null | undefined) => (id && /^[0-9a-f-]{36}$/.test(id) ? id : null);

export function makeOAuthState(companyId: string, userId: string, provider: Provider) {
  const st: OAuthState = { c: companyId, u: userId, p: provider, n: randomToken(16), e: Date.now() + 10 * 60_000 };
  const body = Buffer.from(JSON.stringify(st)).toString("base64url");
  return { state: `${body}.${sign(body)}`, nonce: st.n };
}

/** Vérifie la signature, l'expiration, le fournisseur et le lien avec le navigateur qui a lancé la connexion. */
export function readOAuthState(raw: string | null, provider: Provider, cookieNonce: string | undefined): OAuthState {
  const [body, sig] = (raw ?? "").split(".");
  if (!body || !sig || !verifySignature(body, sig)) throw new AppError("Lien de connexion invalide", "invalid");
  const st = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as OAuthState;
  if (st.p !== provider || st.e < Date.now()) throw new AppError("Lien de connexion expiré, recommencez", "invalid");
  if (!cookieNonce || cookieNonce !== st.n) throw new AppError("Connexion lancée depuis un autre navigateur, recommencez", "invalid");
  return st;
}

/** Appel HTTP JSON vers un fournisseur, avec délai et message d'erreur lisible (sans divulguer les jetons). */
export async function httpJson<T>(url: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<T> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(init.timeoutMs ?? 15_000) });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    const e = json as { error?: { message?: string; error_user_msg?: string; details?: { errors?: { message?: string }[] }[] } | string; error_description?: string; message?: string } | null;
    const o = typeof e?.error === "object" ? e.error : undefined;
    // Meta met l'explication lisible dans error_user_msg, Google Ads dans details[].errors[].
    const detail = o?.error_user_msg ?? o?.details?.flatMap((d) => d.errors ?? []).map((x) => x.message).filter(Boolean).slice(0, 3).join(" ; ");
    const msg = (detail || o?.message) ?? e?.error_description ?? e?.message ?? (typeof e?.error === "string" ? e.error : undefined) ?? `HTTP ${res.status}`;
    throw new AppError(`Le fournisseur a refusé la demande : ${String(msg).slice(0, 300)}`, "invalid");
  }
  return json as T;
}
