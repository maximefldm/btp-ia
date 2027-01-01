import "server-only";
import { publish } from "../lib/realtime";
import { z } from "zod";
import { and, desc, eq, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import type { Tx } from "../db";
import { channelMembers, channels, documents, memberships, messages, notifications, sites, users } from "../db/schema";
import { accessibleSiteIds, assertSiteAccess, can, requirePerm, type Ctx } from "../permissions";
import type { Role } from "../permissions/catalog";
import { record } from "../events/record";
import { AppError, forbidden, notFound } from "../lib/errors";
import { mutate, parse, read, zId, zOptText, zText } from "./_base";
import { geocode, unambiguous } from "../lib/geocode";
import { CHAT, storeDocument, type FileInput, AUDIO_MIMES, moneyScope, visibilityScope } from "./documents";
import { VOICE_BARS, VOICE_MAX_SECONDS, isEmoji, summary, type MessageAttachment, type MessageView } from "@/lib/messages";

/**
 * Canaux :
 * - site : équipe interne du chantier ; subcontractors : équipe + sous-traitants ; client : équipe + client.
 * - internal : toute l'entreprise (hors clients et sous-traitants).
 * - topic : conversation à thème, ouverte aux rôles choisis par un responsable (audience), sur un chantier ou toute l'entreprise.
 * - direct / group : membres explicites.
 * Tout canal ouvert par rôle peut être restreint (audience) ou mis en lecture seule par un responsable.
 */
export const SITE_CHANNEL_KINDS = ["site", "subcontractors", "client"] as const;
type SiteKind = (typeof SITE_CHANNEL_KINDS)[number];

const isStaff = (ctx: Ctx) => ctx.role !== "client" && ctx.role !== "subcontractor";
export const siteKindsFor = (ctx: Ctx): SiteKind[] => (ctx.role === "client" ? ["client"] : ctx.role === "subcontractor" ? ["subcontractors"] : ["site", "subcontractors", "client"]);

const RULED_KINDS = ["site", "subcontractors", "client", "internal", "topic"];
/** Rôles admis dans un canal : vide = règle normale du canal. Le patron et l'administrateur voient tout. */
export const audienceFilter = (ctx: Ctx) =>
  ctx.role === "owner" || ctx.role === "admin" ? undefined : or(eq(channels.audience, []), sql`${channels.audience} @> ${JSON.stringify([ctx.role])}::jsonb`);

async function visibleChannelFilter(tx: Tx, ctx: Ctx) {
  const siteIds = await accessibleSiteIds(tx, ctx, "messaging.read");
  const mine = tx.select({ id: channelMembers.channelId }).from(channelMembers).where(eq(channelMembers.membershipId, ctx.membershipId));
  return and(
    eq(channels.archived, false),
    or(
      // Jamais ouvert à un client : il a sa propre conversation de chantier.
      ctx.role === "client" ? undefined : and(eq(channels.kind, "topic"), audienceFilter(ctx), siteIds === null ? undefined : or(isNull(channels.siteId), siteIds.length ? inArray(channels.siteId, siteIds) : sql`false`)),
      and(audienceFilter(ctx), inArray(channels.kind, siteKindsFor(ctx)), siteIds === null ? sql`${channels.siteId} is not null` : siteIds.length ? inArray(channels.siteId, siteIds) : sql`false`),
      isStaff(ctx) ? and(eq(channels.kind, "internal"), audienceFilter(ctx)) : undefined,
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
    // Dernier message de chaque conversation, avec son auteur : une seule lecture de l'index par conversation.
    const last = tx
      .select({ lastAt: messages.createdAt, lastBody: messages.body, lastAttachments: messages.attachments, lastAuthorId: messages.authorMembershipId, lastAuthor: users.name })
      .from(messages)
      .leftJoin(memberships, eq(memberships.id, messages.authorMembershipId))
      .leftJoin(users, eq(users.id, memberships.userId))
      .where(and(eq(messages.channelId, channels.id), isNull(messages.deletedAt)))
      .orderBy(desc(messages.createdAt))
      .limit(1)
      .as("last");
    const rows = await tx
      .select({
        channel: channels,
        siteName: sites.name,
        lastAt: last.lastAt,
        lastBody: last.lastBody,
        lastAttachments: last.lastAttachments,
        lastAuthorId: last.lastAuthorId,
        lastAuthor: last.lastAuthor,
        unread: sql<number>`(select count(*)::int from ${messages} m where m.channel_id = ${channels.id} and m.deleted_at is null
          and (m.author_membership_id is null or m.author_membership_id <> ${ctx.membershipId})
          and m.created_at > coalesce((select cm.last_read_at from ${channelMembers} cm where cm.channel_id = ${channels.id} and cm.membership_id = ${ctx.membershipId}), 'epoch'::timestamptz))`,
      })
      .from(channels)
      .leftJoin(sites, eq(sites.id, channels.siteId))
      .leftJoinLateral(last, sql`true`)
      .where(await visibleChannelFilter(tx, ctx))
      .orderBy(sql`${last.lastAt} desc nulls last`, desc(channels.createdAt))
      .limit(300);
    // Nom affiché d'une conversation directe : l'autre personne.
    const directIds = rows.filter((r) => r.channel.kind === "direct").map((r) => r.channel.id);
    const others = directIds.length
      ? await tx
          .select({ channelId: channelMembers.channelId, name: users.name, membershipId: memberships.id })
          .from(channelMembers)
          .innerJoin(memberships, eq(memberships.id, channelMembers.membershipId))
          .innerJoin(users, eq(users.id, memberships.userId))
          .where(and(inArray(channelMembers.channelId, directIds), ne(channelMembers.membershipId, ctx.membershipId)))
      : [];
    return rows.map((r) => {
      const other = others.find((o) => o.channelId === r.channel.id);
      return { ...r, otherId: other?.membershipId ?? null, title: channelTitle(r.channel, r.siteName, other?.name) };
    });
  });
}

export function channelTitle(c: { kind: string; name: string | null }, siteName?: string | null, other?: string | null) {
  if (c.kind === "direct") return other ?? "Conversation";
  if (c.kind === "site") return `${siteName ?? c.name} · équipe`;
  if (c.kind === "subcontractors") return `${siteName ?? c.name} · sous-traitants`;
  if (c.kind === "client") return `${siteName ?? c.name} · client`;
  if (c.kind === "topic") return siteName ? `${siteName} · ${c.name}` : (c.name ?? "Conversation");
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
export async function getConversation(ctx: Ctx, channelId: string, opts: { before?: Date; limit?: number; quiet?: boolean } = {}) {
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
    const [me] = await tx.select({ lastReadAt: channelMembers.lastReadAt }).from(channelMembers).where(and(eq(channelMembers.channelId, channelId), eq(channelMembers.membershipId, ctx.membershipId)));
    // Page gardée d'avance pour le hors ligne : personne ne l'a lue.
    if (!opts.quiet) await tx
      .insert(channelMembers)
      .values({ companyId: ctx.companyId, channelId, membershipId: ctx.membershipId, lastReadAt: new Date() })
      .onConflictDoUpdate({ target: [channelMembers.channelId, channelMembers.membershipId], set: { lastReadAt: new Date() } });
    // Première lecture de messages reçus : l'auteur voit « vu » sans attendre. Rien si tout était déjà lu, sinon les écrans se relanceraient entre eux.
    const seenAt = me?.lastReadAt;
    if (!opts.quiet && rows.some((r) => r.message.authorMembershipId !== ctx.membershipId && (!seenAt || r.message.createdAt > seenAt))) await publish(tx, { c: ctx.companyId, k: "message", ch: channelId });
    const siteName = channel.siteId ? (await tx.select({ name: sites.name }).from(sites).where(eq(sites.id, channel.siteId)))[0]?.name : null;
    return { channel, siteName, messages: rows.reverse(), readBefore: me?.lastReadAt ?? null };
  });
}

