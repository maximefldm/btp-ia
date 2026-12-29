import "server-only";
import { z } from "zod";
import { and, asc, count, desc, eq, gte, ilike, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { withSystem, withTenant } from "../db";
import { companies, jobAds, prospectCampaigns, prospects, prospectTouches } from "../db/schema";
import { record } from "../events/record";
import { emailReady, sendEmail } from "../integrations/email";
import { sign, verifySignature } from "../lib/crypto";
import { AppError, notFound } from "../lib/errors";
import { requirePerm, type Ctx } from "../permissions";
import { mutate, parse, read, zEmail, zId, zOptText, zText, parsePartial } from "./_base";
import { clientInput, insertClient } from "./clients";
import { stopContact, withoutStopped } from "./contacts";
import { bannedTopic } from "@/lib/prospecting";
import { CLIENT_COLS, mapColumns, norm, parseCsv } from "./onboarding";

/**
 * Prospection : email en priorité, autres canaux journalisés à la main (téléphone, LinkedIn, WhatsApp, rendez-vous)
 * tant qu'aucune intégration officielle n'est branchée. Publicités : services/ads.ts ; demandes entrantes : services/leads.ts. Règles intégrées :
 * - campagne email : uniquement vers les prospects dont l'accord préalable est enregistré (date et source), professionnels compris ;
 * - identité réelle de l'entreprise et lien d'opposition dans chaque email ; opposition définitive ;
 * - envoi seulement après validation humaine, plafonné par campagne, sans recontacter avant 30 jours ;
 * - travaux d'énergie ou d'adaptation du logement : jamais de campagne vers un particulier, même avec son accord (loi n° 2025-594) ;
 * - purge des prospects inactifs depuis 3 ans.
 */

export const PROSPECT_STATUSES = ["new", "contacted", "replied", "meeting", "converted", "refused", "unsubscribed"] as const;
export const REFUSAL_REASONS = ["Pas de besoin", "Prix", "Déjà un prestataire", "Délais", "Pas le bon interlocuteur", "Autre"] as const;
export const TOUCH_CHANNELS = ["email", "phone", "linkedin", "whatsapp", "meeting", "note"] as const;
const MAX_PER_CAMPAIGN = 200;
const COOLDOWN_DAYS = 30;

const prospectInput = z.object({
  kind: z.enum(["company", "individual"]).default("company"),
  name: zText(200),
  contactName: zOptText(200),
  email: zEmail,
  phone: zOptText(40),
  city: zOptText(120),
  segment: zOptText(80),
  source: z.enum(["manual", "import", "referral", "website", "ai", "meta", "google", "leboncoin", "platform", "facebook_group", "tender"]).default("manual"),
  legalBasis: z.enum(["legitimate_interest", "consent", "request"]).default("legitimate_interest"),
  consentAt: z.iso.date().nullish(),
  consentSource: zOptText(300),
  notes: zOptText(4000),
  nextActionAt: z.iso.date().nullish(),
});

function checkBasis(d: { kind: string; legalBasis: string; consentAt?: unknown; consentSource?: string | null }) {
  if (d.kind === "individual" && d.legalBasis === "legitimate_interest") {
    throw new AppError("Un particulier ne peut être prospecté par email qu'avec son accord préalable : indiquez « consentement » ou « demande reçue » s'il vous a contacté en premier (réponse seulement, pas de campagne).", "invalid");
  }
  if (d.legalBasis === "consent" && !(d.consentAt && d.consentSource)) {
    throw new AppError("Indiquez la date de l'accord et comment il a été donné (formulaire, échange, salon…) : c'est la preuve demandée en cas de contrôle.", "invalid");
  }
}

/** Date d'accord : jamais dans le futur. */
function consentDate(d?: string | null) {
  if (!d) return null;
  const at = new Date(`${d}T12:00:00Z`);
  if (at.getTime() > Date.now() + 86400000) throw new AppError("La date de l'accord ne peut pas être dans le futur", "invalid");
  return at;
}

export async function listProspects(ctx: Ctx, f: { q?: string | null; status?: string | null; segment?: string | null } = {}) {
  requirePerm(ctx, "prospects.read");
  return read(ctx, (tx) =>
    tx
      .select()
      .from(prospects)
      .where(
        and(
          isNull(prospects.deletedAt),
          f.status && (PROSPECT_STATUSES as readonly string[]).includes(f.status) ? eq(prospects.status, f.status) : undefined,
          f.segment ? eq(prospects.segment, f.segment) : undefined,
          f.q ? or(ilike(prospects.name, `%${f.q}%`), ilike(prospects.contactName, `%${f.q}%`), ilike(prospects.city, `%${f.q}%`)) : undefined,
        ),
      )
      .orderBy(sql`${prospects.nextActionAt} asc nulls last`, desc(prospects.updatedAt))
      .limit(300),
  );
}

export async function getProspect(ctx: Ctx, id: string) {
  requirePerm(ctx, "prospects.read");
  const pid = parse(zId, id);
  return read(ctx, async (tx) => {
    const [p] = await tx.select().from(prospects).where(and(eq(prospects.id, pid), isNull(prospects.deletedAt)));
    if (!p) throw notFound("Prospect");
    const touches = await tx.select().from(prospectTouches).where(eq(prospectTouches.prospectId, pid)).orderBy(desc(prospectTouches.createdAt)).limit(100);
    return { prospect: p, touches };
  });
}

export async function createProspect(ctx: Ctx, input: z.input<typeof prospectInput>) {
  requirePerm(ctx, "prospects.write");
  const d = parse(prospectInput, input);
  checkBasis(d);
  return mutate(ctx, async (tx) => {
    if (d.email) {
      const [dup] = await tx
        .select({ id: prospects.id, optedOut: prospects.optedOutAt })
        .from(prospects)
        .where(or(and(eq(prospects.email, d.email), isNull(prospects.deletedAt)), eq(prospects.email, `optout:${sign(d.email)}`)));
      if (dup) throw new AppError(dup.optedOut ? "Cette adresse s'est opposée à la prospection : elle ne peut pas être ajoutée." : "Un prospect avec cet email existe déjà", "conflict");
    }
    const [p] = await tx
      .insert(prospects)
      .values({ ...d, consentAt: consentDate(d.consentAt), nextActionAt: d.nextActionAt ? new Date(`${d.nextActionAt}T09:00:00`) : null, companyId: ctx.companyId, createdBy: ctx.userId })
      .returning();
    await record(tx, ctx, { type: "prospect.created", entityType: "prospect", entityId: p.id, payload: { name: p.name, source: p.source } });
    return p;
  });
}

const updateInput = prospectInput.partial().extend({ id: zId });

export async function updateProspect(ctx: Ctx, input: z.input<typeof updateInput>) {
  requirePerm(ctx, "prospects.write");
  const { id } = parse(z.object({ id: zId }), input);
  const d = parsePartial(prospectInput, input);
  return mutate(ctx, async (tx) => {
    const [cur] = await tx.select().from(prospects).where(and(eq(prospects.id, id), isNull(prospects.deletedAt)));
    if (!cur) throw notFound("Prospect");
    checkBasis({ kind: d.kind ?? cur.kind, legalBasis: d.legalBasis ?? cur.legalBasis, consentAt: d.consentAt !== undefined ? d.consentAt : cur.consentAt, consentSource: d.consentSource !== undefined ? d.consentSource : cur.consentSource });
    const { nextActionAt, consentAt, ...rest } = d;
    const [p] = await tx
      .update(prospects)
      .set({ ...rest, ...(consentAt !== undefined ? { consentAt: consentDate(consentAt) } : {}), ...(nextActionAt !== undefined ? { nextActionAt: nextActionAt ? new Date(`${nextActionAt}T09:00:00`) : null } : {}), updatedAt: new Date() })
      .where(eq(prospects.id, id))
      .returning();
    await record(tx, ctx, { type: "prospect.updated", entityType: "prospect", entityId: id, audit: false });
    return p;
  });
}

const statusInput = z.object({ id: zId, status: z.enum(PROSPECT_STATUSES), refusalReason: zOptText(200) });

export async function setProspectStatus(ctx: Ctx, input: z.input<typeof statusInput>) {
  requirePerm(ctx, "prospects.write");
  const d = parse(statusInput, input);
  if (d.status === "converted") throw new AppError("Utilisez « Convertir en client » pour créer la fiche client", "invalid");
  if (d.status === "refused" && !d.refusalReason) throw new AppError("Indiquez la raison du refus (utile pour les statistiques)", "invalid");
  return mutate(ctx, async (tx) => {
    const [cur] = await tx.select().from(prospects).where(and(eq(prospects.id, d.id), isNull(prospects.deletedAt)));
    if (!cur) throw notFound("Prospect");
    if (cur.optedOutAt && d.status !== "unsubscribed") throw new AppError("Ce prospect s'est opposé à la prospection : son statut ne peut plus changer", "conflict");
    if (cur.clientId && d.status !== "unsubscribed") throw new AppError("Ce prospect est déjà devenu client", "conflict");
    await tx
      .update(prospects)
      .set({ status: d.status, refusalReason: d.status === "refused" ? d.refusalReason : null, optedOutAt: d.status === "unsubscribed" ? (cur.optedOutAt ?? new Date()) : cur.optedOutAt, updatedAt: new Date() })
      .where(eq(prospects.id, d.id));
    if (d.status === "unsubscribed" && cur.email) await stopContact(tx, ctx.companyId, "email", cur.email, "Opposition notée sur la fiche prospect", ctx.userId);
    await record(tx, ctx, { type: `prospect.${d.status}`, entityType: "prospect", entityId: d.id, payload: { refusalReason: d.refusalReason } });
  });
}

const touchInput = z.object({
  prospectId: zId,
  channel: z.enum(TOUCH_CHANNELS),
  direction: z.enum(["out", "in"]).default("out"),
  subject: zOptText(200),
  body: zOptText(5000),
  nextActionAt: z.iso.date().nullish(),
});

/** Échange journalisé (appel, message LinkedIn envoyé à la main, réponse reçue, rendez-vous…). */
export async function logTouch(ctx: Ctx, input: z.input<typeof touchInput>) {
  requirePerm(ctx, "prospects.write");
  const d = parse(touchInput, input);
  return mutate(ctx, async (tx) => {
    const [p] = await tx.select().from(prospects).where(and(eq(prospects.id, d.prospectId), isNull(prospects.deletedAt)));
    if (!p) throw notFound("Prospect");
    const [t] = await tx.insert(prospectTouches).values({ companyId: ctx.companyId, prospectId: p.id, channel: d.channel, direction: d.direction, subject: d.subject, body: d.body, createdBy: ctx.userId }).returning();
    // Le statut suit l'échange : une réponse reçue fait passer en « a répondu », un rendez-vous en « rendez-vous ».
    // Déjà client ou opposé à la prospection : l'échange est noté, le statut ne recule pas.
    const next = p.clientId || p.optedOutAt ? p.status :
      d.channel === "meeting" ? "meeting" : d.direction === "in" && ["new", "contacted"].includes(p.status) ? "replied" : d.direction === "out" && p.status === "new" && d.channel !== "note" ? "contacted" : p.status;
    await tx
      .update(prospects)
      .set({
        status: next,
        lastContactAt: d.channel === "note" ? p.lastContactAt : new Date(),
        nextActionAt: d.nextActionAt !== undefined ? (d.nextActionAt ? new Date(`${d.nextActionAt}T09:00:00`) : null) : p.nextActionAt,
        updatedAt: new Date(),
      })
      .where(eq(prospects.id, p.id));
    await record(tx, ctx, { type: "prospect.touch", entityType: "prospect", entityId: p.id, payload: { channel: d.channel, direction: d.direction } });
    return t;
  });
}

export async function convertProspect(ctx: Ctx, id: string) {
  requirePerm(ctx, "prospects.write");
  requirePerm(ctx, "clients.write");
  const pid = parse(zId, id);
  return mutate(ctx, async (tx) => {
    // Fiche verrouillée : un double appui ne crée pas deux clients.
    const [p] = await tx.select().from(prospects).where(and(eq(prospects.id, pid), isNull(prospects.deletedAt))).for("update");
    if (!p) throw notFound("Prospect");
    if (p.clientId) throw new AppError("Déjà converti en client", "conflict");
    const client = await insertClient(tx, ctx, parse(clientInput, { name: p.name, kind: p.kind === "individual" ? "individual" : "company", contactName: p.contactName, email: p.email, phone: p.phone, city: p.city, source: "prospection", notes: p.notes }));
    await tx.update(prospects).set({ status: "converted", clientId: client.id, updatedAt: new Date() }).where(eq(prospects.id, p.id));
    await record(tx, ctx, { type: "prospect.converted", entityType: "prospect", entityId: p.id, payload: { clientId: client.id } });
    return client;
  });
}

export async function deleteProspect(ctx: Ctx, id: string) {
  requirePerm(ctx, "prospects.write");
  const pid = parse(zId, id);
  return mutate(ctx, async (tx) => {
    // Effacement RGPD : la fiche est supprimée ; seule une empreinte de l'email reste si la personne s'est opposée.
    const [p] = await tx.select().from(prospects).where(eq(prospects.id, pid));
    if (!p) throw notFound("Prospect");
    await tx.delete(jobAds).where(eq(jobAds.prospectId, pid));
    if (p.optedOutAt) {
      await tx.update(prospects).set({ name: "Opposition", contactName: null, phone: null, city: null, notes: null, email: p.email ? `optout:${sign(p.email.toLowerCase())}` : null, deletedAt: new Date() }).where(eq(prospects.id, pid));
    } else {
      await tx.delete(prospects).where(eq(prospects.id, pid));
    }
    await record(tx, ctx, { type: "prospect.deleted", entityType: "prospect", entityId: pid });
  });
}

/* ---------- Import ---------- */

export async function importProspects(ctx: Ctx, text: string, defaults: { segment?: string | null; legalBasis: "legitimate_interest" | "consent"; consentAt?: string | null; consentSource?: string | null }) {
  requirePerm(ctx, "prospects.write");
  if (text.length > 2_000_000) throw new AppError("Fichier trop volumineux (2 Mo maximum)", "limit");
  const rows = parseCsv(text);
  if (rows.length < 2) throw new AppError("Le fichier doit contenir une ligne d'en-têtes puis au moins une ligne", "invalid");
  if (rows.length > 2001) throw new AppError("2000 lignes maximum par import", "limit");
  const [header, ...data] = rows;
  const cols = mapColumns(header, { ...CLIENT_COLS, segment: ["segment", "cible", "categorie", "activite"] });
  if (cols.name === undefined) throw new AppError("Colonne « Nom » introuvable dans l'en-tête", "invalid");
  const get = (r: string[], f: string) => (cols[f] !== undefined ? r[cols[f]]?.trim() || null : null);
  const report = { created: 0, skipped: [] as { line: number; reason: string }[] };
  for (let i = 0; i < data.length; i++) {
    const r = data[i];
    const name = get(r, "name");
    if (!name) {
      report.skipped.push({ line: i + 2, reason: "Nom vide" });
      continue;
    }
    const t = norm(get(r, "kind") ?? "");
    const kind = ["particulier", "individual", "prive"].includes(t) ? "individual" : "company";
    try {
      await createProspect(ctx, { name, kind, contactName: get(r, "contactName"), email: get(r, "email"), phone: get(r, "phone"), city: get(r, "city"), segment: get(r, "segment") ?? defaults.segment, source: "import", legalBasis: defaults.legalBasis, consentAt: defaults.consentAt, consentSource: defaults.consentSource });
      report.created++;
    } catch (e) {
      report.skipped.push({ line: i + 2, reason: e instanceof AppError ? e.message : "Erreur" });
    }
  }
  return report;
}

/* ---------- Campagnes ---------- */

const campaignInput = z.object({
  id: zId.nullish(),
  name: zText(120),
  segment: zOptText(80),
  city: zOptText(120),
  statuses: z.array(z.enum(["new", "contacted", "replied"])).min(1).default(["new"]),
  subject: zText(150),
  body: zText(5000),
});

export async function listCampaigns(ctx: Ctx) {
  requirePerm(ctx, "prospects.read");
  return read(ctx, (tx) =>
    tx
      .select({ c: prospectCampaigns, sent: sql<number>`(select count(*) from ${prospectTouches} t where t.campaign_id = ${prospectCampaigns.id} and t.status = 'done')::int` })
      .from(prospectCampaigns)
      .orderBy(desc(prospectCampaigns.createdAt))
      .limit(50),
  );
}

export async function saveCampaign(ctx: Ctx, input: z.input<typeof campaignInput>) {
  requirePerm(ctx, "prospects.write");
  const d = parse(campaignInput, input);
  const values = { name: d.name, segment: { segment: d.segment, city: d.city, statuses: d.statuses }, subject: d.subject, body: d.body };
  return mutate(ctx, async (tx) => {
    if (d.id) {
      const [c] = await tx.select().from(prospectCampaigns).where(eq(prospectCampaigns.id, d.id));
      if (!c) throw notFound("Campagne");
      if (c.status !== "draft") throw new AppError("Une campagne envoyée ne se modifie plus", "conflict");
      const [u] = await tx.update(prospectCampaigns).set({ ...values, updatedAt: new Date() }).where(eq(prospectCampaigns.id, d.id)).returning();
      return u;
    }
    const [c] = await tx.insert(prospectCampaigns).values({ ...values, companyId: ctx.companyId, createdBy: ctx.userId }).returning();
    await record(tx, ctx, { type: "campaign.created", entityType: "prospect_campaign", entityId: c.id, payload: { name: c.name } });
    return c;
  });
}

/** Destinataires : segment choisi, accord préalable daté et sourcé, email présent, pas de STOP, pas d'opposition, pas contacté depuis 30 jours. */
export async function campaignRecipients(ctx: Ctx, campaignId: string) {
  requirePerm(ctx, "prospects.read");
  const id = parse(zId, campaignId);
  return read(ctx, async (tx) => {
    const [c] = await tx.select().from(prospectCampaigns).where(eq(prospectCampaigns.id, id));
    if (!c) throw notFound("Campagne");
    const s = c.segment;
    const banned = bannedTopic(`${c.name} ${c.subject} ${c.body}`);
    const cutoff = new Date(Date.now() - COOLDOWN_DAYS * 86400000);
    const rows = await tx
      .select()
      .from(prospects)
      .where(
        and(
          isNull(prospects.deletedAt),
          isNull(prospects.optedOutAt),
          isNotNull(prospects.email),
          inArray(prospects.status, s.statuses?.length ? s.statuses : ["new"]),
          s.segment ? eq(prospects.segment, s.segment) : undefined,
          s.city ? ilike(prospects.city, s.city) : undefined,
          or(isNull(prospects.lastContactAt), lt(prospects.lastContactAt, cutoff)),
          banned ? eq(prospects.kind, "company") : undefined,
          // Accord préalable enregistré pour chaque contact, professionnels compris.
          eq(prospects.legalBasis, "consent"),
          isNotNull(prospects.consentAt),
          isNotNull(prospects.consentSource),
        ),
      )
      .orderBy(asc(prospects.createdAt))
      .limit(MAX_PER_CAMPAIGN);
    return { campaign: c, recipients: rows, banned };
  }).then(async (r) => ({ ...r, recipients: await withoutStopped(ctx.companyId, r.recipients) }));
}

const fill = (tpl: string, p: { name: string; contactName: string | null; city: string | null }) =>
  tpl.replaceAll("{{nom}}", p.name).replaceAll("{{contact}}", p.contactName ?? "").replaceAll("{{ville}}", p.city ?? "").replace(/Bonjour\s+,/g, "Bonjour,");

export function unsubscribeLink(companyId: string, prospectId: string) {
  const data = `${companyId}.${prospectId}`;
  return `${process.env.APP_URL ?? ""}/u/${data}.${sign(data)}`;
}

/** Envoi après validation humaine. Sans service email configuré : rien n'est marqué comme envoyé. */
export async function sendCampaign(ctx: Ctx, campaignId: string) {
  requirePerm(ctx, "prospects.send");
  const { campaign: c, recipients } = await campaignRecipients(ctx, campaignId);
  if (c.status !== "draft") throw new AppError("Cette campagne a déjà été envoyée", "conflict");
  if (!recipients.length) throw new AppError("Aucun destinataire éligible (accord préalable enregistré, email, opposition, délai de 30 jours entre deux contacts)", "invalid");
  if (!(await emailReady(ctx.companyId))) throw new AppError("Aucun service d'envoi d'emails n'est configuré : la campagne reste en brouillon.", "invalid");
  const [co] = await withSystem((tx) => tx.select({ name: companies.name, legalName: companies.legalName, address: companies.address, email: companies.email, siret: companies.siret }).from(companies).where(eq(companies.id, ctx.companyId)));
  let sent = 0;
  let failed = 0;
  for (const p of recipients) {
    // Prospect réservé avant l'envoi : deux appuis sur « Envoyer », ou une reprise, n'écrivent jamais deux fois à la même personne.
    const [mine] = await withTenant(ctx.companyId, (tx) =>
      tx
        .update(prospects)
        .set({ lastContactAt: new Date() })
        .where(and(eq(prospects.id, p.id), isNull(prospects.optedOutAt), or(isNull(prospects.lastContactAt), lt(prospects.lastContactAt, new Date(Date.now() - COOLDOWN_DAYS * 86400000)))))
        .returning({ id: prospects.id }),
    );
    if (!mine) continue;
    const footer = [
      "",
      "—",
      `${ctx.userName}, ${co.legalName ?? co.name}${co.siret ? ` (SIRET ${co.siret})` : ""}${co.address ? `, ${co.address}` : ""}`,
      `Vous recevez ce message car vous avez accepté d'être contacté. Pour ne plus l'être, répondez STOP ou ouvrez ce lien : ${unsubscribeLink(ctx.companyId, p.id)}`,
    ].join("\n");
    const body = fill(c.body, p) + "\n" + footer;
    const r = await sendEmail({ to: p.email!, subject: fill(c.subject, p), text: body, replyTo: co.email ?? undefined, companyId: ctx.companyId }).catch(() => ({ sent: false as const }));
    r.sent ? sent++ : failed++;
    await withTenant(ctx.companyId, async (tx) => {
      await tx.insert(prospectTouches).values({ companyId: ctx.companyId, prospectId: p.id, campaignId: c.id, channel: "email", direction: "out", status: r.sent ? "done" : "failed", subject: fill(c.subject, p), body, createdBy: ctx.userId });
      await tx
        .update(prospects)
        .set(r.sent ? { status: p.status === "new" ? "contacted" : p.status, updatedAt: new Date() } : { lastContactAt: p.lastContactAt })
        .where(eq(prospects.id, p.id));
    });
  }
  if (!sent) throw new AppError(failed ? "Aucun email n'est parti : la campagne reste en brouillon. Vérifiez le service d'envoi puis réessayez." : "Cette campagne est déjà en cours d'envoi", "conflict");
  await mutate(ctx, async (tx) => {
    await tx.update(prospectCampaigns).set({ status: "sent", approvedBy: ctx.userId, sentAt: new Date(), updatedAt: new Date() }).where(eq(prospectCampaigns.id, c.id));
    await record(tx, ctx, { type: "campaign.sent", entityType: "prospect_campaign", entityId: c.id, payload: { sent, failed } });
  });
  return { sent, failed };
}

/* ---------- Statistiques ---------- */

export async function prospectStats(ctx: Ctx, days = 90) {
  requirePerm(ctx, "prospects.read");
  const since = new Date(Date.now() - days * 86400000);
  return read(ctx, async (tx) => {
    const byStatus = await tx.select({ status: prospects.status, n: count() }).from(prospects).where(isNull(prospects.deletedAt)).groupBy(prospects.status);
    const reasons = await tx
      .select({ reason: prospects.refusalReason, n: count() })
      .from(prospects)
      .where(and(eq(prospects.status, "refused"), isNull(prospects.deletedAt)))
      .groupBy(prospects.refusalReason)
      .orderBy(desc(count()));
    const [touches] = await tx
      .select({
        out: sql<number>`count(*) filter (where ${prospectTouches.direction} = 'out' and ${prospectTouches.status} = 'done' and ${prospectTouches.channel} <> 'note')::int`,
        replies: sql<number>`count(*) filter (where ${prospectTouches.direction} = 'in')::int`,
        meetings: sql<number>`count(*) filter (where ${prospectTouches.channel} = 'meeting')::int`,
      })
      .from(prospectTouches)
      .where(gte(prospectTouches.createdAt, since));
    const n = (s: string) => byStatus.find((b) => b.status === s)?.n ?? 0;
    const total = byStatus.reduce((a, b) => a + b.n, 0);
    const contacted = total - n("new");
    return {
      total,
      contacted,
      replied: n("replied") + n("meeting") + n("converted"),
      meetings: n("meeting") + n("converted"),
      converted: n("converted"),
      refused: n("refused"),
      unsubscribed: n("unsubscribed"),
      conversionRate: contacted ? Math.round((n("converted") / contacted) * 1000) / 10 : 0,
      reasons: reasons.map((r) => ({ reason: r.reason ?? "Non précisée", n: r.n })),
      period: { days, ...touches },
    };
  });
}

/* ---------- Opposition (lien public) ---------- */

export async function verifyUnsubscribe(token: string) {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [companyId, prospectId, sig] = parts;
  if (!z.uuid().safeParse(companyId).success || !z.uuid().safeParse(prospectId).success) return null;
  if (!verifySignature(`${companyId}.${prospectId}`, sig)) return null;
  const [row] = await withTenant(companyId, (tx) =>
    tx.select({ optedOutAt: prospects.optedOutAt }).from(prospects).innerJoin(companies, eq(companies.id, prospects.companyId)).where(eq(prospects.id, prospectId)),
  );
  const [co] = await withSystem((tx) => tx.select({ name: companies.name }).from(companies).where(eq(companies.id, companyId)));
  return row && co ? { companyId, prospectId, companyName: co.name, already: !!row.optedOutAt } : null;
}

export async function unsubscribe(token: string) {
  const v = await verifyUnsubscribe(token);
  if (!v) throw new AppError("Lien invalide", "invalid");
  await withTenant(v.companyId, async (tx) => {
    const [p] = await tx.select({ email: prospects.email }).from(prospects).where(eq(prospects.id, v.prospectId));
    if (p?.email) await stopContact(tx, v.companyId, "email", p.email, "Lien de désinscription");
    await tx.update(prospects).set({ status: "unsubscribed", optedOutAt: sql`coalesce(${prospects.optedOutAt}, now())`, nextActionAt: null, updatedAt: new Date() }).where(eq(prospects.id, v.prospectId));
    await tx.insert(prospectTouches).values({ companyId: v.companyId, prospectId: v.prospectId, channel: "email", direction: "in", subject: "Opposition à la prospection", body: "Demande reçue via le lien de désinscription." });
  });
  return v;
}

/** Purge RGPD (worker) : prospects sans contact ni mise à jour depuis 3 ans, hors clients convertis. */
export async function purgeStaleProspects() {
  const cutoff = new Date(Date.now() - 3 * 365 * 86400000);
  return withSystem((tx) =>
    tx
      .delete(prospects)
      .where(and(isNull(prospects.clientId), isNull(prospects.optedOutAt), lt(prospects.updatedAt, cutoff), or(isNull(prospects.lastContactAt), lt(prospects.lastContactAt, cutoff)))),
  );
}
