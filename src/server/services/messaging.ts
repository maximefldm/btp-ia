import "server-only";
import { publish } from "../lib/realtime";
import { z } from "zod";
import { and, desc, eq, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import type { Tx } from "../db";
import { channelMembers, channels, documents, memberships, messages, notifications, sites, users } from "../db/schema";
import { accessibleSiteIds, can, requirePerm, type Ctx } from "../permissions";
import { record } from "../events/record";
import { AppError, forbidden, notFound } from "../lib/errors";
import { mutate, parse, read, zId, zOptText } from "./_base";
import { geocode, unambiguous } from "../lib/geocode";
import { AUDIO_MIMES, uploadDocument, visibilityScope } from "./documents";

/**
 * Canaux :
 * - site : équipe interne du chantier ; subcontractors : équipe + sous-traitants ; client : équipe + client.
 * - internal : toute l'entreprise (hors clients et sous-traitants).
 * - direct / group : membres explicites.
 */
export const SITE_CHANNEL_KINDS = ["site", "subcontractors", "client"] as const;
type SiteKind = (typeof SITE_CHANNEL_KINDS)[number];

const isStaff = (ctx: Ctx) => ctx.role !== "client" && ctx.role !== "subcontractor";
export const siteKindsFor = (ctx: Ctx): SiteKind[] => (ctx.role === "client" ? ["client"] : ctx.role === "subcontractor" ? ["subcontractors"] : ["site", "subcontractors", "client"]);

async function visibleChannelFilter(tx: Tx, ctx: Ctx) {
  const siteIds = await accessibleSiteIds(tx, ctx, "messaging.read");
  const mine = tx.select({ id: channelMembers.channelId }).from(channelMembers).where(eq(channelMembers.membershipId, ctx.membershipId));
  return and(
    eq(channels.archived, false),
    or(
      and(inArray(channels.kind, siteKindsFor(ctx)), siteIds === null ? sql`${channels.siteId} is not null` : siteIds.length ? inArray(channels.siteId, siteIds) : sql`false`),
      isStaff(ctx) ? eq(channels.kind, "internal") : undefined,
      and(inArray(channels.kind, ["direct", "group"]), inArray(channels.id, mine)),
    ),
  );
}

async function loadChannel(tx: Tx, ctx: Ctx, id: string) {
  const [c] = await tx.select().from(channels).where(and(eq(channels.id, id), await visibleChannelFilter(tx, ctx)));
  if (!c) throw notFound("Conversation");
  return c;
}

export async function listChannels(ctx: Ctx) {
  requirePerm(ctx, "messaging.read");
  return read(ctx, async (tx) => {
    const lastAt = sql<Date | null>`(select max(m.created_at) from ${messages} m where m.channel_id = ${channels.id} and m.deleted_at is null)`;
    const rows = await tx
      .select({
        channel: channels,
        siteName: sites.name,
        lastAt,
        lastBody: sql<string | null>`(select m.body from ${messages} m where m.channel_id = ${channels.id} and m.deleted_at is null order by m.created_at desc limit 1)`,
        unread: sql<number>`(select count(*)::int from ${messages} m where m.channel_id = ${channels.id} and m.deleted_at is null
          and (m.author_membership_id is null or m.author_membership_id <> ${ctx.membershipId})
          and m.created_at > coalesce((select cm.last_read_at from ${channelMembers} cm where cm.channel_id = ${channels.id} and cm.membership_id = ${ctx.membershipId}), 'epoch'::timestamptz))`,
      })
      .from(channels)
      .leftJoin(sites, eq(sites.id, channels.siteId))
      .where(await visibleChannelFilter(tx, ctx))
      .orderBy(sql`${lastAt} desc nulls last`, desc(channels.createdAt))
      .limit(300);
    // Nom affiché d'une conversation directe : l'autre personne.
    const directIds = rows.filter((r) => r.channel.kind === "direct").map((r) => r.channel.id);
    const others = directIds.length
      ? await tx
          .select({ channelId: channelMembers.channelId, name: users.name })
          .from(channelMembers)
          .innerJoin(memberships, eq(memberships.id, channelMembers.membershipId))
          .innerJoin(users, eq(users.id, memberships.userId))
          .where(and(inArray(channelMembers.channelId, directIds), ne(channelMembers.membershipId, ctx.membershipId)))
      : [];
    return rows.map((r) => ({ ...r, title: channelTitle(r.channel, r.siteName, others.find((o) => o.channelId === r.channel.id)?.name) }));
  });
}

export function channelTitle(c: { kind: string; name: string | null }, siteName?: string | null, other?: string | null) {
  if (c.kind === "direct") return other ?? "Conversation";
  if (c.kind === "site") return `${siteName ?? c.name} · équipe`;
  if (c.kind === "subcontractors") return `${siteName ?? c.name} · sous-traitants`;
  if (c.kind === "client") return `${siteName ?? c.name} · client`;
  if (c.kind === "internal") return c.name ?? "Toute l'entreprise";
  return c.name ?? "Groupe";
}

/** Recherche dans les conversations visibles par l'utilisateur (50 derniers résultats). */
export async function searchMessages(ctx: Ctx, q: string) {
  requirePerm(ctx, "messaging.read");
  const term = q.trim().slice(0, 100);
  if (term.length < 2) return [];
  return read(ctx, async (tx) =>
    tx
      .select({ id: messages.id, body: messages.body, createdAt: messages.createdAt, channelId: channels.id, channelName: channels.name, channelKind: channels.kind, siteName: sites.name, authorName: users.name })
      .from(messages)
      .innerJoin(channels, eq(channels.id, messages.channelId))
      .leftJoin(sites, eq(sites.id, channels.siteId))
      .leftJoin(memberships, eq(memberships.id, messages.authorMembershipId))
      .leftJoin(users, eq(users.id, memberships.userId))
      .where(and(isNull(messages.deletedAt), await visibleChannelFilter(tx, ctx), or(sql`to_tsvector('french', ${messages.body}) @@ plainto_tsquery('french', ${term})`, sql`${messages.body} ilike ${`%${term.replace(/[%_\\]/g, (c) => `\\${c}`)}%`}`)))
      .orderBy(desc(messages.createdAt))
      .limit(50),
  );
}

export async function unreadTotal(ctx: Ctx) {
  if (!can(ctx, "messaging.read")) return 0;
  const rows = await listChannels(ctx);
  return rows.reduce((n, r) => n + r.unread, 0);
}

/** Messages d'une conversation (les plus récents d'abord en base, renvoyés dans l'ordre chronologique) et marquage comme lus. */
export async function getConversation(ctx: Ctx, channelId: string, opts: { before?: Date; limit?: number } = {}) {
  requirePerm(ctx, "messaging.read");
  return mutate(ctx, async (tx) => {
    const channel = await loadChannel(tx, ctx, channelId);
    const rows = await tx
      .select({ message: messages, authorName: users.name })
      .from(messages)
      .leftJoin(memberships, eq(memberships.id, messages.authorMembershipId))
      .leftJoin(users, eq(users.id, memberships.userId))
      .where(and(eq(messages.channelId, channelId), isNull(messages.deletedAt), opts.before ? lt(messages.createdAt, opts.before) : undefined))
      .orderBy(desc(messages.createdAt))
      .limit(Math.min(opts.limit ?? 80, 200));
    await tx
      .insert(channelMembers)
      .values({ companyId: ctx.companyId, channelId, membershipId: ctx.membershipId, lastReadAt: new Date() })
      .onConflictDoUpdate({ target: [channelMembers.channelId, channelMembers.membershipId], set: { lastReadAt: new Date() } });
    const siteName = channel.siteId ? (await tx.select({ name: sites.name }).from(sites).where(eq(sites.id, channel.siteId)))[0]?.name : null;
    return { channel, siteName, messages: rows.reverse() };
  });
}

export const messageInput = z.object({
  channelId: zId,
  body: z.string().trim().max(8000).default(""),
  documentIds: z.array(zId).max(10).default([]),
  clientMutationId: z.string().max(80).nullish(),
});

const WORDS = ["rue", "avenue", "av\\.?", "boulevard", "bd", "chemin", "impasse", "all[ée]e", "place", "route", "quai", "cours", "square", "voie", "lotissement", "r[ée]sidence", "chauss[ée]e", "passage", "faubourg", "hameau", "lieu-dit"];
const STREET = WORDS.map((w) => `[${w[0].toUpperCase()}${w[0]}]${w.slice(1)}`).join("|");
const HEAD = `\\b\\d{1,4}(?:\\s?(?:bis|ter))?,?\\s+(?:${STREET})\\s+`;
const CITY = "[A-ZÀ-Ý][A-Za-zÀ-ÿ'’]*(?:[ -](?:(?:sur|sous|en|le|la|les|de|du|des)(?![A-Za-zÀ-ÿ])|[A-ZÀ-Ý][A-Za-zÀ-ÿ'’]*))*";
// Avec code postal et ville, sinon jusqu'à la ponctuation.
const ADDRESS_RE = new RegExp(`${HEAD}[^,\\n.;!?]{2,60}?,?\\s*\\d{5}\\s+${CITY}|${HEAD}[^,\\n.;!?]{2,60}?(?=[,.;!?\\n]|$)`, "g");

/** Adresses postales repérées dans un texte (3 au plus). */
export function detectAddresses(text: string) {
  return [...new Set((text.match(ADDRESS_RE) ?? []).map((a) => a.trim()))].slice(0, 3);
}

/** Géocode les adresses : lien direct seulement si l'adresse est sans ambiguïté, sinon candidats à vérifier. */
async function locate(text: string) {
  const found = detectAddresses(text);
  return Promise.all(
    found.map(async (t) => {
      const res = (await geocode(t, 3)).filter((r) => r.score >= 0.45);
      const sure = unambiguous(res);
      if (sure) return { text: t, label: sure.label, lat: sure.latitude, lon: sure.longitude };
      return res.length ? { text: t, candidates: res.map((r) => r.label) } : null;
    }),
  ).then((l) => l.filter((x): x is NonNullable<typeof x> => x !== null));
}

export async function postMessage(ctx: Ctx, input: z.input<typeof messageInput>) {
  requirePerm(ctx, "messaging.write");
  const d = parse(messageInput, input);
  if (!d.body && !d.documentIds.length) throw new AppError("Message vide", "invalid");
  const places = d.body ? await locate(d.body) : [];
  return mutate(ctx, async (tx) => {
    const channel = await loadChannel(tx, ctx, d.channelId);
    if (d.clientMutationId) {
      const [dup] = await tx.select().from(messages).where(eq(messages.clientMutationId, d.clientMutationId));
      if (dup) return dup; // renvoi hors ligne : idempotent
    }
    // Pièces jointes : documents existants du même chantier, visibles par l'auteur.
    let attachments: { documentId: string; name: string; mimeType: string }[] = [];
    if (d.documentIds.length) {
      const docs = await tx.select().from(documents).where(and(inArray(documents.id, d.documentIds), isNull(documents.deletedAt), visibilityScope(ctx)));
      if (docs.length !== d.documentIds.length || docs.some((x) => x.siteId !== channel.siteId)) throw forbidden("Pièce jointe invalide pour cette conversation");
      attachments = docs.map((x) => ({ documentId: x.id, name: x.name, mimeType: x.mimeType }));
    }
    const [m] = await tx
      .insert(messages)
      .values({ companyId: ctx.companyId, channelId: channel.id, authorMembershipId: ctx.membershipId, authorKind: ctx.actor === "ai" ? "ai" : "user", body: d.body, attachments, places, clientMutationId: d.clientMutationId ?? null })
      .returning();
    await tx
      .insert(channelMembers)
      .values({ companyId: ctx.companyId, channelId: channel.id, membershipId: ctx.membershipId, lastReadAt: new Date() })
      .onConflictDoUpdate({ target: [channelMembers.channelId, channelMembers.membershipId], set: { lastReadAt: new Date() } });
    await tx.update(channels).set({ updatedAt: new Date() }).where(eq(channels.id, channel.id));
    await publish(tx, { c: ctx.companyId, k: "message", ch: channel.id });
    await record(tx, ctx, { type: "message.posted", entityType: "message", entityId: m.id, payload: { channelId: channel.id, kind: channel.kind, siteId: channel.siteId, preview: d.body.slice(0, 140) }, audit: false });
    return m;
  });
}

/** Un auteur peut retirer son message ; le contenu est effacé, la trace reste. */
export async function deleteMessage(ctx: Ctx, id: string) {
  return mutate(ctx, async (tx) => {
    const [m] = await tx.select().from(messages).where(eq(messages.id, id));
    if (!m || m.deletedAt) throw notFound("Message");
    if (m.authorMembershipId !== ctx.membershipId && ctx.role !== "owner" && ctx.role !== "admin") throw forbidden("Vous ne pouvez retirer que vos messages");
    await loadChannel(tx, ctx, m.channelId);
    await tx.update(messages).set({ deletedAt: new Date(), body: "", attachments: [] }).where(eq(messages.id, id));
    await tx.delete(notifications).where(eq(notifications.link, `/messages/${m.channelId}#${id}`));
    await publish(tx, { c: ctx.companyId, k: "message", ch: m.channelId });
    await record(tx, ctx, { type: "message.deleted", entityType: "message", entityId: id, payload: { channelId: m.channelId } });
    return { ok: true, channelId: m.channelId };
  });
}

/** Ouvre (ou crée) le canal d'un chantier pour un public donné. */
export async function ensureSiteChannel(ctx: Ctx, siteId: string, kind: SiteKind) {
  requirePerm(ctx, "messaging.read");
  if (!siteKindsFor(ctx).includes(kind)) throw forbidden();
  return mutate(ctx, async (tx) => {
    const ids = await accessibleSiteIds(tx, ctx, "messaging.read");
    if (ids && !ids.includes(siteId)) throw forbidden("Ce chantier ne vous est pas accessible");
    const [existing] = await tx.select().from(channels).where(and(eq(channels.siteId, siteId), eq(channels.kind, kind)));
    if (existing) return existing;
    const [site] = await tx.select({ name: sites.name }).from(sites).where(eq(sites.id, siteId));
    if (!site) throw notFound("Chantier");
    const [c] = await tx.insert(channels).values({ companyId: ctx.companyId, kind, name: site.name, siteId, createdBy: ctx.userId }).returning();
    await record(tx, ctx, { type: "channel.created", entityType: "channel", entityId: c.id, payload: { kind, siteId } });
    return c;
  });
}

/** Conversation directe avec une personne, créée au premier message. */
async function directChannel(tx: Tx, ctx: Ctx, other: string) {
  const [found] = await tx.execute<{ id: string }>(sql`
    select c.id from ${channels} c
    where c.kind = 'direct' and c.company_id = ${ctx.companyId}
      and (select count(*) from ${channelMembers} m where m.channel_id = c.id) = 2
      and exists (select 1 from ${channelMembers} m where m.channel_id = c.id and m.membership_id = ${ctx.membershipId})
      and exists (select 1 from ${channelMembers} m where m.channel_id = c.id and m.membership_id = ${other})
    limit 1`).then((r) => r.rows);
  if (found) return found.id;
  const [c] = await tx.insert(channels).values({ companyId: ctx.companyId, kind: "direct", createdBy: ctx.userId }).returning();
  await tx.insert(channelMembers).values([ctx.membershipId, other].map((membershipId) => ({ companyId: ctx.companyId, channelId: c.id, membershipId })));
  await record(tx, ctx, { type: "channel.created", entityType: "channel", entityId: c.id, payload: { kind: "direct", members: 2 } });
  return c.id;
}

const LEADERS = ["owner", "admin", "site_manager"];
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Personnes à qui l'utilisateur peut écrire directement. Un ouvrier écrit à ses responsables sans avoir le droit
 * de créer des conversations ; les sous-traitants et les clients passent par la conversation du chantier.
 */
export async function listRecipients(ctx: Ctx) {
  requirePerm(ctx, "messaging.write");
  if (!isStaff(ctx)) return [];
  const rows = await read(ctx, (tx) =>
    tx
      .select({ membershipId: memberships.id, name: users.name, role: memberships.role })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(and(eq(memberships.companyId, ctx.companyId), eq(memberships.status, "active"), ne(memberships.id, ctx.membershipId), inArray(memberships.role, ["owner", "admin", "site_manager", "worker"])))
      .orderBy(users.name),
  );
  const open = can(ctx, "messaging.channels");
  return rows.filter((r) => open || LEADERS.includes(r.role)).sort((a, b) => Number(b.role === "owner") - Number(a.role === "owner"));
}

/** Message à une personne, désignée par « patron », son nom ou son identifiant. Dans le doute, rien ne part. */
export async function sendDirectMessage(ctx: Ctx, input: { to: string; body: string }) {
  const d = parse(z.object({ to: z.string().trim().min(1).max(120), body: z.string().trim().min(1).max(4000) }), input);
  if (!isStaff(ctx)) throw forbidden("Écrivez dans la conversation du chantier");
  const people = await listRecipients(ctx);
  const wanted = plain(d.to).replace(/^(le|la|au|a|mon|ma) /, "");
  const words = wanted.split(" ");
  const boss = ["patron", "patronne", "chef", "boss"].includes(wanted);
  const exact = people.filter((p) => p.membershipId === d.to || plain(p.name) === wanted);
  const hits = boss ? people.filter((p) => p.role === "owner") : exact.length ? exact : people.filter((p) => words.every((w) => plain(p.name).split(" ").includes(w)));
  if (hits.length !== 1) {
    const names = (hits.length ? hits : people).slice(0, 15).map((p) => p.name).join(", ");
    throw new AppError(hits.length ? `Plusieurs personnes possibles : ${names}. Précisez laquelle` : `Personne ne correspond à « ${d.to} »${names ? `. Vous pouvez écrire à : ${names}` : ""}`, "invalid");
  }
  const channelId = await mutate(ctx, (tx) => directChannel(tx, ctx, hits[0].membershipId));
  const m = await postMessage(ctx, { channelId, body: d.body });
  return { messageId: m.id, to: hits[0].name, url: `/messages/${channelId}` };
}

/** Conversation directe (réutilisée si elle existe) ou groupe, entre personnes de l'entreprise. */
export async function createConversation(ctx: Ctx, input: unknown) {
  requirePerm(ctx, "messaging.channels");
  if (!isStaff(ctx)) throw forbidden();
  const d = parse(z.object({ membershipIds: z.array(zId).min(1).max(50), name: zOptText(120) }), input);
  const others = [...new Set(d.membershipIds.filter((id) => id !== ctx.membershipId))];
  if (!others.length) throw new AppError("Choisissez au moins une personne", "invalid");
  return mutate(ctx, async (tx) => {
    const valid = await tx.select({ id: memberships.id }).from(memberships).where(and(eq(memberships.companyId, ctx.companyId), eq(memberships.status, "active"), inArray(memberships.id, others)));
    if (valid.length !== others.length) throw new AppError("Personne inconnue dans l'entreprise", "invalid");
    const kind = others.length === 1 && !d.name ? "direct" : "group";
    if (kind === "direct") return { id: await directChannel(tx, ctx, others[0]) };
    const [c] = await tx.insert(channels).values({ companyId: ctx.companyId, kind, name: d.name, createdBy: ctx.userId }).returning();
    await tx.insert(channelMembers).values([ctx.membershipId, ...others].map((membershipId) => ({ companyId: ctx.companyId, channelId: c.id, membershipId })));
    await record(tx, ctx, { type: "channel.created", entityType: "channel", entityId: c.id, payload: { kind, members: others.length + 1 } });
    return { id: c.id };
  });
}

/** Personnes joignables pour une nouvelle conversation. */
export async function listColleagues(ctx: Ctx) {
  requirePerm(ctx, "messaging.channels");
  return read(ctx, (tx) =>
    tx
      .select({ membershipId: memberships.id, name: users.name, role: memberships.role })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(and(eq(memberships.companyId, ctx.companyId), eq(memberships.status, "active"), ne(memberships.id, ctx.membershipId), inArray(memberships.role, ["owner", "admin", "site_manager", "worker"])))
      .orderBy(users.name),
  );
}

/**
 * Message vocal : l'enregistrement devient un document du chantier (visibilité alignée sur le canal)
 * puis une pièce jointe du message. Réservé aux canaux de chantier, pour que tous les membres puissent l'écouter.
 */
export async function postVoiceMessage(ctx: Ctx, channelId: string, file: { name: string; bytes: Uint8Array }, clientMutationId?: string | null) {
  requirePerm(ctx, "messaging.write");
  const channel = await read(ctx, (tx) => loadChannel(tx, ctx, channelId));
  if (!channel.siteId) throw new AppError("Les messages vocaux sont disponibles dans les conversations de chantier");
  const doc = await uploadDocument(ctx, { siteId: channel.siteId, kind: "file", visibility: channel.kind === "client" ? "client" : channel.kind === "subcontractors" ? "shared" : "internal", description: "Message vocal" }, file);
  if (!AUDIO_MIMES.has(doc.mimeType)) throw new AppError("Enregistrement audio non reconnu");
  return postMessage(ctx, { channelId, body: "", documentIds: [doc.id], clientMutationId });
}