const authorOf = (kind: string, name: string | null) => (kind === "ai" ? `Assistant${name ? ` pour ${name}` : ""}` : kind === "system" ? "BTP IA" : (name ?? "Ancien membre"));

/** La conversation telle que l'écran l'affiche : réponses citées, réactions, et qui a vu quoi. */
export async function conversationView(ctx: Ctx, channelId: string, opts: { before?: Date; quiet?: boolean } = {}) {
  const conv = await getConversation(ctx, channelId, { ...opts, limit: PAGE });
  const rows = conv.messages.map((r) => r.message);
  const extra = await read(ctx, async (tx) => {
    const ids = [...new Set(rows.flatMap((m) => (m.replyToId ? [m.replyToId] : [])))];
    const people = [...new Set(rows.flatMap((m) => Object.keys(m.reactions)))];
    // L'une après l'autre : une transaction n'a qu'une connexion.
    const quotes = ids.length
      ? await tx.select({ id: messages.id, body: messages.body, attachments: messages.attachments, kind: messages.authorKind, who: messages.authorMembershipId, deletedAt: messages.deletedAt, name: users.name }).from(messages)
          .leftJoin(memberships, eq(memberships.id, messages.authorMembershipId)).leftJoin(users, eq(users.id, memberships.userId))
          .where(and(eq(messages.channelId, channelId), inArray(messages.id, ids)))
      : [];
    const reactors = people.length ? await tx.select({ id: memberships.id, name: users.name }).from(memberships).innerJoin(users, eq(users.id, memberships.userId)).where(inArray(memberships.id, people)) : [];
    const readers = await tx.select({ name: users.name, at: channelMembers.lastReadAt }).from(channelMembers).innerJoin(memberships, eq(memberships.id, channelMembers.membershipId)).innerJoin(users, eq(users.id, memberships.userId))
      .where(and(eq(channelMembers.channelId, channelId), ne(channelMembers.membershipId, ctx.membershipId), eq(memberships.status, "active")));
    return { quotes, reactors: new Map(reactors.map((p) => [p.id, p.name])), readers };
  });
  // Conversation ouverte par rôle : on ne connaît que ceux qui l'ont déjà ouverte, donc jamais « vu par tous ».
  const listed = conv.channel.kind === "direct" || conv.channel.kind === "group";
  const views = conv.messages.map(({ message: m, authorName }): MessageView => {
    const mine = m.authorMembershipId === ctx.membershipId;
    const seen = mine ? extra.readers.filter((p) => p.at && p.at >= m.createdAt).map((p) => p.name) : [];
    const q = m.replyToId ? extra.quotes.find((x) => x.id === m.replyToId) : undefined;
    return {
      id: m.id,
      cmid: mine ? m.clientMutationId : null,
      mine,
      kind: m.authorKind as MessageView["kind"],
      author: authorOf(m.authorKind, authorName),
      who: m.authorMembershipId,
      body: m.body,
      attachments: m.attachments,
      places: m.places,
      at: m.createdAt.toISOString(),
      reply: q ? { id: q.id, author: q.who === ctx.membershipId ? "Vous" : authorOf(q.kind, q.name), who: q.who, text: q.deletedAt ? "Message retiré" : summary(q).slice(0, 200) } : null,
      reactions: [...new Set(Object.values(m.reactions))].sort().flatMap((emoji) => {
        const who = Object.entries(m.reactions).filter(([, e]) => e === emoji).map(([id]) => id);
        return who.length ? [{ emoji, mine: who.includes(ctx.membershipId), names: who.map((id) => (id === ctx.membershipId ? "Vous" : (extra.reactors.get(id) ?? "Ancien membre"))) }] : [];
      }),
      seen: !seen.length ? "none" : listed && seen.length === extra.readers.length ? "all" : "some",
      // Un client ou un sous-traitant sait que c'est vu, pas par quel salarié.
      seenBy: isStaff(ctx) ? seen : [],
    };
  });
  return { ...conv, messages: views, more: rows.length === PAGE };
}
const PAGE = 80;

