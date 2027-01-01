import "server-only";
import { companyOpen } from "../lib/trial";
import { and, desc, eq, gte, inArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import { withSystem, type Tx } from "../db";
import { clients, companies, companyConnections, domainEvents, inboxMessages, invoices, memberships, plans } from "../db/schema";
import { notify } from "../events/processor";
import { record } from "../events/record";
import { AppError, notFound } from "../lib/errors";
import { requirePerm, type Ctx } from "../permissions";
import { findByExternalId, getConnection, getEmailConnection, patchConnection, type Connection, type Provider } from "../integrations/connections";
import { fetchMail, sendMailVia, type MailItem } from "../integrations/mail";
import { whatsappSend, whatsappSendAudio } from "../integrations/whatsapp";
import { sendSms } from "../integrations/phone";
import { takeDaily, whatsappDefault } from "../lib/limits";
import { intFr } from "@/lib/format";
import { mutate, parse, read, zId, zText } from "./_base";
import { prepareVoice, voiceInput } from "./inbox-voice";
import { leadFromEmail } from "./leads";
import { assertCanReply, recordInboundContact } from "./contacts";

/**
 * Boîte de réception unifiée : emails (Gmail, Outlook, IMAP), WhatsApp, SMS et appels pris par l'agent vocal.
 * Chaque message reçu est rattaché au client reconnu (email ou téléphone), notifié aux dirigeants,
 * et publié comme événement métier pour les automatisations et les agents.
 */

export type Channel = "email" | "whatsapp" | "sms" | "call";
export interface Inbound extends Omit<MailItem, "meta"> { channel: Channel; meta?: Record<string, unknown>;
  /** Appel en cours : enregistré sans prévenir personne, voir closeCall. */
  quiet?: boolean }

const digits = (s: string) => s.replace(/\D/g, "").replace(/^33/, "0").replace(/^0+/, "0");

/** Messages WhatsApp du mois (reçus et envoyés, facturés à BTP IA ; pas ceux écrits depuis le téléphone, gratuits) et plafond de la formule. */
export async function whatsappUsage(companyId: string, tx?: Tx) {
  const now = new Date();
  const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const q = async (t: Tx) => {
    const [c] = await t.select({ max: plans.maxWhatsappMonthly }).from(companies).leftJoin(plans, eq(plans.id, companies.planId)).where(eq(companies.id, companyId));
    const [u] = await t.select({ n: sql<number>`count(*)::int` }).from(inboxMessages).where(and(eq(inboxMessages.companyId, companyId), eq(inboxMessages.channel, "whatsapp"), sql`${inboxMessages.meta}->>'origin' is distinct from 'phone'`, gte(inboxMessages.createdAt, month)));
    return { used: u.n, max: c?.max ?? whatsappDefault() };
  };
  return tx ? q(tx) : withSystem(q);
}

/** Prévient les dirigeants à 80 % du plafond, puis quand il est atteint. */
async function warnWhatsappUsage(tx: Tx, companyId: string, leaders: string[]) {
  const { used, max } = await whatsappUsage(companyId, tx);
  const full = used === max;
  if (!full && used !== Math.ceil(max * 0.8)) return;
  await notify(tx, companyId, leaders, { type: "inbox.received", title: full ? "Plafond WhatsApp du mois atteint" : "WhatsApp : 80 % du plafond du mois", body: full ? `${intFr(max)} messages ce mois-ci. Les messages de vos clients arrivent toujours, mais vos réponses WhatsApp reprendront le 1er du mois. D'ici là, appelez ou écrivez par email.` : `${intFr(used)} messages sur ${intFr(max)}. Au plafond, vos réponses WhatsApp s'arrêtent jusqu'au 1er du mois.`, link: "/settings/connections", priority: 1 });
}

export const companyLeaders = async (tx: Tx, companyId: string) => (await tx.select({ u: memberships.userId }).from(memberships).where(and(eq(memberships.companyId, companyId), inArray(memberships.role, ["owner", "admin"]), eq(memberships.status, "active")))).map((l) => l.u);

/** Enregistre un message entrant (contexte système : webhook ou synchro). Idempotent. Renvoie l'id ou null si déjà connu. */
export async function ingestInbound(conn: Pick<Connection, "id" | "companyId">, m: Inbound): Promise<string | null> {
  const id = await withSystem(async (tx) => {
    let clientId: string | null = null;
    if (m.fromAddr) {
      const isMail = m.fromAddr.includes("@");
      const phone = isMail || /^[A-Z]{2}\./.test(m.fromAddr) ? "" : digits(m.fromAddr);
      const [c] = await tx
        .select({ id: clients.id })
        .from(clients)
        .where(and(eq(clients.companyId, conn.companyId), sql`${clients.deletedAt} is null`, isMail ? sql`lower(${clients.email}) = ${m.fromAddr.toLowerCase()}` : sql`regexp_replace(regexp_replace(coalesce(${clients.phone}, ''), '\\D', '', 'g'), '^33', '0') like ${"%" + phone.slice(-9)}`))
        .limit(1);
      if (c && (isMail || phone.length >= 9)) clientId = c.id;
    }
    const [row] = await tx
      .insert(inboxMessages)
      .values({ companyId: conn.companyId, connectionId: conn.id, channel: m.channel, direction: "in", externalId: m.externalId, threadKey: m.threadKey, fromAddr: m.fromAddr, fromName: m.fromName, toAddr: m.toAddr, subject: m.subject?.slice(0, 500) ?? null, body: m.body, clientId, meta: m.meta ?? {}, receivedAt: m.receivedAt })
      .onConflictDoNothing()
      .returning({ id: inboxMessages.id });
    if (!row) return null;
    const kw = await recordInboundContact(tx, conn.companyId, m);
    if (m.quiet) return row.id;
    await tx.insert(domainEvents).values({ companyId: conn.companyId, type: "inbox.received", entityType: "inbox_message", entityId: row.id, payload: { channel: m.channel, clientId, from: m.fromAddr }, actorKind: "system" });
    const leaders = await companyLeaders(tx, conn.companyId);
    if (m.channel === "whatsapp") await warnWhatsappUsage(tx, conn.companyId, leaders);
    const who = m.fromName || m.fromAddr || "Inconnu";
    const what = { email: "Email", whatsapp: "WhatsApp", sms: "SMS", call: "Appel" }[m.channel];
    await notify(tx, conn.companyId, leaders, { type: "inbox.received", title: `${what} de ${who}`, body: (m.subject ? `${m.subject} : ` : "") + m.body.slice(0, 300), link: `/inbox?m=${row.id}`, priority: m.channel === "call" ? 1 : 2 });
    if (kw === "stop") {
      await notify(tx, conn.companyId, leaders, { type: "contact_stopped", title: `${who} ne veut plus être contacté (STOP)`, body: `Les envois par ${m.channel === "email" ? "email" : what} vers cette adresse sont bloqués, relances comprises. Pour un sujet urgent, appelez ou écrivez par courrier.`, link: `/inbox?m=${row.id}`, priority: 1 });
    }
    // Le client répond alors qu'il a des factures en retard : les relances automatiques s'arrêtent (reprise manuelle).
    if (clientId) {
      const paused = await tx
        .update(invoices)
        .set({ remindersPausedAt: new Date() })
        .where(and(eq(invoices.clientId, clientId), inArray(invoices.status, ["issued", "partially_paid"]), sql`${invoices.dueDate} < current_date`, sql`${invoices.remindersPausedAt} is null`))
        .returning({ id: invoices.id, number: invoices.number });
      if (paused.length) {
        await tx.insert(domainEvents).values(paused.map((p) => ({ companyId: conn.companyId, type: "invoice.reminders_paused", entityType: "invoice", entityId: p.id, payload: { reason: "client_replied", inboxMessageId: row.id }, actorKind: "system" })));
        await notify(tx, conn.companyId, leaders, { type: "invoice_difficulty", title: `${who} a répondu : relances suspendues`, body: `Facture(s) ${paused.map((p) => p.number).join(", ")}. Lisez sa réponse, puis reprenez les relances depuis la facture si besoin.`, link: `/inbox?m=${row.id}` });
      }
    }
    return row.id;
  });
  // Demande venue de Leboncoin ou d'une plateforme : elle entre aussi dans la prospection.
  if (id && m.channel === "email") await leadFromEmail(conn, { ...m, inboxMessageId: id }).catch((e) => console.error("[leads] email", e));
  return id;
}

/** Relève une boîte mail et enregistre les nouveaux messages. */
export async function syncMailbox(conn: Connection) {
  try {
    const { items, cursor } = await fetchMail(conn);
    let added = 0;
    for (const it of items) if (await ingestInbound(conn, { ...it, channel: "email" })) added++;
    await patchConnection(conn.id, { syncCursor: cursor, lastSyncAt: new Date(), lastError: null, status: "connected" });
    return added;
  } catch (e) {
    await patchConnection(conn.id, { lastError: (e as Error).message.slice(0, 300), lastSyncAt: new Date() });
    throw e;
  }
}

/** Worker : relève toutes les boîtes connectées (au plus une fois toutes les 4 minutes chacune). */
export async function syncAllMailboxes() {
  const conns = await withSystem((tx) =>
    tx.select().from(companyConnections).where(and(inArray(companyConnections.provider, ["gmail", "outlook", "imap"]), eq(companyConnections.status, "connected"), inArray(companyConnections.companyId, tx.select({ id: companies.id }).from(companies).where(companyOpen())), or(sql`${companyConnections.lastSyncAt} is null`, sql`${companyConnections.lastSyncAt} < now() - interval '4 minutes'`))).limit(50),
  );
  for (const c of conns) await syncMailbox(c).catch((e) => console.warn(`[inbox] ${c.provider} ${c.id}`, (e as Error).message));
}

// ---------- Lecture et actions depuis l'application ----------

export async function listInbox(ctx: Ctx, f: { status?: "open" | "archived"; channel?: Channel } = {}) {
  requirePerm(ctx, "inbox.read");
  return read(ctx, (tx) =>
    tx
      .select({ m: inboxMessages, clientName: clients.name })
      .from(inboxMessages)
      .leftJoin(clients, eq(clients.id, inboxMessages.clientId))
      .where(and(eq(inboxMessages.direction, "in"), f.status === "archived" ? eq(inboxMessages.status, "archived") : sql`${inboxMessages.status} <> 'archived'`, f.channel ? eq(inboxMessages.channel, f.channel) : undefined))
      .orderBy(desc(inboxMessages.receivedAt))
      .limit(200),
  );
}

/** Même fil côté fournisseur (un appel et les SMS du même numéro partagent le leur), ou même correspondant sur la même messagerie. */
const sameThread = (m: typeof inboxMessages.$inferSelect) =>
  m.threadKey ? eq(inboxMessages.threadKey, m.threadKey)
  : m.fromAddr ? and(eq(inboxMessages.channel, m.channel), or(eq(inboxMessages.fromAddr, m.fromAddr), eq(inboxMessages.toAddr, m.fromAddr)))
  : eq(inboxMessages.id, m.id);
/** Une ligne par conversation : le dernier message reçu, « nouveau » si l'un d'eux n'est pas lu. */
export function byThread(rows: Awaited<ReturnType<typeof listInbox>>) {
  const out = new Map<string, (typeof rows)[number]>();
  for (const r of rows) {
    const k = r.m.threadKey ?? (r.m.fromAddr ? `${r.m.channel}:${r.m.fromAddr}` : r.m.id), top = out.get(k);
    if (!top) out.set(k, r);
    else if (r.m.status === "new" && top.m.status !== "new") out.set(k, { ...top, m: { ...top.m, status: "new" } });
  }
  return [...out.values()];
}

export async function getInboxThread(ctx: Ctx, id: string) {
  requirePerm(ctx, "inbox.read");
  return read(ctx, async (tx) => {
    const [m] = await tx.select().from(inboxMessages).where(eq(inboxMessages.id, id));
    if (!m) throw notFound("Message");
    const key = sameThread(m);
    // Les 100 derniers échanges, du plus ancien au plus récent. Lire le fil lit tous ses messages.
    const thread = (await tx.select().from(inboxMessages).where(key).orderBy(desc(inboxMessages.receivedAt)).limit(100)).reverse();
    await tx.update(inboxMessages).set({ status: "read" }).where(and(key, eq(inboxMessages.status, "new")));
    return { message: m, thread };
  });
}

export async function setInboxStatus(ctx: Ctx, id: string, status: "read" | "archived" | "new") {
  requirePerm(ctx, "inbox.read");
  await mutate(ctx, async (tx) => {
    const [m] = await tx.select().from(inboxMessages).where(eq(inboxMessages.id, parse(zId, id)));
    if (!m) throw notFound("Message");
    // On archive ou on rouvre toute la conversation, pas une ligne au milieu.
    await tx.update(inboxMessages).set({ status }).where(status === "new" ? eq(inboxMessages.id, m.id) : and(sameThread(m), eq(inboxMessages.direction, "in")));
  });
}

export async function unreadInboxCount(ctx: Ctx) {
  if (!ctx.grants.get("inbox.read")?.allowed) return 0;
  const [r] = await read(ctx, (tx) => tx.select({ n: sql<number>`count(*)::int` }).from(inboxMessages).where(and(eq(inboxMessages.status, "new"), eq(inboxMessages.direction, "in"))));
  return r.n;
}

const replyInput = z.object({ id: zId, text: zText(10_000) });

/** Répond sur la même messagerie, depuis le compte de l'entreprise. */
export async function replyInbox(ctx: Ctx, input: unknown) {
  requirePerm(ctx, "inbox.write");
  const { id, text } = parse(replyInput, input);
  const [m] = await read(ctx, (tx) => tx.select().from(inboxMessages).where(eq(inboxMessages.id, id)));
  if (!m) throw notFound("Message");
  if (!m.fromAddr) throw new AppError("Expéditeur inconnu : impossible de répondre", "invalid");
  await assertCanReply(ctx.companyId, { ...m, fromAddr: m.fromAddr });
  let conn: Connection | null = null;
  let sent: { id?: string } = {};
  let from: string | null = null;
  let subject: string | null = null;
  if (m.channel === "email") {
    conn = (m.connectionId ? await read(ctx, (tx) => tx.select().from(companyConnections).where(eq(companyConnections.id, m.connectionId!)).then((r) => r[0] ?? null)) : null) ?? (await getEmailConnection(ctx.companyId));
    if (!conn || conn.status !== "connected") throw new AppError("Aucune boîte mail connectée", "invalid");
    await daily(ctx, "email");
    subject = m.subject ? (/^re\s*:/i.test(m.subject) ? m.subject : `Re: ${m.subject}`) : "Re:";
    sent = await sendMailVia(conn, { to: m.fromAddr, subject, text, replyTo: { externalId: m.externalId ?? "", threadKey: m.threadKey, messageId: (m.meta as { messageId?: string }).messageId } });
    from = conn.label;
  } else if (m.channel === "whatsapp") {
    conn = await whatsappReady(ctx);
    sent = await whatsappSend(conn.externalId!, m.fromAddr, await withStopNotice(ctx, "whatsapp", m.fromAddr, text));
    from = conn.label;
  } else {
    conn = await need(ctx, "phone");
    await daily(ctx, "sms");
    sent = await sendSms(conn.externalId!, m.fromAddr, await withStopNotice(ctx, "sms", m.fromAddr, text));
    from = conn.externalId;
  }
  await mutate(ctx, async (tx) => {
    const [out] = await tx
      .insert(inboxMessages)
      .values({ companyId: ctx.companyId, connectionId: conn!.id, channel: m.channel === "call" ? "sms" : m.channel, direction: "out", externalId: sent.id ?? null, threadKey: m.threadKey, fromAddr: from, toAddr: m.fromAddr, subject, body: text, clientId: m.clientId, status: "read", createdBy: ctx.userId })
      .returning({ id: inboxMessages.id });
    await tx.update(inboxMessages).set({ status: "read" }).where(eq(inboxMessages.id, id));
    await record(tx, ctx, { type: "inbox.replied", entityType: "inbox_message", entityId: out.id, payload: { channel: m.channel, to: m.fromAddr } });
    if (m.channel === "whatsapp") await warnWhatsappUsage(tx, ctx.companyId, await companyLeaders(tx, ctx.companyId));
  });
}

/** Numéro relié, plafonds du mois et du jour vérifiés. */
async function whatsappReady(ctx: Ctx) {
  const conn = await need(ctx, "whatsapp");
  const u = await whatsappUsage(ctx.companyId);
  if (u.used >= u.max) throw new AppError(`Plafond WhatsApp du mois atteint (${intFr(u.max)} messages) : le message n'est pas parti. Appelez ou écrivez par email, ou contactez BTP IA pour l'augmenter.`, "limit");
  await daily(ctx, "whatsapp");
  return conn;
}

/** Répond par un message vocal. WhatsApp seulement : un SMS ne transporte pas de son. Renvoie l'identifiant du message. */
export async function replyInboxVoice(ctx: Ctx, input: { id: unknown; seconds: unknown; peaks: unknown }, bytes: Uint8Array) {
  requirePerm(ctx, "inbox.write");
  const id = parse(zId, input.id), info = parse(voiceInput, input);
  const [m] = await read(ctx, (tx) => tx.select().from(inboxMessages).where(eq(inboxMessages.id, id)));
  if (!m) throw notFound("Message");
  const to = m.fromAddr;
  if (m.channel !== "whatsapp" || !to) throw new AppError("Un message vocal part seulement par WhatsApp", "invalid");
  await assertCanReply(ctx.companyId, { ...m, fromAddr: to });
  const conn = await whatsappReady(ctx);
  const v = await prepareVoice(ctx, bytes, info);
  // Premier message à ce numéro : l'expéditeur et le STOP partent par écrit, avec le vocal.
  const notice = (await withStopNotice(ctx, "whatsapp", to, "")).trim();
  const sent = await whatsappSendAudio(conn.externalId!, to, v.url, v.native);
  const note = notice ? await whatsappSend(conn.externalId!, to, notice).catch((e) => (console.error("[inbox] mention STOP", (e as Error).message), null)) : null;
  return mutate(ctx, async (tx) => {
    const base = { companyId: ctx.companyId, connectionId: conn.id, channel: "whatsapp", direction: "out", threadKey: m.threadKey, fromAddr: conn.label, toAddr: to, clientId: m.clientId, status: "read", createdBy: ctx.userId };
    const [out] = await tx.insert(inboxMessages).values({ ...base, externalId: sent.id ?? null, body: "[Message vocal]", meta: { type: "audio", voice: v.voice } }).returning({ id: inboxMessages.id });
    if (note) await tx.insert(inboxMessages).values({ ...base, externalId: note.id ?? null, body: notice, receivedAt: new Date(Date.now() + 1) });
    await tx.update(inboxMessages).set({ status: "read" }).where(eq(inboxMessages.id, id));
    await record(tx, ctx, { type: "inbox.replied", entityType: "inbox_message", entityId: out.id, payload: { channel: "whatsapp", to, voice: true } });
    await warnWhatsappUsage(tx, ctx.companyId, await companyLeaders(tx, ctx.companyId));
    return out.id;
  });
}

async function daily(ctx: Ctx, kind: "email" | "sms" | "whatsapp") {
  if (!(await takeDaily(kind, ctx.companyId))) throw new AppError("Plafond d'envois du jour atteint : le message n'est pas parti. Réessayez demain ou contactez le support.", "limit");
}

/** Premier SMS ou WhatsApp envoyé à un numéro : indique l'expéditeur et comment se désinscrire. */
async function withStopNotice(ctx: Ctx, channel: "sms" | "whatsapp", to: string, text: string) {
  const [before] = await read(ctx, (tx) => tx.select({ id: inboxMessages.id }).from(inboxMessages).where(and(eq(inboxMessages.channel, channel), eq(inboxMessages.direction, "out"), eq(inboxMessages.toAddr, to))).limit(1));
  const notice = `\n${ctx.companyName}. Répondez STOP pour ne plus recevoir de messages.`;
  return before ? text : text.slice(0, 1600 - notice.length) + notice;
}

async function need(ctx: Ctx, p: Provider) {
  const c = await getConnection(ctx.companyId, p);
  if (!c || c.status !== "connected") throw new AppError(p === "whatsapp" ? "WhatsApp n'est pas connecté" : "Aucun numéro de téléphone connecté", "invalid");
  return c;
}

export async function syncNow(ctx: Ctx) {
  requirePerm(ctx, "inbox.read");
  const c = await getEmailConnection(ctx.companyId);
  if (!c) throw new AppError("Aucune boîte mail connectée", "invalid");
  return syncMailbox(c);
}

export { findByExternalId };
