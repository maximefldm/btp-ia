import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { withSystem } from "../db";
import { companyConnections, einvoiceSubmissions, googleReviews, invoices } from "../db/schema";
import { record } from "../events/record";
import { AppError, forbidden, notFound } from "../lib/errors";
import { can, loadCtx, requirePerm, type Ctx } from "../permissions";
import { getConnection, makeOAuthState, patchConnection, providerReady, readOAuthState, readSecrets, sealSecrets, refuseTestCompany, upsertConnection, type Connection, type Provider } from "../integrations/connections";
import { exchangeCode, mailAuthorizeUrl, mailExchangeCode, verifyImap, type ImapConfig, type OAuthMailProvider } from "../integrations/mail";
import { metaAdsAuthorizeUrl, metaAdsOnboard, metaSelectPage, type MetaAdsConfig } from "../integrations/meta-ads";
import { googleAdsAccounts, type GoogleAdsConfig } from "../integrations/google-ads";
import { googleBusinessLocations, type GoogleBusinessConfig } from "../integrations/google-business";
import { linkedinPages, metaSocialAuthorizeUrl, metaSocialOnboard, socialConfig, type SocialConfig } from "../integrations/social";
import { whatsappAuthorizeUrl, whatsappOnboard } from "../integrations/whatsapp";
import { attachNumber, buyNumber, releaseNumber, type TwilioNumber } from "../integrations/twilio";
import { einvoiceAdapter, type EInvoiceConfig } from "../integrations/einvoice";
import { invoicePdf } from "./pdf";
import { mutate, parse, read, zId, zText } from "./_base";

/** Gestion des branchements de l'entreprise (réservée à « Paramètres de l'entreprise »). */

const guard = (ctx: Ctx) => requirePerm(ctx, "admin.settings");

/** Vue sans secrets, pour la page Connexions. */
export async function listConnections(ctx: Ctx) {
  guard(ctx);
  const rows = await read(ctx, (tx) => tx.select().from(companyConnections));
  return rows.map((r) => ({ ...r, secrets: null, hasSecrets: !!r.secrets }));
}

// ---------- OAuth : Gmail, Outlook, WhatsApp ----------

export type OAuthProvider = OAuthMailProvider | "whatsapp" | "meta_ads" | "google_ads" | "google_business" | "meta_social" | "linkedin";
export const OAUTH_PROVIDERS: OAuthProvider[] = ["gmail", "outlook", "whatsapp", "meta_ads", "google_ads", "google_business", "meta_social", "linkedin"];
/** Écran d'où part la connexion : les canaux publicitaires se relient depuis la prospection. */
export const connectionPage = (p: string) => (p === "meta_ads" || p === "google_ads" ? "/prospects/channels" : p === "google_business" ? "/avis" : p === "meta_social" || p === "linkedin" ? "/publications" : "/settings/connections");

export function startOAuth(ctx: Ctx, p: OAuthProvider) {
  guard(ctx);
  const ready = providerReady(p);
  if (!ready.ok) throw new AppError(`Branchement pas encore activé par BTP IA (manque : ${ready.missing.join(", ")})`, "invalid");
  const { state, nonce } = makeOAuthState(ctx.companyId, ctx.userId, p);
  return { url: p === "whatsapp" ? whatsappAuthorizeUrl(state) : p === "meta_ads" ? metaAdsAuthorizeUrl(state) : p === "meta_social" ? metaSocialAuthorizeUrl(state) : mailAuthorizeUrl(p, state), nonce };
}

