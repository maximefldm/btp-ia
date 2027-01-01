import "server-only";
import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { withSystem } from "../db";
import { adCampaigns, companies, companyConnections, domainEvents, memberships, prospects, prospectTouches } from "../db/schema";
import { notify } from "../events/processor";
import { appUrl, type Connection } from "../integrations/connections";
import { metaLead, type MetaLead } from "../integrations/meta-ads";
import { sign, verifySignature } from "../lib/crypto";
import { AppError } from "../lib/errors";
import { rateLimit } from "../lib/rate-limit";
import { parse, zEmail, zOptText, zText } from "./_base";
import { phoneKey } from "./contacts";
import { adsFromAlert, adFromContact } from "./job-ads";
import type { MailLink } from "../integrations/mail";

/**
 * Demandes entrantes : publicités Facebook/Instagram, page de demande de devis (Google, groupes Facebook, site),
 * emails de Leboncoin et des plateformes. Chacune devient un prospect, une seule fois.
 * La personne nous a écrit : on peut lui répondre (base « request »), pas l'inscrire à une campagne sans son accord.
 */

export const LEAD_SOURCES = ["meta", "google", "leboncoin", "platform", "facebook_group", "website"] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];
const FROM: Record<LeadSource, string> = { meta: "Facebook / Instagram", google: "Google", leboncoin: "Leboncoin", platform: "une plateforme", facebook_group: "un groupe Facebook", website: "la page de demande" };

export interface Lead {
  source: LeadSource;
  /** Identifiant chez la plateforme : la même demande reçue deux fois n'est comptée qu'une fois. */
  externalId: string;
  name: string;
  phone?: string | null;
  email?: string | null;
  city?: string | null;
  message?: string | null;
  adCampaignId?: string | null;
  /** Case « j'accepte de recevoir des offres » cochée par la personne. */
  optIn?: boolean;
  /** false quand la boîte de réception a déjà prévenu (emails). */
  notifyTeam?: boolean;
}

/** Contexte système (webhook, page publique, relève). Renvoie l'id du prospect, ou null si déjà connue. */
export async function recordLead(companyId: string, l: Lead): Promise<string | null> {
  return withSystem(async (tx) => {
    // Une notification et la relève de secours peuvent arriver en même temps.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`lead:${companyId}`}))`);
    const [seen] = await tx.select({ id: prospectTouches.id }).from(prospectTouches).where(and(eq(prospectTouches.companyId, companyId), eq(prospectTouches.externalId, l.externalId)));
    if (seen) return null;
    const email = l.email?.trim().toLowerCase() || null;
    const phone = l.phone?.trim() || null;
    const key = phone ? phoneKey(phone) : "";
    const same = [
      email ? sql`lower(${prospects.email}) = ${email}` : undefined,
      key.length >= 9 ? sql`regexp_replace(regexp_replace(regexp_replace(coalesce(${prospects.phone}, ''), '\\D', '', 'g'), '^(00)?33', '0'), '^0+', '0') = ${key}` : undefined,
    ].filter((x) => x !== undefined);
    const [cur] = same.length ? await tx.select().from(prospects).where(and(eq(prospects.companyId, companyId), isNull(prospects.deletedAt), or(...same))).limit(1) : [];
    const now = new Date();
    const consent = l.optIn ? { legalBasis: "consent", consentAt: now, consentSource: `Case cochée sur la demande de devis (${FROM[l.source]})` } : {};
    let id: string;
    if (cur) {
      id = cur.id;
      await tx
        .update(prospects)
        .set({
          email: cur.email ?? email,
          phone: cur.phone ?? phone,
          city: cur.city ?? l.city ?? null,
          adCampaignId: cur.adCampaignId ?? l.adCampaignId ?? null,
          // Une opposition reste en place : la personne sera rappelée pour sa demande, sans campagne.
          ...(cur.optedOutAt ? {} : { ...consent, nextActionAt: now, status: ["new", "contacted", "refused"].includes(cur.status) ? "replied" : cur.status }),
          updatedAt: now,
        })
        .where(eq(prospects.id, id));
    } else {
      const [p] = await tx
        .insert(prospects)
        .values({ companyId, kind: "individual", name: l.name.slice(0, 200), email, phone, city: l.city ?? null, source: l.source, legalBasis: "request", ...consent, adCampaignId: l.adCampaignId ?? null, nextActionAt: now })
        .returning({ id: prospects.id });
      id = p.id;
    }
    await tx.insert(prospectTouches).values({ companyId, prospectId: id, channel: "form", direction: "in", subject: `Demande reçue par ${FROM[l.source]}`, body: l.message?.slice(0, 5000) ?? null, externalId: l.externalId });
    await tx.insert(domainEvents).values({ companyId, type: "prospect.lead_received", entityType: "prospect", entityId: id, payload: { source: l.source, name: l.name, city: l.city, message: l.message?.slice(0, 500), adCampaignId: l.adCampaignId }, actorKind: "system" });
    if (l.notifyTeam !== false) {
      const leaders = await tx.select({ u: memberships.userId }).from(memberships).where(and(eq(memberships.companyId, companyId), inArray(memberships.role, ["owner", "admin"]), eq(memberships.status, "active")));
      await notify(tx, companyId, leaders.map((x) => x.u), { type: "lead", title: `Nouvelle demande : ${l.name}`, body: [`Par ${FROM[l.source]}`, l.city, phone, l.message?.slice(0, 200)].filter(Boolean).join(" · "), link: `/prospects/${id}`, priority: 1 });
    }
    return id;
  });
}

