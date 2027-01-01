import "server-only";
import { AppError } from "../lib/errors";
import { appUrl, httpJson, patchConnection, readSecrets, type Connection } from "./connections";

/**
 * Boîtes mail des entreprises clientes, par les API officielles uniquement :
 * Gmail API (OAuth Google), Microsoft Graph (Outlook / Microsoft 365, OAuth Microsoft) et IMAP/SMTP
 * (mot de passe d'application) pour les autres fournisseurs (OVH, Orange, Free, Ionos…).
 * Lecture : messages reçus depuis la dernière synchronisation. Envoi : depuis la propre adresse de l'entreprise.
 */

export interface MailLink { text: string; url: string }
export interface MailItem {
  externalId: string;
  threadKey: string | null;
  fromAddr: string | null;
  fromName: string | null;
  toAddr: string | null;
  subject: string | null;
  body: string;
  receivedAt: Date;
  /** Liens du message avec leur texte (alertes d'annonces). */
  links?: MailLink[];
  meta?: Record<string, unknown>;
}
export interface Attachment {
  filename: string;
  bytes: Uint8Array;
}
/** Pièce jointe PDF uniquement (devis, factures). */
export interface OutgoingMail {
  attachment?: Attachment;
  to: string;
  subject: string;
  text: string;
  /** Message auquel on répond (garde le fil de discussion chez le destinataire). */
  replyTo?: { externalId: string; threadKey: string | null; messageId?: string | null };
}

const MAX_BODY = 20_000;
const FIRST_SYNC_DAYS = 7;