/** Retour du fournisseur : vérifie l'état signé, puis enregistre la connexion pour l'entreprise d'origine. */
export async function completeOAuth(p: OAuthProvider, q: { state: string | null; code: string | null; error: string | null }, cookieNonce: string | undefined) {
  const st = readOAuthState(q.state, p, cookieNonce);
  const ctx = await loadCtx(st.u, st.c);
  if (!can(ctx, "admin.settings")) throw forbidden();
  if (q.error || !q.code) throw new AppError("Connexion annulée", "invalid");
  if (p === "whatsapp") {
    const wa = await whatsappOnboard(q.code);
    await mutate(ctx, async (tx) => {
      await upsertConnection(tx, { companyId: ctx.companyId, provider: "whatsapp", label: wa.name ? `${wa.name} (${wa.display})` : wa.display, externalId: wa.phoneNumberId, config: { wabaId: wa.wabaId, display: wa.display }, secrets: { ...wa.secrets }, createdBy: ctx.userId });
      await record(tx, ctx, { type: "connection.created", entityType: "connection", payload: { provider: "whatsapp" } });
    });
    return;
  }
  if (p === "meta_ads" || p === "google_ads") {
    let c: { label: string; externalId: string; config: Record<string, unknown>; secrets: Record<string, unknown> };
    if (p === "meta_ads") {
      const { config, secrets } = await metaAdsOnboard(q.code);
      c = { label: config.pages[0].name, externalId: config.pageId, config: { ...config }, secrets: { ...secrets } };
    } else {
      const secrets = await exchangeCode(p, q.code);
      const accounts = await googleAdsAccounts(secrets.accessToken);
      c = { label: accounts[0].name, externalId: accounts[0].id, config: { accounts, accountId: accounts[0].id }, secrets: { ...secrets } };
    }
    await mutate(ctx, async (tx) => {
      await upsertConnection(tx, { companyId: ctx.companyId, provider: p, ...c, createdBy: ctx.userId });
      await record(tx, ctx, { type: "connection.created", entityType: "connection", payload: { provider: p } });
    });
    return;
  }
  if (p === "google_business") {
    const secrets = await exchangeCode(p, q.code);
    const locations = await googleBusinessLocations(secrets.accessToken);
    // Une seule fiche : rien à choisir. Aucune réponse automatique tant que l'entreprise n'a pas donné son accord.
    const config: GoogleBusinessConfig = { locations, selected: locations.length === 1 ? [locations[0].name] : [], since: new Date().toISOString(), auto: "off" };
    await mutate(ctx, async (tx) => {
      // Compte Google peut-être différent du précédent : on repart d'une liste vide.
      await tx.delete(googleReviews).where(eq(googleReviews.companyId, ctx.companyId));
      await upsertConnection(tx, { companyId: ctx.companyId, provider: p, label: locations.length === 1 ? locations[0].title : `${locations.length} fiches Google`, externalId: null, config: { ...config }, secrets: { ...secrets }, createdBy: ctx.userId });
      await record(tx, ctx, { type: "connection.created", entityType: "connection", payload: { provider: p } });
    });
    if (config.selected.length) await (await import("./reviews")).firstReviewSync(ctx.companyId).catch((e) => console.warn("[reviews] première relève", (e as Error).message));
    return;
  }
  if (p === "meta_social" || p === "linkedin") {
    let config: SocialConfig, secrets: Record<string, unknown>;
    if (p === "meta_social") {
      const r = await metaSocialOnboard(q.code);
      config = r.config;
      secrets = { ...r.secrets };
    } else {
      const s = await exchangeCode(p, q.code);
      const pages = await linkedinPages(s.accessToken);
      config = { pages, pageId: pages[0].id, until: s.until ?? null };
      secrets = { ...s };
    }
    // Nouvelle connexion : la page déjà choisie le reste.
    const before = await getConnection(ctx.companyId, p);
    const kept = before && config.pages.find((x) => x.id === socialConfig(before).pageId);
    if (kept) config.pageId = kept.id;
    await mutate(ctx, async (tx) => {
      await upsertConnection(tx, { companyId: ctx.companyId, provider: p, label: config.pages.find((x) => x.id === config.pageId)!.name, config: { ...config }, secrets, createdBy: ctx.userId });
      await record(tx, ctx, { type: "connection.created", entityType: "connection", payload: { provider: p } });
    });
    return;
  }
  const { email, secrets } = await mailExchangeCode(p, q.code);
  await mutate(ctx, async (tx) => {
    // Une seule boîte active : connecter Gmail remplace Outlook ou IMAP, et inversement.
    await tx.update(companyConnections).set({ status: "disconnected" }).where(and(inArray(companyConnections.provider, ["gmail", "outlook", "imap"]), sql`${companyConnections.provider} <> ${p}`));
    await upsertConnection(tx, { companyId: ctx.companyId, provider: p, label: email, externalId: email, secrets: { ...secrets }, createdBy: ctx.userId });
    await record(tx, ctx, { type: "connection.created", entityType: "connection", payload: { provider: p } });
  });
}