/** Réagir à un message ; la même réaction une seconde fois la retire. */
export async function reactToMessage(ctx: Ctx, input: unknown) {
  requirePerm(ctx, "messaging.write");
  const d = parse(z.object({ id: zId, emoji: z.string().refine(isEmoji, "Emoji inconnu") }), input);
  return mutate(ctx, async (tx) => {
    const [m] = await tx.select({ channelId: messages.channelId }).from(messages).where(and(eq(messages.id, d.id), isNull(messages.deletedAt)));
    if (!m) throw notFound("Message");
    await loadChannel(tx, ctx, m.channelId);
    // Écrit sur la valeur en base, pas sur une copie : deux réactions au même instant ne s'effacent pas.
    await tx.update(messages).set({
      reactions: sql`case when ${messages.reactions} ->> ${ctx.membershipId}::text = ${d.emoji}::text then ${messages.reactions} - ${ctx.membershipId}::text else ${messages.reactions} || jsonb_build_object(${ctx.membershipId}::text, ${d.emoji}::text) end`,
    }).where(eq(messages.id, d.id));
    await publish(tx, { c: ctx.companyId, k: "message", ch: m.channelId });
  });
}

export const messageInput = z.object({
  channelId: zId,
  body: z.string().trim().max(8000).default(""),
  documentIds: z.array(zId).max(10).default([]),
  clientMutationId: z.string().max(80).nullish(),
  replyToId: zId.nullish(),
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

export async function postMessage(ctx: Ctx, input: z.input<typeof messageInput>, voice?: Pick<MessageAttachment, "seconds" | "peaks">) {
  requirePerm(ctx, "messaging.write");
  const d = parse(messageInput, input);
  if (!d.body && !d.documentIds.length) throw new AppError("Message vide", "invalid");
  const places = d.body ? await locate(d.body) : [];
  return mutate(ctx, async (tx) => {
    const channel = await loadChannel(tx, ctx, d.channelId);
    if (!canPost(ctx, channel)) throw forbidden("Seuls les responsables écrivent dans cette conversation");
    if (d.clientMutationId) {
      const [dup] = await tx.select().from(messages).where(eq(messages.clientMutationId, d.clientMutationId));
      if (dup) return dup; // renvoi hors ligne : idempotent
    }
    // Pièces jointes : documents existants du même chantier, visibles par l'auteur.
    let attachments: MessageAttachment[] = [];
    if (d.documentIds.length) {
      // Hors chantier, joindre un fichier l'ouvre aux membres : on ne joint que ses propres envois.
      const docs = await tx.select().from(documents).where(and(inArray(documents.id, d.documentIds), isNull(documents.deletedAt), channel.siteId ? and(visibilityScope(ctx), await moneyScope(tx, ctx)) : and(eq(documents.visibility, CHAT), eq(documents.uploadedBy, ctx.userId))));
      if (docs.length !== d.documentIds.length || docs.some((x) => x.siteId !== channel.siteId)) throw forbidden("Pièce jointe invalide pour cette conversation");
      attachments = d.documentIds.map((id) => docs.find((x) => x.id === id)!).map((x) => ({ documentId: x.id, name: x.name, mimeType: x.mimeType, ...voice }));
    }
    if (d.replyToId) {
      const [quoted] = await tx.select({ id: messages.id }).from(messages).where(and(eq(messages.id, d.replyToId), eq(messages.channelId, channel.id)));
      if (!quoted) throw notFound("Message cité");
    }
    const [m] = await tx
      .insert(messages)
      .values({ companyId: ctx.companyId, channelId: channel.id, authorMembershipId: ctx.membershipId, authorKind: ctx.actor === "ai" ? "ai" : "user", body: d.body, attachments, places, replyToId: d.replyToId ?? null, clientMutationId: d.clientMutationId ?? null })
      .returning();
    await tx
      .insert(channelMembers)
      .values({ companyId: ctx.companyId, channelId: channel.id, membershipId: ctx.membershipId, lastReadAt: new Date() })
      .onConflictDoUpdate({ target: [channelMembers.channelId, channelMembers.membershipId], set: { lastReadAt: new Date() } });
    await tx.update(channels).set({ updatedAt: new Date() }).where(eq(channels.id, channel.id));
    await publish(tx, { c: ctx.companyId, k: "message", ch: channel.id });
    await record(tx, ctx, { type: "message.posted", entityType: "message", entityId: m.id, payload: { channelId: channel.id, kind: channel.kind, name: channel.name, siteId: channel.siteId, preview: summary({ body: d.body, attachments }).slice(0, 140) }, audit: false });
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
    await tx.update(messages).set({ deletedAt: new Date(), body: "", attachments: [], places: [], reactions: {} }).where(eq(messages.id, id));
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

const LEADERS = ["owner", "admin", "site_manager", "office"];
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
      .where(and(eq(memberships.companyId, ctx.companyId), eq(memberships.status, "active"), ne(memberships.id, ctx.membershipId), inArray(memberships.role, ["owner", "admin", "site_manager", "worker", "office"])))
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

/** Personnes qu'on peut réunir dans un groupe : l'entreprise et ses sous-traitants, jamais un client. */
const GROUP_ROLES = ["owner", "admin", "office", "site_manager", "worker", "subcontractor"] as const satisfies Role[];
async function assertMembers(tx: Tx, ctx: Ctx, ids: string[]) {
  const valid = await tx.select({ id: memberships.id }).from(memberships).where(and(eq(memberships.companyId, ctx.companyId), eq(memberships.status, "active"), inArray(memberships.role, GROUP_ROLES), inArray(memberships.id, ids)));
  if (valid.length !== ids.length) throw new AppError("Personne inconnue dans l'entreprise", "invalid");
}

/** Conversation directe (réutilisée si elle existe) ou groupe, entre personnes de l'entreprise. */
export async function createConversation(ctx: Ctx, input: unknown) {
  requirePerm(ctx, "messaging.channels");
  if (!isStaff(ctx)) throw forbidden();
  const d = parse(z.object({ membershipIds: z.array(zId).min(1).max(50), name: zOptText(120) }), input);
  const others = [...new Set(d.membershipIds.filter((id) => id !== ctx.membershipId))];
  if (!others.length) throw new AppError("Choisissez au moins une personne", "invalid");
  return mutate(ctx, async (tx) => {
    await assertMembers(tx, ctx, others);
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
      .where(and(eq(memberships.companyId, ctx.companyId), eq(memberships.status, "active"), ne(memberships.id, ctx.membershipId), inArray(memberships.role, GROUP_ROLES)))
      .orderBy(users.name),
  );
}

/** Un fichier envoyé dans une conversation doit pouvoir être ouvert par ceux qui la lisent. */
export const fileVisibility = (c: { kind: string; audience: string[] }) => (c.kind === "client" ? ("client" as const) : c.kind === "subcontractors" || (c.kind === "topic" && c.audience.includes("subcontractor")) ? ("shared" as const) : ("internal" as const));

/** Message vocal : même chemin qu'un fichier, donc écoutable par ceux qui lisent la conversation, et par eux seuls hors chantier. */
export async function postVoiceMessage(ctx: Ctx, input: unknown, file: FileInput) {
  const d = parse(z.object({ channelId: zId, clientMutationId: z.string().max(80).nullish(), replyToId: zId.nullish(), seconds: z.number().min(0).max(VOICE_MAX_SECONDS + 5), peaks: z.array(z.number().int().min(0).max(100)).max(VOICE_BARS) }), input);
  return postFiles(ctx, { channelId: d.channelId, clientMutationId: d.clientMutationId, replyToId: d.replyToId }, [file], { seconds: d.seconds, peaks: d.peaks });
}

/** Photos et documents envoyés dans une conversation. Sur un chantier, ils rejoignent aussi son dossier. */
export async function postFiles(ctx: Ctx, input: unknown, files: FileInput[], voice?: Pick<MessageAttachment, "seconds" | "peaks">) {
  requirePerm(ctx, "messaging.write");
  const d = parse(z.object({ channelId: zId, body: z.string().trim().max(8000).default(""), clientMutationId: z.string().max(80).nullish(), replyToId: zId.nullish() }), input);
  if (!files.length || files.length > 10) throw new AppError("Choisissez de 1 à 10 fichiers", "invalid");
  const documentIds = await mutate(ctx, async (tx) => {
    const channel = await loadChannel(tx, ctx, d.channelId);
    if (!canPost(ctx, channel)) throw forbidden("Seuls les responsables écrivent dans cette conversation");
    const visibility = channel.siteId ? fileVisibility(channel) : CHAT;
    // Renvoi après une coupure : le message est déjà là, les fichiers ne sont pas enregistrés deux fois.
    if (d.clientMutationId && (await tx.select({ id: messages.id }).from(messages).where(eq(messages.clientMutationId, d.clientMutationId))).length) return [];
    const ids: string[] = [];
    for (const f of files) {
      const doc = await storeDocument(tx, ctx, { siteId: channel.siteId, folderId: null, visibility, description: voice ? "Message vocal" : null }, f);
      if (voice && !AUDIO_MIMES.has(doc.mimeType)) throw new AppError("Enregistrement audio non reconnu", "invalid");
      ids.push(doc.id);
    }
    return ids;
  });
  if (!documentIds.length) return;
  return postMessage(ctx, { ...d, documentIds }, voice);
}

// ---------- Membres et règles d'accès ----------

/** Lecture seule : seuls ceux qui gèrent des conversations y écrivent (annonces, consignes). */
export const canPost = (ctx: Ctx, c: { readOnly: boolean }) => !c.readOnly || can(ctx, "messaging.channels");
/** Un groupe est géré par la personne qui l'a créé, le patron ou un administrateur. */
const isChief = (ctx: Ctx) => ctx.role === "owner" || ctx.role === "admin";
export const canManageChannel = (ctx: Ctx, c: { kind: string; createdBy: string | null }) =>
  c.kind === "group" ? isChief(ctx) || (c.createdBy === ctx.userId && can(ctx, "messaging.channels")) : RULED_KINDS.includes(c.kind) && isChief(ctx);

export async function channelPeople(ctx: Ctx, channelId: string) {
  requirePerm(ctx, "messaging.read");
  return read(ctx, async (tx) => {
    const c = await loadChannel(tx, ctx, channelId);
    if (c.kind !== "group" && c.kind !== "direct") return [];
    return tx
      .select({ membershipId: memberships.id, name: users.name, role: memberships.role })
      .from(channelMembers)
      .innerJoin(memberships, eq(memberships.id, channelMembers.membershipId))
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(and(eq(channelMembers.channelId, channelId), eq(memberships.status, "active")))
      .orderBy(users.name);
  });
}

async function loadManaged(tx: Tx, ctx: Ctx, id: string) {
  const c = await loadChannel(tx, ctx, id);
  if (!canManageChannel(ctx, c)) throw forbidden(c.kind === "group" ? "Seul le créateur du groupe ou un administrateur le modifie" : "Seul le patron ou un administrateur choisit qui voit cette conversation");
  return c;
}

export async function addChannelMembers(ctx: Ctx, input: unknown) {
  const d = parse(z.object({ channelId: zId, membershipIds: z.array(zId).min(1).max(50) }), input);
  return mutate(ctx, async (tx) => {
    const c = await loadManaged(tx, ctx, d.channelId);
    if (c.kind !== "group") throw new AppError("Cette conversation s'ouvre par rôle, pas personne par personne", "invalid");
    const ids = [...new Set(d.membershipIds)];
    await assertMembers(tx, ctx, ids);
    // Les nouveaux venus lisent l'historique, mais ne reçoivent pas tout comme non lu.
    await tx.insert(channelMembers).values(ids.map((membershipId) => ({ companyId: ctx.companyId, channelId: c.id, membershipId, lastReadAt: new Date() }))).onConflictDoNothing();
    await record(tx, ctx, { type: "channel.members_added", entityType: "channel", entityId: c.id, payload: { membershipIds: ids } });
  });
}

/** Retirer quelqu'un, ou quitter soi-même le groupe. */
export async function removeChannelMember(ctx: Ctx, input: unknown) {
  const d = parse(z.object({ channelId: zId, membershipId: zId }), input);
  return mutate(ctx, async (tx) => {
    const self = d.membershipId === ctx.membershipId;
    const c = self ? await loadChannel(tx, ctx, d.channelId) : await loadManaged(tx, ctx, d.channelId);
    if (c.kind !== "group") throw new AppError("On ne quitte que les groupes", "invalid");
    await tx.delete(channelMembers).where(and(eq(channelMembers.channelId, c.id), eq(channelMembers.membershipId, d.membershipId)));
    await record(tx, ctx, { type: self ? "channel.left" : "channel.member_removed", entityType: "channel", entityId: c.id, payload: { membershipId: d.membershipId } });
    return { self };
  });
}

const audienceInput = z.array(z.enum(["office", "site_manager", "worker", "subcontractor"])).max(4);

/** Nom, rôles admis et lecture seule. Les conversations sous-traitants et client gardent toujours leur interlocuteur. */
export async function updateChannel(ctx: Ctx, input: unknown) {
  const d = parse(z.object({ channelId: zId, name: zOptText(120).optional(), audience: audienceInput.optional(), restricted: z.boolean().optional(), readOnly: z.boolean().optional() }), input);
  return mutate(ctx, async (tx) => {
    const c = await loadManaged(tx, ctx, d.channelId);
    let audience: string[] | undefined;
    if (d.audience && c.kind !== "group") {
      const wanted = d.audience.filter((r) => r !== "subcontractor" || c.kind === "topic");
      if (c.kind === "topic" || d.restricted) audience = [...wanted, ...(c.kind === "subcontractors" ? ["subcontractor"] : c.kind === "client" ? ["client"] : [])];
      else audience = [];
      // Personne en dehors du patron : c'est un vrai choix, à ne pas confondre avec « règle normale ».
      if ((c.kind === "topic" || d.restricted) && !audience.length) audience = ["owner"];
    }
    const [out] = await tx.update(channels).set({ ...(d.name !== undefined && ["group", "topic", "internal"].includes(c.kind) && d.name ? { name: d.name } : {}), ...(audience ? { audience } : {}), ...(d.readOnly !== undefined ? { readOnly: d.readOnly } : {}) }).where(eq(channels.id, c.id)).returning();
    await record(tx, ctx, { type: "channel.updated", entityType: "channel", entityId: c.id, payload: { audience: out.audience, readOnly: out.readOnly, name: out.name } });
    return out;
  });
}

/** Conversation à thème : le responsable choisit les rôles admis, sur un chantier ou pour toute l'entreprise. */
export async function createTopic(ctx: Ctx, input: unknown) {
  const g = requirePerm(ctx, "messaging.channels");
  const d = parse(z.object({ name: zText(120), siteId: zId.nullish(), audience: audienceInput, readOnly: z.boolean().default(false) }), input);
  if (!isStaff(ctx)) throw forbidden();
  return mutate(ctx, async (tx) => {
    if (d.siteId) await assertSiteAccess(tx, ctx, "messaging.channels", d.siteId);
    else if (g.scope !== "all") throw forbidden("Choisissez un de vos chantiers");
    // Le créateur garde l'accès à sa conversation.
    const audience = [...new Set([...d.audience, ctx.role === "owner" || ctx.role === "admin" ? "owner" : ctx.role])];
    const [c] = await tx.insert(channels).values({ companyId: ctx.companyId, kind: "topic", name: d.name, siteId: d.siteId, audience, readOnly: d.readOnly, createdBy: ctx.userId }).returning();
    await record(tx, ctx, { type: "channel.created", entityType: "channel", entityId: c.id, payload: { kind: "topic", siteId: c.siteId, audience } });
    return c;
  });
}

/** Rangée, la conversation disparaît des listes ; ses messages sont conservés. */
export async function archiveChannel(ctx: Ctx, id: string) {
  return mutate(ctx, async (tx) => {
    const c = await loadManaged(tx, ctx, parse(zId, id));
    if (!["group", "topic"].includes(c.kind)) throw new AppError("Cette conversation fait partie du chantier : elle ne se ferme pas", "conflict");
    await tx.update(channels).set({ archived: true }).where(eq(channels.id, c.id));
    await record(tx, ctx, { type: "channel.archived", entityType: "channel", entityId: c.id });
  });
}