// ---------- Facebook / Instagram ----------

export async function recordMetaLead(companyId: string, lead: MetaLead) {
  const f = (n: string) => lead.field_data?.find((x) => x.name.toLowerCase() === n)?.values?.[0]?.trim() || null;
  const [ad] = lead.campaign_id
    ? await withSystem((tx) => tx.select({ id: adCampaigns.id }).from(adCampaigns).where(and(eq(adCampaigns.companyId, companyId), eq(adCampaigns.channel, "meta"), sql`${adCampaigns.external}->>'campaign' = ${lead.campaign_id!}`)))
    : [];
  const known = ["full_name", "phone_number", "phone", "email", "city", "projet"];
  const extra = (lead.field_data ?? []).filter((x) => !known.includes(x.name.toLowerCase())).map((x) => `${x.name} : ${x.values?.join(", ")}`);
  return recordLead(companyId, {
    source: "meta",
    externalId: `meta:${lead.id}`,
    name: f("full_name") ?? f("email") ?? f("phone_number") ?? "Demande Facebook",
    phone: f("phone_number") ?? f("phone"),
    email: f("email"),
    city: f("city"),
    message: [f("projet"), ...extra].filter(Boolean).join("\n") || null,
    adCampaignId: ad?.id,
  });
}

/** Notification Meta : la page appartient à une (ou plusieurs) entreprises connectées. */
export async function ingestMetaLead(pageId: string, leadId: string) {
  const conns = await withSystem((tx) => tx.select().from(companyConnections).where(and(eq(companyConnections.provider, "meta_ads"), eq(companyConnections.externalId, pageId), eq(companyConnections.status, "connected"))));
  for (const c of conns) await recordMetaLead(c.companyId, await metaLead(c, pageId, leadId));
}

// ---------- Emails de Leboncoin et des plateformes ----------

/** Adresse relais de la messagerie Leboncoin : répondre à cet email répond à la personne. */
const LEBONCOIN_RELAY = "messagerie.leboncoin.fr";
const under = (domain: string, d: string) => domain === d || domain.endsWith(`.${d}`);