// ---------- Canaux de prospection ----------

/** Choix du compte publicitaire (et de la page Facebook) quand l'entreprise en a plusieurs. */
export async function selectAdAccount(ctx: Ctx, input: unknown) {
  guard(ctx);
  const d = parse(z.object({ provider: z.enum(["meta_ads", "google_ads"]), accountId: zText(40), pageId: z.string().max(40).nullish() }), input);
  const c = await getConnection(ctx.companyId, d.provider);
  if (!c || c.status !== "connected") throw notFound("Connexion");
  const cfg = c.config as unknown as MetaAdsConfig | GoogleAdsConfig;
  const acc = cfg.accounts.find((a) => a.id === d.accountId);
  if (!acc) throw notFound("Compte publicitaire");
  const page = "pages" in cfg ? cfg.pages.find((x) => x.id === d.pageId) : null;
  if ("pages" in cfg && !page) throw notFound("Page Facebook");
  if (page) await metaSelectPage(c, page.id);
  await mutate(ctx, (tx) => tx.update(companyConnections).set({ config: { ...c.config, accountId: acc.id, ...(page ? { pageId: page.id } : {}) }, label: page?.name ?? acc.name, externalId: page?.id ?? acc.id }).where(eq(companyConnections.id, c.id)));
}

/** Leboncoin et plateformes : les demandes arrivent par email dans la boîte connectée, on les transforme en prospects. */
export async function connectLeadEmails(ctx: Ctx, input: unknown) {
  guard(ctx);
  const d = parse(z.object({ provider: z.enum(["leboncoin", "lead_emails"]), domains: z.array(host).max(20).default([]) }), input);
  if (d.provider === "lead_emails" && !d.domains.length) throw new AppError("Indiquez au moins une plateforme, ex. plateforme.fr", "invalid");
  // Une messagerie grand public transformerait chaque email reçu en prospect.
  const generic = d.domains.find((x) => /^(gmail|googlemail|outlook|hotmail|live|yahoo|orange|wanadoo|free|sfr|laposte|icloud|bbox)\./.test(x));
  if (generic) throw new AppError(`« ${generic} » est une messagerie grand public, pas une plateforme`, "invalid");
  await mutate(ctx, async (tx) => {
    await upsertConnection(tx, { companyId: ctx.companyId, provider: d.provider, label: d.provider === "leboncoin" ? "Leboncoin" : d.domains.join(", "), config: { domains: d.domains }, createdBy: ctx.userId });
    await record(tx, ctx, { type: "connection.created", entityType: "connection", payload: { provider: d.provider } });
  });
}

// ---------- IMAP / SMTP ----------

const host = z.string().trim().toLowerCase().regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, "nom de serveur invalide").max(200);
const port = z.coerce.number().int().min(1).max(65535);
const imapInput = z.object({ user: z.string().trim().min(3).max(200), password: z.string().min(1).max(500), imapHost: host, imapPort: port.default(993), smtpHost: host, smtpPort: port.default(465) });

