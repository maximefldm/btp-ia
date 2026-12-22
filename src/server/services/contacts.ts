import "server-only";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { withTenant, type Tx } from "../db";
import { contactPermissions, prospects } from "../db/schema";
import { record } from "../events/record";
import { sign } from "../lib/crypto";
import { AppError } from "../lib/errors";
import { requirePerm, type Ctx } from "../permissions";
import { mutate, parse, read, zId, zText } from "./_base";
import { getClient } from "./clients";

/**
 * Accord préalable et STOP, par canal (email, SMS, WhatsApp).
 * - SMS et WhatsApp : aucun envoi sans accord enregistré (écrit ou appelé en premier, ou accord noté à la main).
 * - Email : une adresse qui a dit STOP ne reçoit plus rien. Les campagnes exigent en plus un accord daté sur la fiche prospect.
 * - Un STOP n'est levé que par la personne elle-même (START) ou par un nouvel accord noté avec sa source.
 */

export const CONTACT_CHANNELS = ["email", "sms", "whatsapp"] as const;
export type ContactChannel = (typeof CONTACT_CHANNELS)[number];
/** Un appel donne lieu à une réponse par SMS. */
export const contactChannel = (c: string): ContactChannel => (c === "email" || c === "whatsapp" ? c : "sms");
const LABEL = { email: "email", sms: "SMS", whatsapp: "WhatsApp" };

export const phoneKey = (s: string) => s.replace(/\D/g, "").replace(/^(00)?33/, "0").replace(/^0+/, "0");
const addressHash = (channel: ContactChannel, address: string) => sign(`contact:${channel === "email" ? address.trim().toLowerCase() : phoneKey(address)}`);

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
const STOP = /^(STOP( (SMS|WHATSAPP|MERCI|PUB|MAIL|EMAIL|AU \d+|\d+))?|STOPSMS|ARRET(ER|EZ)?|(SE |ME )?(DESABONNER|DESINSCRIRE)|DESABONNEMENT|DESINSCRIPTION|DESABONNEZ MOI|DESINSCRIVEZ MOI|UNSUBSCRIBE|NE PLUS (ME|ETRE) CONTACTE?R?)$/;
const START = /^(START|UNSTOP|REPRENDRE|REPRISE)$/;

/** Reconnaît un STOP ou une reprise. Email : première ligne de la réponse (le message cité est ignoré) ou objet. */
export function contactKeyword(body: string, subject?: string | null): "stop" | "start" | null {
  const first = body.split("\n").find((l) => l.trim()) ?? "";
  for (const t of [plain(first), plain(subject ?? "")]) {
    if (STOP.test(t)) return "stop";
    if (START.test(t)) return "start";
  }
  return null;
}

async function save(tx: Tx, companyId: string, channel: ContactChannel, address: string, status: "granted" | "stopped", source: string, userId: string | null) {
  const v = { status, source, recordedBy: userId, recordedAt: sql`clock_timestamp()`, updatedAt: new Date() };
  await tx
    .insert(contactPermissions)
    .values({ companyId, channel, addressHash: addressHash(channel, address), ...v })
    .onConflictDoUpdate({ target: [contactPermissions.companyId, contactPermissions.channel, contactPermissions.addressHash], set: v });
}

/** Premier contact venu de la personne : vaut accord pour lui répondre sur ce canal. N'annule jamais un STOP. */
const grantInitiated = (tx: Tx, companyId: string, channel: ContactChannel, address: string, source: string) =>
  tx.insert(contactPermissions).values({ companyId, channel, addressHash: addressHash(channel, address), status: "granted", source }).onConflictDoNothing();

export async function stopContact(tx: Tx, companyId: string, channel: ContactChannel, address: string, source: string, userId: string | null = null) {
  await save(tx, companyId, channel, address, "stopped", source, userId);
  // Les prospects qui ont cette adresse sont retirés de la prospection, tous canaux confondus.
  const match = channel === "email" ? sql`lower(${prospects.email}) = ${address.trim().toLowerCase()}` : sql`regexp_replace(regexp_replace(regexp_replace(coalesce(${prospects.phone}, ''), '\\D', '', 'g'), '^(00)?33', '0'), '^0+', '0') = ${phoneKey(address)}`;
  await tx
    .update(prospects)
    .set({ status: "unsubscribed", optedOutAt: sql`coalesce(${prospects.optedOutAt}, now())`, nextActionAt: null, updatedAt: new Date() })
    .where(and(eq(prospects.companyId, companyId), isNull(prospects.deletedAt), match));
}

/** Effacement d'une personne : ses accords sont oubliés, ses STOP restent (empreinte seule) pour ne jamais la recontacter. */
export async function forgetGrants(tx: Tx, c: { email: string | null; phone: string | null }, companyId: string) {
  const hashes = CONTACT_CHANNELS.flatMap((ch) => { const a = ch === "email" ? c.email : c.phone; return a ? [addressHash(ch, a)] : []; });
  if (hashes.length) await tx.delete(contactPermissions).where(and(eq(contactPermissions.companyId, companyId), eq(contactPermissions.status, "granted"), inArray(contactPermissions.addressHash, hashes)));
}