export function htmlToText(html: string) {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
/** Liens d'un email, depuis le HTML ou depuis sa version texte (« Titre <https://…> », « Titre\nhttps://… »). */
export function mailLinks(html: string | null | undefined, text: string): MailLink[] {
  const out = html
    ? [...html.matchAll(/<a\b[^>]*?\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)].map((m) => ({ url: m[1].replace(/&amp;/g, "&").trim(), text: htmlToText(m[2]).replace(/\s+/g, " ").trim() }))
    : [...text.matchAll(/([^\n<>]*)\n?\s*<?(https?:\/\/[^\s<>"]+)>?/g)].map((m) => ({ url: m[2], text: m[1].replace(/\s+/g, " ").trim() }));
  return out.filter((l) => l.text && l.url.startsWith("https://") && l.url.length < 2000).slice(0, 200);
}
const clip = (s: string) => (s.length > MAX_BODY ? s.slice(0, MAX_BODY) + "\n[…]" : s);

/** "Jean Dupont <jean@x.fr>" → { name, addr } */
export function parseAddress(raw: string | null | undefined): { name: string | null; addr: string | null } {
  if (!raw) return { name: null, addr: null };
  const m = raw.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  if (m) return { name: m[1].trim() || null, addr: m[2].trim().toLowerCase() };
  return { name: null, addr: raw.trim().toLowerCase() };
}
const encodeHeader = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s).toString("base64")}?=`);
const safeHeader = (s: string) => s.replace(/[\r\n]+/g, " ").trim();

// ---------- OAuth (Google, Microsoft) ----------

interface TokenSet { access_token: string; refresh_token?: string; expires_in?: number; refresh_token_expires_in?: number }
/** `until` : fin de l'accès, si le fournisseur la fixe d'avance (LinkedIn : un an, puis nouvelle connexion). */
export interface OAuthSecrets { accessToken: string; refreshToken?: string; expiresAt: number; until?: string }

const OAUTH = {
  gmail: {
    authorize: "https://accounts.google.com/o/oauth2/v2/auth",
    token: "https://oauth2.googleapis.com/token",
    scope: "openid email https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send",
    id: () => process.env.GOOGLE_CLIENT_ID ?? "",
    secret: () => process.env.GOOGLE_CLIENT_SECRET ?? "",
    extra: { access_type: "offline", prompt: "consent", include_granted_scopes: "true" } as Record<string, string>,
  },
  google_ads: {
    authorize: "https://accounts.google.com/o/oauth2/v2/auth",
    token: "https://oauth2.googleapis.com/token",
    scope: "openid email https://www.googleapis.com/auth/adwords",
    id: () => process.env.GOOGLE_CLIENT_ID ?? "",
    secret: () => process.env.GOOGLE_CLIENT_SECRET ?? "",
    extra: { access_type: "offline", prompt: "consent" } as Record<string, string>,
  },
  google_business: {
    authorize: "https://accounts.google.com/o/oauth2/v2/auth",
    token: "https://oauth2.googleapis.com/token",
    scope: "openid email https://www.googleapis.com/auth/business.manage",
    id: () => process.env.GOOGLE_CLIENT_ID ?? "",
    secret: () => process.env.GOOGLE_CLIENT_SECRET ?? "",
    extra: { access_type: "offline", prompt: "consent" } as Record<string, string>,
  },
  linkedin: {
    authorize: "https://www.linkedin.com/oauth/v2/authorization",
    token: "https://www.linkedin.com/oauth/v2/accessToken",
    scope: "r_organization_admin w_organization_social",
    id: () => process.env.LINKEDIN_CLIENT_ID ?? "",
    secret: () => process.env.LINKEDIN_CLIENT_SECRET ?? "",
    extra: {} as Record<string, string>,
  },
  outlook: {
    authorize: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
    token: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
    scope: "offline_access openid email User.Read Mail.Read Mail.Send",
    id: () => process.env.MICROSOFT_CLIENT_ID ?? "",
    secret: () => process.env.MICROSOFT_CLIENT_SECRET ?? "",
    extra: { response_mode: "query", prompt: "select_account" } as Record<string, string>,
  },
};
type OAuthAccount = keyof typeof OAUTH;
export type OAuthMailProvider = Exclude<OAuthAccount, "google_ads" | "google_business" | "linkedin">;
export const redirectUri = (p: string) => `${appUrl()}/api/integrations/oauth/${p}/callback`;

export function mailAuthorizeUrl(p: OAuthAccount, state: string) {
  const o = OAUTH[p];
  const q = new URLSearchParams({ client_id: o.id(), redirect_uri: redirectUri(p), response_type: "code", scope: o.scope, state, ...o.extra });
  return `${o.authorize}?${q}`;
}

async function tokenRequest(p: OAuthAccount, params: Record<string, string>) {
  const o = OAUTH[p];
  const body = new URLSearchParams({ client_id: o.id(), client_secret: o.secret(), ...params, ...(p === "outlook" ? { scope: o.scope } : {}) });
  return httpJson<TokenSet>(o.token, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body });
}

/** Échange du code d'autorisation contre un accès durable. */
export async function exchangeCode(p: OAuthAccount, code: string): Promise<OAuthSecrets> {
  const t = await tokenRequest(p, { grant_type: "authorization_code", code, redirect_uri: redirectUri(p) });
  // LinkedIn ne donne de jeton de renouvellement qu'à certaines applications : sans lui, l'accès dure 60 jours.
  if (!t.refresh_token && p !== "linkedin") throw new AppError("Le fournisseur n'a pas accordé d'accès durable : recommencez en acceptant toutes les autorisations", "invalid");
  const life = t.refresh_token_expires_in ?? (t.refresh_token ? undefined : t.expires_in);
  return { accessToken: t.access_token, refreshToken: t.refresh_token, expiresAt: Date.now() + (t.expires_in ?? 3600) * 1000, ...(life ? { until: new Date(Date.now() + life * 1000).toISOString() } : {}) };
}

/** Échange du code, puis lecture de l'adresse du compte connecté. */
export async function mailExchangeCode(p: OAuthMailProvider, code: string) {
  const secrets = await exchangeCode(p, code);
  const auth = { Authorization: `Bearer ${secrets.accessToken}` };
  const email =
    p === "gmail"
      ? (await httpJson<{ emailAddress: string }>("https://gmail.googleapis.com/gmail/v1/users/me/profile", { headers: auth })).emailAddress
      : await httpJson<{ mail?: string; userPrincipalName?: string }>("https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName", { headers: auth }).then((m) => m.mail ?? m.userPrincipalName ?? "");
  return { email: email.toLowerCase(), secrets };
}

/** Jeton d'accès valide (rafraîchi et réenregistré si besoin). Un refus marque la connexion en erreur. */
export async function accessToken(c: Connection): Promise<string> {
  const s = readSecrets<OAuthSecrets>(c);
  if (s.expiresAt - 60_000 > Date.now()) return s.accessToken;
  if (!s.refreshToken) throw new AppError("Connexion expirée : reconnectez le compte", "invalid");
  try {
    const t = await tokenRequest(c.provider as OAuthAccount, { grant_type: "refresh_token", refresh_token: s.refreshToken });
    const next: OAuthSecrets = { ...s, accessToken: t.access_token, refreshToken: t.refresh_token ?? s.refreshToken, expiresAt: Date.now() + (t.expires_in ?? 3600) * 1000 };
    await patchConnection(c.id, { secrets: next as unknown as Record<string, unknown> });
    return next.accessToken;
  } catch (e) {
    await patchConnection(c.id, { status: "error", lastError: "Accès retiré ou expiré : reconnectez le compte" });
    throw e;
  }
}

// ---------- Gmail ----------

type GPart = { mimeType?: string; body?: { data?: string }; parts?: GPart[]; headers?: { name: string; value: string }[] };
function gmailText(p: GPart): { plain?: string; html?: string } {
  const out: { plain?: string; html?: string } = {};
  const walk = (x: GPart) => {
    if (x.body?.data && x.mimeType === "text/plain" && !out.plain) out.plain = Buffer.from(x.body.data, "base64url").toString("utf8");
    if (x.body?.data && x.mimeType === "text/html" && !out.html) out.html = Buffer.from(x.body.data, "base64url").toString("utf8");
    x.parts?.forEach(walk);
  };
  walk(p);
  return out;
}

async function gmailFetch(c: Connection): Promise<{ items: MailItem[]; cursor: string }> {
  const auth = { Authorization: `Bearer ${await accessToken(c)}` };
  const since = c.syncCursor ? Number(c.syncCursor) : Math.floor(Date.now() / 1000) - FIRST_SYNC_DAYS * 86400;
  const cursor = String(Math.floor(Date.now() / 1000));
  const q = new URLSearchParams({ q: `in:inbox after:${since}`, maxResults: "25" });
  const list = await httpJson<{ messages?: { id: string }[] }>(`https://gmail.googleapis.com/gmail/v1/users/me/messages?${q}`, { headers: auth });
  const items: MailItem[] = [];
  for (const { id } of list.messages ?? []) {
    const m = await httpJson<{ id: string; threadId: string; internalDate: string; snippet: string; payload: GPart }>(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=full`, { headers: auth });
    const h = (n: string) => m.payload.headers?.find((x) => x.name.toLowerCase() === n)?.value ?? null;
    const from = parseAddress(h("from"));
    const t = gmailText(m.payload);
    items.push({
      externalId: m.id,
      threadKey: m.threadId,
      fromAddr: from.addr,
      fromName: from.name,
      toAddr: h("to"),
      subject: h("subject"),
      body: clip(t.plain ?? (t.html ? htmlToText(t.html) : m.snippet)),
      receivedAt: new Date(Number(m.internalDate)),
      links: mailLinks(t.html, t.plain ?? ""),
      meta: { messageId: h("message-id") },
    });
  }
  return { items, cursor };
}

function rfc822(m: OutgoingMail) {
  const b64 = (v: string | Uint8Array) => Buffer.from(v as Uint8Array).toString("base64").replace(/.{76}/g, "$&\r\n");
  const textPart = ["Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64"];
  const boundary = `btp_${crypto.randomUUID()}`;
  const lines = [`To: ${safeHeader(m.to)}`, `Subject: ${encodeHeader(safeHeader(m.subject))}`, "MIME-Version: 1.0", ...(m.attachment ? [`Content-Type: multipart/mixed; boundary="${boundary}"`] : textPart)];
  const mid = m.replyTo?.messageId ? safeHeader(m.replyTo.messageId) : null;
  if (mid) lines.push(`In-Reply-To: ${mid}`, `References: ${mid}`);
  if (!m.attachment) return `${lines.join("\r\n")}\r\n\r\n${b64(m.text)}`;
  const file = m.attachment.filename.replace(/[^\w .-]/g, "_");
  return [
    ...lines, "",
    `--${boundary}`, ...textPart, "", b64(m.text),
    `--${boundary}`, "Content-Type: application/pdf", "Content-Transfer-Encoding: base64", `Content-Disposition: attachment; filename="${file}"`, "", b64(m.attachment.bytes),
    `--${boundary}--`, "",
  ].join("\r\n");
}

async function gmailSend(c: Connection, m: OutgoingMail) {
  const auth = { Authorization: `Bearer ${await accessToken(c)}`, "Content-Type": "application/json" };
  const r = await httpJson<{ id: string }>("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: auth,
    body: JSON.stringify({ raw: Buffer.from(rfc822(m)).toString("base64url"), ...(m.replyTo?.threadKey ? { threadId: m.replyTo.threadKey } : {}) }),
  });
  return { id: r.id };
}

// ---------- Microsoft Graph (Outlook / Microsoft 365) ----------

interface GraphMsg { id: string; conversationId?: string; subject?: string; receivedDateTime: string; from?: { emailAddress?: { name?: string; address?: string } }; toRecipients?: { emailAddress?: { address?: string } }[]; body?: { content?: string; contentType?: string }; bodyPreview?: string; internetMessageId?: string }

async function outlookFetch(c: Connection): Promise<{ items: MailItem[]; cursor: string }> {
  const auth = { Authorization: `Bearer ${await accessToken(c)}`, Prefer: 'outlook.body-content-type="text"' };
  const since = c.syncCursor ?? new Date(Date.now() - FIRST_SYNC_DAYS * 86400_000).toISOString();
  const cursor = new Date().toISOString();
  const q = new URLSearchParams({
    $top: "25",
    $orderby: "receivedDateTime desc",
    $filter: `receivedDateTime gt ${since}`,
    $select: "id,conversationId,subject,receivedDateTime,from,toRecipients,body,bodyPreview,internetMessageId",
  });
  const r = await httpJson<{ value: GraphMsg[] }>(`https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages?${q}`, { headers: auth });
  const items = r.value.map<MailItem>((m) => ({
    externalId: m.id,
    threadKey: m.conversationId ?? null,
    fromAddr: m.from?.emailAddress?.address?.toLowerCase() ?? null,
    fromName: m.from?.emailAddress?.name ?? null,
    toAddr: m.toRecipients?.map((t) => t.emailAddress?.address).filter(Boolean).join(", ") ?? null,
    subject: m.subject ?? null,
    body: clip(m.body?.contentType === "html" ? htmlToText(m.body.content ?? "") : (m.body?.content ?? m.bodyPreview ?? "")),
    receivedAt: new Date(m.receivedDateTime),
    links: m.body?.contentType === "html" ? mailLinks(m.body.content, "") : mailLinks(null, m.body?.content ?? ""),
    meta: { messageId: m.internetMessageId },
  }));
  return { items, cursor };
}

async function outlookSend(c: Connection, m: OutgoingMail) {
  const auth = { Authorization: `Bearer ${await accessToken(c)}`, "Content-Type": "application/json" };
  if (m.replyTo?.externalId) {
    // Réponse dans le fil d'origine (le texte saisi devient le commentaire de la réponse).
    const res = await fetch(`https://graph.microsoft.com/v1.0/me/messages/${encodeURIComponent(m.replyTo.externalId)}/reply`, { method: "POST", headers: auth, body: JSON.stringify({ comment: m.text }), signal: AbortSignal.timeout(15_000) });
    if (res.ok) return {};
  }
  const res = await fetch("https://graph.microsoft.com/v1.0/me/sendMail", {
    method: "POST",
    headers: auth,
    body: JSON.stringify({ message: { subject: m.subject, body: { contentType: "Text", content: m.text }, toRecipients: [{ emailAddress: { address: m.to } }], ...(m.attachment ? { attachments: [{ "@odata.type": "#microsoft.graph.fileAttachment", name: m.attachment.filename, contentType: "application/pdf", contentBytes: Buffer.from(m.attachment.bytes).toString("base64") }] } : {}) }, saveToSentItems: true }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new AppError(`Envoi refusé par Microsoft (${res.status})`, "invalid");
  return {};
}

// ---------- IMAP / SMTP ----------

export interface ImapConfig { imapHost: string; imapPort: number; smtpHost: string; smtpPort: number; user: string }

async function imapClient(cfg: ImapConfig, pass: string) {
  const { ImapFlow } = await import("imapflow");
  return new ImapFlow({ host: cfg.imapHost, port: cfg.imapPort, secure: cfg.imapPort === 993, auth: { user: cfg.user, pass }, logger: false, socketTimeout: 20_000 });
}

/** Vérifie les identifiants avant d'enregistrer la connexion (IMAP et SMTP). */
export async function verifyImap(cfg: ImapConfig, pass: string) {
  const client = await imapClient(cfg, pass);
  try {
    await client.connect();
  } catch {
    throw new AppError("Connexion IMAP refusée : vérifiez le serveur, le port et le mot de passe d'application", "invalid");
  } finally {
    await client.logout().catch(() => undefined);
  }
  const nodemailer = await import("nodemailer");
  const t = nodemailer.createTransport({ host: cfg.smtpHost, port: cfg.smtpPort, secure: cfg.smtpPort === 465, auth: { user: cfg.user, pass } });
  try {
    await t.verify();
  } catch {
    throw new AppError("Connexion SMTP refusée : vérifiez le serveur d'envoi et le port", "invalid");
  }
}

async function imapFetch(c: Connection): Promise<{ items: MailItem[]; cursor: string }> {
  const cfg = c.config as unknown as ImapConfig;
  const { password } = readSecrets<{ password: string }>(c);
  const client = await imapClient(cfg, password);
  const { simpleParser } = await import("mailparser");
  await client.connect();
  const items: MailItem[] = [];
  let cursor = c.syncCursor ?? "";
  try {
    const lock = await client.getMailboxLock("INBOX");
    try {
      const mb = client.mailbox && typeof client.mailbox === "object" ? client.mailbox : null;
      const validity = String(mb?.uidValidity ?? "");
      const [prevValidity, prevUid] = (c.syncCursor ?? "").split(":");
      const range = prevValidity === validity && prevUid ? { uid: `${Number(prevUid) + 1}:*` } : { since: new Date(Date.now() - FIRST_SYNC_DAYS * 86400_000) };
      let maxUid = prevValidity === validity ? Number(prevUid) || 0 : 0;
      const uids = ((await client.search(range, { uid: true })) || []).filter((u) => u > maxUid).slice(-25);
      for (const uid of uids) {
        const msg = await client.fetchOne(String(uid), { source: true, uid: true }, { uid: true });
        if (!msg || !msg.source) continue;
        const p = await simpleParser(msg.source);
        const from = p.from?.value[0];
        const to = Array.isArray(p.to) ? p.to.map((x) => x.text).join(", ") : (p.to?.text ?? null);
        items.push({
          externalId: p.messageId ?? `${validity}:${uid}`,
          threadKey: (Array.isArray(p.references) ? p.references[0] : p.references) ?? p.inReplyTo ?? p.messageId ?? null,
          fromAddr: from?.address?.toLowerCase() ?? null,
          fromName: from?.name || null,
          toAddr: to,
          subject: p.subject ?? null,
          body: clip(p.text ?? (typeof p.html === "string" ? htmlToText(p.html) : "")),
          receivedAt: p.date ?? new Date(),
          links: mailLinks(typeof p.html === "string" ? p.html : null, p.text ?? ""),
          meta: { messageId: p.messageId ?? null },
        });
        maxUid = Math.max(maxUid, uid);
      }
      cursor = `${validity}:${maxUid}`;
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => undefined);
  }
  return { items, cursor };
}

async function smtpSend(c: Connection, m: OutgoingMail) {
  const cfg = c.config as unknown as ImapConfig;
  const { password } = readSecrets<{ password: string }>(c);
  const nodemailer = await import("nodemailer");
  const t = nodemailer.createTransport({ host: cfg.smtpHost, port: cfg.smtpPort, secure: cfg.smtpPort === 465, auth: { user: cfg.user, pass: password } });
  const mid = m.replyTo?.messageId ?? undefined;
  const info = await t.sendMail({ from: cfg.user, to: m.to, subject: m.subject, text: m.text, ...(m.attachment ? { attachments: [{ filename: m.attachment.filename, content: Buffer.from(m.attachment.bytes), contentType: "application/pdf" }] } : {}), inReplyTo: mid, references: mid });
  return { id: info.messageId };
}

// ---------- Point d'entrée ----------

export async function fetchMail(c: Connection) {
  if (c.provider === "gmail") return gmailFetch(c);
  if (c.provider === "outlook") return outlookFetch(c);
  if (c.provider === "imap") return imapFetch(c);
  throw new AppError("Connexion email inconnue", "invalid");
}

export async function sendMailVia(c: Connection, m: OutgoingMail): Promise<{ id?: string }> {
  if (c.provider === "gmail") return gmailSend(c, m);
  if (c.provider === "outlook") return outlookSend(c, m);
  if (c.provider === "imap") return smtpSend(c, m);
  throw new AppError("Connexion email inconnue", "invalid");
}