export async function connectImap(ctx: Ctx, input: unknown) {
  guard(ctx);
  const d = parse(imapInput, input);
  const cfg: ImapConfig = { imapHost: d.imapHost, imapPort: d.imapPort, smtpHost: d.smtpHost, smtpPort: d.smtpPort, user: d.user };
  await refuseTestCompany(ctx.companyId);
  await verifyImap(cfg, d.password);
  await mutate(ctx, async (tx) => {
    await tx.update(companyConnections).set({ status: "disconnected" }).where(inArray(companyConnections.provider, ["gmail", "outlook"]));
    await upsertConnection(tx, { companyId: ctx.companyId, provider: "imap", label: d.user.toLowerCase(), externalId: d.user.toLowerCase(), config: { ...cfg }, secrets: { password: d.password }, createdBy: ctx.userId });
    await record(tx, ctx, { type: "connection.created", entityType: "connection", payload: { provider: "imap" } });
  });
}

// ---------- Téléphone (Twilio) ----------

const phoneInput = z.object({ mode: z.enum(["buy", "attach"]), number: z.string().trim().regex(/^\+\d{8,15}$/, "format international attendu, ex. +33612345678").optional(), greeting: z.string().trim().max(300).optional() });

export async function connectPhone(ctx: Ctx, input: unknown) {
  guard(ctx);
  const d = parse(phoneInput, input);
  const ready = providerReady("twilio");
  if (!ready.ok) throw new AppError(`Téléphonie pas encore activée par BTP IA (manque : ${ready.missing.join(", ")})`, "invalid");
  const existing = await getConnection(ctx.companyId, "twilio");
  if (existing?.status === "connected") throw new AppError("Un numéro est déjà attribué : retirez-le d'abord", "invalid");
  await refuseTestCompany(ctx.companyId); // avant l'achat du numéro
  if (d.mode === "attach" && !d.number) throw new AppError("Numéro manquant", "invalid");
  // Un numéro ne peut servir qu'à une seule entreprise.
  if (d.number) {
    const [taken] = await withSystem((tx) => tx.select({ id: companyConnections.id }).from(companyConnections).where(and(eq(companyConnections.provider, "twilio"), eq(companyConnections.externalId, d.number!), eq(companyConnections.status, "connected"))));
    if (taken) throw new AppError("Ce numéro est déjà utilisé", "invalid");
  }
  const n = d.mode === "buy" ? await buyNumber(`BTP IA ${ctx.companyName}`) : await attachNumber(d.number!);
  await mutate(ctx, async (tx) => {
    await upsertConnection(tx, { companyId: ctx.companyId, provider: "twilio", label: n.phoneNumber, externalId: n.phoneNumber, config: { ...n, greeting: d.greeting ?? null, voiceAgent: true }, createdBy: ctx.userId });
    await record(tx, ctx, { type: "connection.created", entityType: "connection", payload: { provider: "twilio" } });
  });
}

const voiceInput = z.object({ greeting: z.string().trim().max(300).nullish(), voiceAgent: z.boolean() });
export async function saveVoiceSettings(ctx: Ctx, input: unknown) {
  guard(ctx);
  const d = parse(voiceInput, input);
  const c = await getConnection(ctx.companyId, "twilio");
  if (!c) throw notFound("Numéro");
  await mutate(ctx, (tx) => tx.update(companyConnections).set({ config: { ...c.config, greeting: d.greeting || null, voiceAgent: d.voiceAgent } }).where(eq(companyConnections.id, c.id)));
}

// ---------- Facture électronique ----------

const einvInput = z.object({
  platform: zText(80),
  baseUrl: z.url().refine((u) => u.startsWith("https://"), "adresse https attendue"),
  tokenUrl: z.url().refine((u) => u.startsWith("https://"), "adresse https attendue"),
  clientId: zText(200),
  clientSecret: z.string().min(1).max(500),
  flowsPath: z.string().trim().regex(/^\/[\w\-/.]*$/).max(100).optional().or(z.literal("").transform(() => undefined)),
  scope: z.string().trim().max(200).optional(),
});