export async function leadFromEmail(conn: Pick<Connection, "companyId">, m: { externalId: string; fromAddr: string | null; fromName: string | null; subject: string | null; body: string; links?: MailLink[]; inboxMessageId: string; receivedAt: Date }) {
  const domain = m.fromAddr?.split("@")[1]?.toLowerCase();
  if (!domain) return;
  const conns = await withSystem((tx) => tx.select().from(companyConnections).where(and(eq(companyConnections.companyId, conn.companyId), inArray(companyConnections.provider, ["leboncoin", "lead_emails"]), eq(companyConnections.status, "connected"))));
  const externalId = `email:${m.externalId}`;
  const phone = m.body.match(/(?:\+33|0033|\b0)[\s.-]?[1-9](?:[\s.-]?\d{2}){4}\b/)?.[0] ?? null;
  const message = [m.subject, m.body.trim()].filter(Boolean).join("\n").slice(0, 3000);
  if (conns.some((c) => c.provider === "leboncoin") && under(domain, LEBONCOIN_RELAY)) {
    const prospectId = await recordLead(conn.companyId, { source: "leboncoin", externalId, name: m.fromName || "Contact Leboncoin", email: m.fromAddr, phone, message, notifyTeam: false });
    if (prospectId) await adFromContact(conn.companyId, { source: "leboncoin", externalId, title: m.subject || "Message Leboncoin", text: message, buyer: m.fromName, replyTo: m.fromAddr!, inboxMessageId: m.inboxMessageId, prospectId, receivedAt: m.receivedAt });
    return;
  }
  // Alerte « nouvelles annonces » d'une recherche enregistrée : le patron y répond sur Leboncoin.
  if (conns.some((c) => c.provider === "leboncoin") && under(domain, "leboncoin.fr")) return adsFromAlert(conn.companyId, "leboncoin", "leboncoin.fr", m);
  const domains = (conns.find((c) => c.provider === "lead_emails")?.config as { domains?: string[] } | undefined)?.domains ?? [];
  if (!domains.some((d) => under(domain, d))) return;
  // La plateforme écrit à la place du client : ses coordonnées sont dans le texte.
  const email = (m.body.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) ?? []).find((a) => !domains.some((d) => under(a.split("@")[1].toLowerCase(), d))) ?? null;
  // Sans coordonnées : une annonce à ouvrir sur la plateforme, si elle parle du métier de l'entreprise (sinon lettre d'information, facture…).
  if (!phone && !email) return adsFromAlert(conn.companyId, "platform", domains.find((d) => under(domain, d))!, m);
  const prospectId = await recordLead(conn.companyId, { source: "platform", externalId, name: m.subject?.slice(0, 120) || `Demande ${domain}`, email, phone, message, notifyTeam: false });
  if (prospectId && email) await adFromContact(conn.companyId, { source: "platform", externalId, title: m.subject || `Demande ${domain}`, text: message, buyer: domain, replyTo: email.toLowerCase(), inboxMessageId: m.inboxMessageId, prospectId, receivedAt: m.receivedAt });
}

// ---------- Page publique de demande de devis ----------

const leadToken = (companyId: string) => `${companyId}.${sign(`lead:${companyId}`)}`;
export function leadPageUrl(companyId: string, o: { source?: LeadSource; adId?: string } = {}) {
  const q = new URLSearchParams({ ...(o.source ? { s: o.source } : {}), ...(o.adId ? { a: o.adId } : {}) }).toString();
  return `${appUrl()}/d/${leadToken(companyId)}${q ? `?${q}` : ""}`;
}

export async function leadPageCompany(token: string) {
  const [companyId, sig, extra] = token.split(".");
  if (extra !== undefined || !sig || !z.uuid().safeParse(companyId).success || !verifySignature(`lead:${companyId}`, sig)) return null;
  const [c] = await withSystem((tx) => tx.select().from(companies).where(and(eq(companies.id, companyId), eq(companies.status, "active"))));
  return c ?? null;
}

const formInput = z
  .object({ name: zText(120), phone: zOptText(40), email: zEmail, city: zOptText(120), message: zText(3000), optIn: z.boolean(), source: z.enum(LEAD_SOURCES).catch("website"), adId: z.uuid().nullish().catch(null) })
  .refine((d) => d.phone || d.email, "indiquez un téléphone ou un email");

export async function submitLeadForm(token: string, input: unknown) {
  const c = await leadPageCompany(token);
  if (!c) throw new AppError("Ce lien n'est plus valide", "invalid");
  const d = parse(formInput, input);
  if (!(await rateLimit(`leadform:${c.id}`, 200, 86_400_000))) throw new AppError("Trop de demandes aujourd'hui : appelez directement l'entreprise", "limit");
  const [ad] = d.adId ? await withSystem((tx) => tx.select({ id: adCampaigns.id }).from(adCampaigns).where(and(eq(adCampaigns.id, d.adId!), eq(adCampaigns.companyId, c.id)))) : [];
  // Double clic sur « Envoyer » : même contenu dans la même journée = même demande.
  const externalId = `form:${sign([c.id, d.name, d.phone, d.email, d.message, new Date().toISOString().slice(0, 10)].join("|"))}`;
  await recordLead(c.id, { source: d.source, externalId, name: d.name, phone: d.phone, email: d.email, city: d.city, message: d.message, optIn: d.optIn, adCampaignId: ad?.id });
}

/** Demandes par publicité (page Publicités). */
export const leadCounts = (tx: Parameters<Parameters<typeof withSystem>[0]>[0]) =>
  tx.select({ adId: prospects.adCampaignId, n: sql<number>`count(*)::int`, won: sql<number>`count(*) filter (where ${prospects.status} = 'converted')::int` }).from(prospects).where(sql`${prospects.adCampaignId} is not null`).groupBy(prospects.adCampaignId).orderBy(desc(sql`count(*)`));
