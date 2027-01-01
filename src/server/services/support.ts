import "server-only";
import { z } from "zod";
import { and, desc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { db, withSystem, withTenant, type Tx } from "../db";
import { aiUsage, companies, documents, invitations, memberships, messages, plans, supportAccessGrants, supportTicketMessages, supportTickets, users } from "../db/schema";
import { record } from "../events/record";
import { AppError, forbidden, notFound } from "../lib/errors";
import { can, requirePerm, type Ctx } from "../permissions";
import { appUrl } from "../integrations/connections";
import { sendEmail } from "../integrations/email";
import { storage } from "../lib/storage";
import { contactEmail } from "./contact-email";
import { storePrivateFile, type FileInput } from "./documents";
import { parse, read, zId, zText } from "./_base";
import { TICKET_KINDS, type TicketKind } from "@/lib/format";

/**
 * Côté entreprise : tickets vers l'équipe BTP IA et décisions sur les demandes d'accès support.
 * Requêtes bornées à l'entreprise par la RLS (read) et par un filtre explicite.
 */

const ticketInput = z.object({ kind: z.enum(Object.keys(TICKET_KINDS) as [TicketKind, ...TicketKind[]]), body: zText(5000), context: z.string().trim().max(500).optional() });

/** Ouvert à toute l'équipe. L'espace client écrit à son entreprise, pas à BTP IA. */
function assertStaff(ctx: Ctx) {
  if (ctx.role === "client") throw forbidden("Pour toute question, écrivez à l'entreprise qui suit vos travaux");
}
/** Chacun suit ses demandes ; ceux qui gèrent les réglages voient celles de toute l'entreprise. */
const mine = (ctx: Ctx) => and(eq(supportTickets.companyId, ctx.companyId), can(ctx, "admin.settings") ? undefined : eq(supportTickets.userId, ctx.userId));

export async function listMyTickets(ctx: Ctx) {
  assertStaff(ctx);
  const rows = await read(ctx, (tx) => tx.select({ t: supportTickets, authorName: users.name }).from(supportTickets).leftJoin(users, eq(users.id, supportTickets.userId)).where(mine(ctx)).orderBy(desc(supportTickets.updatedAt)).limit(50));
  const tickets = rows.map((r) => ({ ...r.t, authorName: r.authorName }));
  if (!tickets.length) return [];
  const msgs = await read(ctx, (tx) => tx
    .select({ m: supportTicketMessages, authorName: users.name })
    .from(supportTicketMessages)
    .leftJoin(users, eq(users.id, supportTicketMessages.authorUserId))
    .where(
      inArray(
        supportTicketMessages.ticketId,
        tickets.map((t) => t.id),
      ),
    )
    .orderBy(supportTicketMessages.createdAt));
  return tickets.map((t) => ({ ...t, thread: msgs.filter((x) => x.m.ticketId === t.id) }));
}

export async function createTicket(ctx: Ctx, input: z.input<typeof ticketInput>, file?: FileInput | null) {
  assertStaff(ctx);
  const d = parse(ticketInput, input);
  const line = d.body.split("\n")[0].trim(), subject = line.length > 80 ? `${line.slice(0, 79).trimEnd()}…` : line;
  const stored = file ? await storePrivateFile(ctx, file) : null;
  const [t] = await read(ctx, (tx) => tx.insert(supportTickets).values({ companyId: ctx.companyId, userId: ctx.userId, kind: d.kind, subject, body: d.body, context: d.context || null, fileKey: stored?.key, fileMime: stored?.mime }).returning());
  await withTenant(ctx.companyId, (tx) => record(tx, ctx, { type: "support.ticket_created", entityType: "support_ticket", entityId: t.id, payload: { subject } }));
  return t;
}

/** Prévient l'équipe BTP IA par email. La demande est déjà enregistrée : sans adresse ni service d'envoi, elle attend dans l'administration. */
export async function emailTeam(ctx: Ctx, ticketId: string, text: string) {
  const to = await contactEmail();
  if (!to) return;
  const [row] = await read(ctx, (tx) => tx.select({ t: supportTickets, email: users.email }).from(supportTickets).innerJoin(users, eq(users.id, ctx.userId)).where(and(eq(supportTickets.id, ticketId), mine(ctx))));
  if (!row) return;
  const { t, email } = row;
  const r = await sendEmail({
    to,
    replyTo: email,
    onBehalfOf: ctx.companyId,
    subject: `[${TICKET_KINDS[t.kind as TicketKind] ?? "Demande"}] ${t.subject}`,
    text: [`${ctx.userName} (${ctx.companyName}) a écrit :`, "", text, "", t.fileKey ? "Une photo est jointe à la demande." : "", t.context ?? "", "", `Répondre dans l'application : ${appUrl()}/admin/tickets/${t.id}`].filter((l, i, all) => l || all[i - 1]).join("\n"),
  });
  if (!r.sent) console.warn("[support] email à l'équipe non envoyé :", r.reason);
}

/** Photo jointe : l'auteur, ou ceux qui gèrent les réglages de l'entreprise. */
export async function readTicketFile(ctx: Ctx, ticketId: string) {
  const t = await ownTicket(ctx, ticketId);
  if (!t.fileKey) throw notFound("Photo");
  return { mime: t.fileMime ?? "application/octet-stream", bytes: await storage().get(t.fileKey) };
}

const reportInput = z.object({ kind: z.enum(["ai", "message"]), id: z.uuid().optional(), text: z.string().trim().max(4000).optional() });

/** Signaler un contenu choquant ou faux. Réponse de l'IA : à l'équipe BTP IA. Message d'un collègue : au patron, qui peut le retirer et couper l'accès. */
export async function reportContent(ctx: Ctx, input: z.input<typeof reportInput>) {
  const d = parse(reportInput, input);
  if (d.kind === "ai") {
    const [t] = await read(ctx, (tx) => tx.insert(supportTickets).values({ companyId: ctx.companyId, userId: ctx.userId, kind: "problem", subject: "Réponse de l'IA signalée", body: d.text || "(réponse non jointe)" }).returning());
    await withTenant(ctx.companyId, (tx) => record(tx, ctx, { type: "support.ticket_created", entityType: "support_ticket", entityId: t.id, payload: { subject: t.subject } }));
    return;
  }
  const { getConversation } = await import("./messaging");
  const [m] = await read(ctx, (tx) => tx.select().from(messages).where(eq(messages.id, parse(zId, d.id))));
  if (!m || m.deletedAt) throw notFound("Message");
  await getConversation(ctx, m.channelId); // la personne doit voir cette conversation
  const { notify } = await import("../events/processor");
  await withTenant(ctx.companyId, async (tx) => {
    const leaders = await tx.select({ id: memberships.userId }).from(memberships).where(and(eq(memberships.companyId, ctx.companyId), eq(memberships.status, "active"), inArray(memberships.role, ["owner", "admin"])));
    await notify(tx, ctx.companyId, leaders.map((l) => l.id), { type: "message", title: `Message signalé par ${ctx.userName}`, body: "Ouvrez-le pour le retirer si besoin.", link: `/messages/${m.channelId}#${m.id}`, priority: 1 });
    await record(tx, ctx, { type: "message.reported", entityType: "message", entityId: m.id, payload: { channelId: m.channelId } });
  });
}

async function ownTicket(ctx: Ctx, ticketId: string) {
  assertStaff(ctx);
  const [t] = await read(ctx, (tx) => tx.select().from(supportTickets).where(and(eq(supportTickets.id, parse(zId, ticketId)), mine(ctx))));
  if (!t) throw notFound("Ticket");
  return t;
}

export async function replyMyTicket(ctx: Ctx, ticketId: string, body: string) {
  const t = await ownTicket(ctx, ticketId);
  const text = parse(zText(5000), body);
  await read(ctx, (tx) => tx.insert(supportTicketMessages).values({ ticketId: t.id, authorUserId: ctx.userId, body: text }));
  await read(ctx, (tx) => tx.update(supportTickets).set({ status: "open", updatedAt: new Date() }).where(eq(supportTickets.id, t.id)));
  return { id: t.id, text };
}

export async function closeMyTicket(ctx: Ctx, ticketId: string) {
  const t = await ownTicket(ctx, ticketId);
  await read(ctx, (tx) => tx.update(supportTickets).set({ status: "closed", updatedAt: new Date() }).where(eq(supportTickets.id, t.id)));
}

export async function listGrants(ctx: Ctx) {
  requirePerm(ctx, "admin.settings");
  return read(ctx, (tx) => tx
    .select({ g: supportAccessGrants, adminName: users.name })
    .from(supportAccessGrants)
    .innerJoin(users, eq(users.id, supportAccessGrants.adminUserId))
    .where(eq(supportAccessGrants.companyId, ctx.companyId))
    .orderBy(desc(supportAccessGrants.createdAt))
    .limit(30));
}

/** Seul le patron accorde, refuse ou révoque un accès support. */
export async function decideGrant(ctx: Ctx, grantId: string, decision: "approve" | "refuse" | "revoke") {
  if (ctx.role !== "owner") throw forbidden("Seul le patron peut décider d'un accès support");
  const id = parse(zId, grantId);
  const [g] = await read(ctx, (tx) => tx.select().from(supportAccessGrants).where(and(eq(supportAccessGrants.id, id), eq(supportAccessGrants.companyId, ctx.companyId))));
  if (!g) throw notFound("Demande d'accès");
  const now = new Date();
  if (decision === "revoke") {
    if (!g.approvedAt || g.revokedAt || !g.expiresAt || g.expiresAt <= now) throw new AppError("Cet accès n'est pas en cours", "conflict");
    await read(ctx, (tx) => tx.update(supportAccessGrants).set({ revokedAt: now }).where(eq(supportAccessGrants.id, id)));
  } else {
    if (g.approvedAt || g.refusedAt || g.revokedAt) throw new AppError("Cette demande a déjà été traitée", "conflict");
    await read(ctx, (tx) => tx
      .update(supportAccessGrants)
      .set(decision === "approve" ? { approvedAt: now, grantedByUserId: ctx.userId, expiresAt: new Date(now.getTime() + g.durationHours * 3600_000) } : { refusedAt: now, grantedByUserId: ctx.userId })
      .where(eq(supportAccessGrants.id, id)));
  }
  await withTenant(ctx.companyId, (tx) => record(tx, ctx, { type: `support.access_${decision === "approve" ? "granted" : decision === "refuse" ? "refused" : "revoked"}`, entityType: "support_access", entityId: id, payload: { durationHours: g.durationHours } }));
}

/* ---------- Limites de la formule ---------- */

type Quota = "users" | "storage" | "ai";
const AI_TOKENS_WITHOUT_PLAN = 2_000_000;

/**
 * Vérifie les plafonds de la formule (utilisateurs, stockage, jetons IA du mois).
 * Sans formule : jetons IA limités à ceux de la formule d'entrée. Formule sans plafond : seul le budget de la plateforme s'applique.
 */
/** Dans une transaction, passer `tx` : demander une seconde connexion bloque l'application quand toutes sont prises. */
export async function assertQuota(companyId: string, kind: Quota, extraBytes = 0, tx?: Tx) {
  const [row] = await (tx ?? db)
    .select({ planId: companies.planId, maxUsers: plans.maxUsers, maxStorageMb: plans.maxStorageMb, maxAi: plans.maxAiTokensMonthly })
    .from(companies)
    .leftJoin(plans, eq(plans.id, companies.planId))
    .where(eq(companies.id, companyId));
  if (!row) return;
  const maxAi = row.planId ? row.maxAi : AI_TOKENS_WITHOUT_PLAN;
  if (kind === "users" && row.maxUsers != null) {
    const [{ n }] = await (tx ?? db)
      .select({
        n: sql<number>`((select count(*) from ${memberships} where ${memberships.companyId} = ${companyId} and ${memberships.status} = 'active' and ${memberships.role} <> 'client')
          + (select count(*) from ${invitations} where ${invitations.companyId} = ${companyId} and ${invitations.acceptedAt} is null and ${invitations.expiresAt} > now() and ${invitations.role} <> 'client'))::int`,
      })
      .from(sql`(select 1) as x`);
    if (n >= row.maxUsers) throw new AppError(`Votre formule est limitée à ${row.maxUsers} utilisateurs. Contactez le support pour l'étendre.`, "limit");
  }
  if (kind === "storage" && row.maxStorageMb != null) {
    const total = (t: Tx) => t.select({ bytes: sql<number>`coalesce(sum(${documents.sizeBytes}), 0)::bigint` }).from(documents).where(and(eq(documents.companyId, companyId), isNull(documents.deletedAt)));
    const [{ bytes }] = await (tx ? total(tx) : withSystem(total));
    if (Number(bytes) + extraBytes > row.maxStorageMb * 1024 * 1024) throw new AppError(`Espace de stockage de votre formule atteint (${row.maxStorageMb} Mo).`, "limit");
  }
  if (kind === "ai" && maxAi != null) {
    const start = new Date();
    start.setUTCDate(1);
    start.setUTCHours(0, 0, 0, 0);
    const [{ n }] = await withSystem((tx) =>
      tx.select({ n: sql<number>`coalesce(sum(${aiUsage.tokensIn} + ${aiUsage.tokensOut}), 0)::bigint` }).from(aiUsage).where(and(eq(aiUsage.companyId, companyId), gt(aiUsage.createdAt, start))),
    );
    if (Number(n) >= maxAi) throw new AppError("Le quota IA mensuel de votre formule est atteint.", "limit");
  }
}