export async function connectEInvoice(ctx: Ctx, input: unknown) {
  guard(ctx);
  const d = parse(einvInput, input);
  const cfg: EInvoiceConfig = { platform: d.platform, baseUrl: d.baseUrl, tokenUrl: d.tokenUrl, clientId: d.clientId, flowsPath: d.flowsPath, scope: d.scope || undefined };
  // Test d'authentification avant enregistrement.
  const probe = { id: "", companyId: ctx.companyId, provider: "einvoice", config: cfg, secrets: sealSecrets({ clientSecret: d.clientSecret }) } as unknown as Connection;
  await einvoiceAdapter(probe).test(probe);
  await mutate(ctx, async (tx) => {
    await upsertConnection(tx, { companyId: ctx.companyId, provider: "einvoice", label: d.platform, config: { ...cfg }, secrets: { clientSecret: d.clientSecret }, createdBy: ctx.userId });
    await record(tx, ctx, { type: "connection.created", entityType: "connection", payload: { provider: "einvoice" } });
  });
}

/** Dépose une facture émise (Factur-X) sur la plateforme agréée de l'entreprise. */
export async function submitEInvoice(ctx: Ctx, invoiceId: string) {
  requirePerm(ctx, "invoices.issue");
  const id = parse(zId, invoiceId);
  const conn = await getConnection(ctx.companyId, "einvoice");
  if (!conn || conn.status !== "connected") throw new AppError("Aucune plateforme de facturation électronique connectée (Paramètres > Connexions)", "invalid");
  const [inv] = await read(ctx, (tx) => tx.select({ status: invoices.status, number: invoices.number }).from(invoices).where(eq(invoices.id, id)));
  if (!inv) throw notFound("Facture");
  if (inv.status === "draft" || inv.status === "cancelled" || !inv.number) throw new AppError("Seule une facture émise peut être déposée", "invalid");
  const [prev] = await read(ctx, (tx) => tx.select().from(einvoiceSubmissions).where(eq(einvoiceSubmissions.invoiceId, id)));
  if (prev && prev.status !== "error" && prev.status !== "refused") throw new AppError("Facture déjà déposée", "invalid");
  const pdf = await invoicePdf(ctx, id);
  const now = new Date().toISOString();
  try {
    const { externalId } = await einvoiceAdapter(conn).submit(conn, { bytes: pdf.bytes, filename: pdf.filename.replace(/[^\w.\- ]/g, "_"), trackingId: inv.number });
    await mutate(ctx, async (tx) => {
      const values = { companyId: ctx.companyId, invoiceId: id, connectionId: conn.id, externalId, status: "submitted", lastError: null, history: [...(prev?.history ?? []), { at: now, status: "submitted" }], submittedBy: ctx.userId };
      await tx.insert(einvoiceSubmissions).values(values).onConflictDoUpdate({ target: einvoiceSubmissions.invoiceId, set: values });
      await record(tx, ctx, { type: "invoice.einvoice_submitted", entityType: "invoice", entityId: id, payload: { platform: (conn.config as { platform?: string }).platform, externalId } });
    });
  } catch (e) {
    const msg = (e as Error).message.slice(0, 300);
    await mutate(ctx, (tx) => {
      const values = { companyId: ctx.companyId, invoiceId: id, connectionId: conn.id, status: "error", lastError: msg, history: [...(prev?.history ?? []), { at: now, status: "error", detail: msg }], submittedBy: ctx.userId };
      return tx.insert(einvoiceSubmissions).values(values).onConflictDoUpdate({ target: einvoiceSubmissions.invoiceId, set: values });
    });
    throw e;
  }
}