/** À chaque message reçu : enregistre l'accord, le STOP ou la reprise. Renvoie le mot-clé reconnu. */
export async function recordInboundContact(tx: Tx, companyId: string, m: { channel: string; fromAddr: string | null; body: string; subject: string | null }) {
  if (!m.fromAddr) return null;
  const channel = contactChannel(m.channel);
  const kw = m.channel === "call" ? null : contactKeyword(m.body, m.channel === "email" ? m.subject : null);
  if (kw === "stop") await stopContact(tx, companyId, channel, m.fromAddr, "Réponse STOP");
  else if (kw === "start") await save(tx, companyId, channel, m.fromAddr, "granted", "Réponse START", null);
  else if (channel !== "email") await grantInitiated(tx, companyId, channel, m.fromAddr, m.channel === "call" ? "Nous a appelés en premier" : "Nous a écrit en premier");
  return kw;
}

async function find(companyId: string, channel: ContactChannel, addresses: string[]) {
  if (!addresses.length) return [];
  return withTenant(companyId, (tx) => tx.select().from(contactPermissions).where(and(eq(contactPermissions.channel, channel), inArray(contactPermissions.addressHash, addresses.map((a) => addressHash(channel, a))))));
}

export const emailStopped = async (companyId: string, email: string) => (await find(companyId, "email", [email]))[0]?.status === "stopped";

/** Retire d'une liste les adresses qui ont dit STOP. */
export async function withoutStopped<T extends { email: string | null }>(companyId: string, rows: T[]) {
  const stopped = new Set((await find(companyId, "email", rows.flatMap((r) => r.email ?? []))).filter((p) => p.status === "stopped").map((p) => p.addressHash));
  return rows.filter((r) => r.email && !stopped.has(addressHash("email", r.email)));
}

/**
 * Contrôle avant une réponse. Un message reçu APRÈS le STOP rouvre la conversation pour y répondre :
 * la personne nous a recontactés d'elle-même.
 */
export async function assertCanReply(companyId: string, m: { channel: string; fromAddr: string; direction: string; receivedAt: Date; createdAt: Date }) {
  const channel = contactChannel(m.channel);
  const inbound = m.direction === "in";
  if (inbound && channel !== "email") await withTenant(companyId, (tx) => grantInitiated(tx, companyId, channel, m.fromAddr, m.channel === "call" ? "Nous a appelés en premier" : "Nous a écrit en premier"));
  const [p] = await find(companyId, channel, [m.fromAddr]);
  if (p?.status === "stopped" && !(inbound && m.createdAt > p.recordedAt)) throw new AppError(`Cette personne a demandé à ne plus être contactée par ${LABEL[channel]} (STOP). Le message n'est pas parti.`, "forbidden");
  if (!p && channel !== "email") throw new AppError(`Aucun accord enregistré pour écrire à cette personne par ${LABEL[channel]}.`, "forbidden");
}

const manualInput = z.object({ clientId: zId, channel: z.enum(CONTACT_CHANNELS), status: z.enum(["granted", "stopped"]), source: zText(300) });

/** Accord ou refus noté à la main depuis la fiche client, avec sa source (preuve). */
export async function setClientPermission(ctx: Ctx, input: unknown) {
  requirePerm(ctx, "clients.write");
  const d = parse(manualInput, input);
  const { client } = await getClient(ctx, d.clientId);
  const address = d.channel === "email" ? client.email : client.phone;
  if (!address) throw new AppError(d.channel === "email" ? "Ce client n'a pas d'email" : "Ce client n'a pas de téléphone", "invalid");
  await mutate(ctx, async (tx) => {
    if (d.status === "stopped") await stopContact(tx, ctx.companyId, d.channel, address, d.source, ctx.userId);
    else await save(tx, ctx.companyId, d.channel, address, "granted", d.source, ctx.userId);
    await record(tx, ctx, { type: `contact.${d.status}`, entityType: "client", entityId: client.id, payload: { channel: d.channel, source: d.source } });
  });
}

export async function clientPermissions(ctx: Ctx, c: { email: string | null; phone: string | null }) {
  requirePerm(ctx, "clients.read");
  const rows = await read(ctx, (tx) => {
    const hashes = CONTACT_CHANNELS.flatMap((ch) => (ch === "email" ? c.email : c.phone) ? [addressHash(ch, (ch === "email" ? c.email : c.phone)!)] : []);
    return hashes.length ? tx.select().from(contactPermissions).where(inArray(contactPermissions.addressHash, hashes)) : Promise.resolve([]);
  });
  return CONTACT_CHANNELS.map((channel) => ({ channel, label: { email: "Email", sms: "SMS", whatsapp: "WhatsApp" }[channel], permission: rows.find((r) => r.channel === channel) ?? null }));
}