/** Worker : suivi du cycle de vie des factures déposées (toutes les 30 minutes au plus par facture). */
export async function refreshEInvoiceStatuses() {
  const rows = await withSystem((tx) =>
    tx.select({ s: einvoiceSubmissions, c: companyConnections }).from(einvoiceSubmissions).innerJoin(companyConnections, eq(companyConnections.id, einvoiceSubmissions.connectionId)).where(and(inArray(einvoiceSubmissions.status, ["submitted", "delivered", "accepted"]), eq(companyConnections.status, "connected"), sql`(${einvoiceSubmissions.lastCheckedAt} is null or ${einvoiceSubmissions.lastCheckedAt} < now() - interval '30 minutes')`)).limit(50),
  );
  for (const { s, c } of rows) {
    try {
      const r = await einvoiceAdapter(c).status(c, s.externalId!);
      const changed = r.status !== s.status;
      await withSystem((tx) => tx.update(einvoiceSubmissions).set({ lastCheckedAt: new Date(), ...(changed ? { status: r.status, history: [...s.history, { at: new Date().toISOString(), status: r.status, detail: r.detail }] } : {}) }).where(eq(einvoiceSubmissions.id, s.id)));
    } catch (e) {
      await withSystem((tx) => tx.update(einvoiceSubmissions).set({ lastCheckedAt: new Date(), lastError: (e as Error).message.slice(0, 300) }).where(eq(einvoiceSubmissions.id, s.id)));
    }
  }
}

// ---------- Déconnexion ----------

export async function disconnect(ctx: Ctx, provider: Provider) {
  guard(ctx);
  const c = await getConnection(ctx.companyId, provider);
  if (!c) throw notFound("Connexion");
  if (provider === "twilio" && c.status === "connected") await releaseNumber(c.config as unknown as TwilioNumber).catch((e) => console.warn("[twilio] release", (e as Error).message));
  if (provider === "meta_ads" || provider === "google_ads") await (await import("./ads")).pauseAllFor(ctx, provider);
  // Révocation côté Google (Microsoft n'offre pas de révocation par jeton : l'accès expire avec le jeton).
  // Google retire d'un coup tout ce que le compte a accordé à BTP IA : pas de révocation si un autre service Google reste relié.
  if ((provider === "gmail" || provider === "google_business") && c.secrets) {
    const other = await Promise.all((["gmail", "google_ads", "google_business"] as const).filter((p) => p !== provider).map((p) => getConnection(ctx.companyId, p)));
    const s = readSecrets<{ refreshToken?: string }>(c);
    if (s.refreshToken && !other.some((o) => o?.status === "connected")) await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(s.refreshToken)}`, { method: "POST", signal: AbortSignal.timeout(10_000) }).catch(() => undefined);
  }
  await mutate(ctx, async (tx) => {
    await tx.update(companyConnections).set({ status: "disconnected", secrets: null, externalId: null, syncCursor: null, ...(provider === "google_business" ? { config: {}, label: null, lastError: null } : {}) }).where(eq(companyConnections.id, c.id));
    if (provider === "meta_social" || provider === "linkedin") await (await import("./social")).socialDisconnected(tx, provider);
    // Fiche Google débranchée : avis copiés, réponses préparées et accord sont effacés aussitôt.
    if (provider === "google_business") await tx.delete(googleReviews).where(eq(googleReviews.companyId, ctx.companyId));
    await record(tx, ctx, { type: "connection.removed", entityType: "connection", payload: { provider } });
  });
}

export { patchConnection };

/** État du dépôt e-facture d'une facture, et présence d'une plateforme connectée. */
export async function einvoiceState(ctx: Ctx, invoiceId: string) {
  requirePerm(ctx, "invoices.read");
  const conn = await getConnection(ctx.companyId, "einvoice");
  const [sub] = await read(ctx, (tx) => tx.select().from(einvoiceSubmissions).where(eq(einvoiceSubmissions.invoiceId, invoiceId)));
  return { connected: conn?.status === "connected", platform: conn?.label ?? null, submission: sub ?? null };
}
