import "server-only";
import { z } from "zod";
import { and, count, desc, eq, gt, ilike, isNull, or, sql } from "drizzle-orm";
import { withSystem, type Tx } from "../db";
import {
  agentRuns,
  aiUsage,
  alerts,
  auditLogs,
  automationRuns,
  companies,
  documents,
  invoices,
  memberships,
  plans,
  quotes,
  sites,
  subscriptions,
  supportAccessGrants,
  supportTicketMessages,
  supportTickets,
  users,
} from "../db/schema";
import type { PlatformAdmin } from "../auth/session";
import { notify } from "../events/processor";
import { sendEmail } from "../integrations/email";
import { AppError, notFound } from "../lib/errors";
import { rateLimit } from "../lib/rate-limit";
import { storage } from "../lib/storage";
import { MODULES } from "../permissions/catalog";
import { parse, zId, zOptText, zText } from "./_base";
import { offerOf } from "./sale-settings";
import { appUrl } from "./subscription-billing";

/**
 * Administration SaaS (équipe BTP IA). Hors périmètre entreprise : passe par le contexte système,
 * uniquement derrière requirePlatformAdmin. Chaque action est inscrite au journal d'audit de l'entreprise visée.
 * Les données métier d'une entreprise ne sont lisibles qu'avec un accès support accordé par son patron.
 */

const since30d = () => new Date(Date.now() - 30 * 86400000);

export async function audit(tx: Tx, admin: PlatformAdmin, companyId: string | null, action: string, data: Record<string, unknown> = {}, entity?: { type: string; id: string }) {
  await tx.insert(auditLogs).values({ companyId, userId: admin.userId, actor: "platform_admin", action, entityType: entity?.type, entityId: entity?.id, data, ip: admin.ip });
}

async function ownerIds(tx: Tx, companyId: string) {
  const rows = await tx
    .select({ id: memberships.userId })
    .from(memberships)
    .where(and(eq(memberships.companyId, companyId), eq(memberships.role, "owner"), eq(memberships.status, "active")));
  return rows.map((r) => r.id);
}

export async function platformOverview() {
  return withSystem(async (tx) => {
    const [[c], [u], [t], [ai], [st]] = await Promise.all([
      tx
        .select({ total: count(), active: sql<number>`count(*) filter (where ${companies.status} = 'active')::int`, recent: sql<number>`count(*) filter (where ${companies.createdAt} > ${since30d()})::int` })
        .from(companies),
      tx.select({ n: count() }).from(users),
      tx.select({ n: count() }).from(supportTickets).where(eq(supportTickets.status, "open")),
      tx.select({ n: sql<number>`coalesce(sum(${aiUsage.tokensIn} + ${aiUsage.tokensOut}), 0)::bigint` }).from(aiUsage).where(gt(aiUsage.createdAt, since30d())),
      tx.select({ n: sql<number>`coalesce(sum(${documents.sizeBytes}), 0)::bigint` }).from(documents).where(isNull(documents.deletedAt)),
    ]);
    return { companies: c.total, activeCompanies: Number(c.active), newCompanies: Number(c.recent), users: u.n, openTickets: t.n, aiTokens30d: Number(ai.n), storageBytes: Number(st.n) };
  });
}

/** Liste des entreprises avec leur usage (membres, chantiers, stockage, IA sur 30 jours). */
export async function listCompanies(filter: { q?: string | null; status?: string | null } = {}) {
  return withSystem(async (tx) => {
    const where = and(
      filter.q ? or(ilike(companies.name, `%${filter.q}%`), ilike(companies.siret, `%${filter.q}%`)) : undefined,
      filter.status === "active" || filter.status === "suspended" ? eq(companies.status, filter.status) : undefined,
    );
    const rows = await tx
      .select({
        id: companies.id,
        name: companies.name,
        siret: companies.siret,
        status: companies.status,
        createdAt: companies.createdAt,
        planName: plans.name,
        subscriptionStatus: subscriptions.status,
        members: sql<number>`(select count(*) from memberships m where m.company_id = ${companies.id} and m.status = 'active')::int`,
        sites: sql<number>`(select count(*) from sites s where s.company_id = ${companies.id} and s.deleted_at is null)::int`,
        storageBytes: sql<number>`(select coalesce(sum(d.size_bytes), 0) from documents d where d.company_id = ${companies.id} and d.deleted_at is null)::bigint`,
        aiTokens30d: sql<number>`(select coalesce(sum(a.tokens_in + a.tokens_out), 0) from ai_usage a where a.company_id = ${companies.id} and a.created_at > ${since30d()})::bigint`,
        lastActivity: sql<Date | null>`(select max(l.created_at) from audit_logs l where l.company_id = ${companies.id} and l.actor <> 'platform_admin')`,
      })
      .from(companies)
      .leftJoin(plans, eq(plans.id, companies.planId))
      .leftJoin(subscriptions, eq(subscriptions.companyId, companies.id))
      .where(where)
      .orderBy(desc(companies.createdAt))
      .limit(200);
    return rows.map((r) => ({ ...r, storageBytes: Number(r.storageBytes), aiTokens30d: Number(r.aiTokens30d) }));
  });
}

export async function companyDetail(companyId: string) {
  const id = parse(zId, companyId);
  return withSystem(async (tx) => {
    const [c] = await tx.select().from(companies).where(eq(companies.id, id));
    if (!c) throw notFound("Entreprise");
    const [sub] = await tx.select().from(subscriptions).where(eq(subscriptions.companyId, id));
    const [plan] = c.planId ? await tx.select().from(plans).where(eq(plans.id, c.planId)) : [];
    const roles = await tx.select({ role: memberships.role, n: count() }).from(memberships).where(and(eq(memberships.companyId, id), eq(memberships.status, "active"))).groupBy(memberships.role);
    // Seuls les contacts des patrons sont visibles (facturation, support) : pas la liste nominative des salariés.
    const owners = await tx
      .select({ name: users.name, email: users.email, totp: users.totpEnabled })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(and(eq(memberships.companyId, id), eq(memberships.role, "owner"), eq(memberships.status, "active")));
    const [usage] = await tx
      .select({
        sites: sql<number>`(select count(*) from sites s where s.company_id = ${id} and s.deleted_at is null)::int`,
        documents: sql<number>`(select count(*) from documents d where d.company_id = ${id} and d.deleted_at is null)::int`,
        storageBytes: sql<number>`(select coalesce(sum(d.size_bytes), 0) from documents d where d.company_id = ${id} and d.deleted_at is null)::bigint`,
        aiTokens30d: sql<number>`(select coalesce(sum(a.tokens_in + a.tokens_out), 0) from ai_usage a where a.company_id = ${id} and a.created_at > ${since30d()})::bigint`,
        agentRuns30d: sql<number>`(select count(*) from agent_runs r where r.company_id = ${id} and r.created_at > ${since30d()})::int`,
      })
      .from(sql`(select 1) as x`);
    const tickets = await tx.select().from(supportTickets).where(eq(supportTickets.companyId, id)).orderBy(desc(supportTickets.createdAt)).limit(20);
    const grants = await tx
      .select({ g: supportAccessGrants, adminName: users.name })
      .from(supportAccessGrants)
      .innerJoin(users, eq(users.id, supportAccessGrants.adminUserId))
      .where(eq(supportAccessGrants.companyId, id))
      .orderBy(desc(supportAccessGrants.createdAt))
      .limit(20);
    const trail = await tx
      .select({ l: auditLogs, adminName: users.name })
      .from(auditLogs)
      .leftJoin(users, eq(users.id, auditLogs.userId))
      .where(and(eq(auditLogs.companyId, id), eq(auditLogs.actor, "platform_admin")))
      .orderBy(desc(auditLogs.createdAt))
      .limit(30);
    return {
      company: c,
      plan: plan ?? null,
      subscription: sub ?? null,
      roles,
      owners,
      usage: { ...usage, storageBytes: Number(usage.storageBytes), aiTokens30d: Number(usage.aiTokens30d) },
      tickets,
      grants,
      trail,
    };
  });
}

/** Lien d'abonnement envoyé aux patrons par email : dans l'application mobile, ni prix ni lien d'achat. */
export async function sendSubscriptionLink(admin: PlatformAdmin, companyId: string) {
  const id = parse(zId, companyId);
  if (!(await offerOf("subscription")).open) throw new AppError("Ouvrez d'abord le paiement de l'abonnement, page Formules", "conflict");
  if (!(await rateLimit(`sublink:${id}`, 3, 86400_000))) throw new AppError("Lien déjà envoyé trois fois aujourd'hui", "limit");
  const { company, owners } = await companyDetail(id);
  if (!owners.length) throw new AppError("Aucun patron actif", "conflict");
  let sent = 0, reason = "";
  for (const o of owners) {
    const r = await sendEmail({
      to: o.email,
      onBehalfOf: id,
      subject: "Votre abonnement BTP IA",
      text: `Bonjour ${o.name},\n\nVous pouvez choisir la formule de ${company.name} sur notre site, par carte ou par prélèvement sur votre IBAN :\n${appUrl()}/settings/billing\n\nConnectez-vous avec votre compte habituel. Le paiement se fait sur la page sécurisée de Stripe, et vous pouvez arrêter quand vous voulez depuis cette même page.\n\nL'équipe BTP IA`,
    });
    if (r.sent) sent++;
    else reason = r.reason;
  }
  if (!sent) throw new AppError(`Email non envoyé : ${reason}`, "conflict");
  await withSystem((tx) => audit(tx, admin, id, "billing.link_sent", { sent }));
  return sent;
}

/** Fin de l'essai gratuit d'une entreprise : prolongé, écourté, ou sans limite si la date est vide. */
export async function setTrialEnd(admin: PlatformAdmin, input: { companyId: string; date?: string | null }) {
  const d = parse(z.object({ companyId: zId, date: z.iso.date().nullish() }), input);
  await withSystem(async (tx) => {
    const [c] = await tx.update(companies).set({ trialEndsAt: d.date ? new Date(`${d.date}T23:59:59Z`) : null, trialNotice: null }).where(eq(companies.id, d.companyId)).returning({ id: companies.id });
    if (!c) throw notFound("Entreprise");
    await audit(tx, admin, d.companyId, "platform.trial_changed", { date: d.date ?? null });
  });
}

const statusInput = z.object({ companyId: zId, status: z.enum(["active", "suspended"]), reason: zOptText(500) });

export async function setCompanyStatus(admin: PlatformAdmin, input: z.input<typeof statusInput>) {
  const d = parse(statusInput, input);
  if (d.status === "suspended" && !d.reason) throw new AppError("Indiquez le motif de la suspension", "invalid");
  return withSystem(async (tx) => {
    const [c] = await tx
      .update(companies)
      .set(d.status === "suspended" ? { status: "suspended", suspendedAt: new Date(), suspendedReason: d.reason } : { status: "active", suspendedAt: null, suspendedReason: null })
      .where(eq(companies.id, d.companyId))
      .returning({ id: companies.id });
    if (!c) throw notFound("Entreprise");
    await audit(tx, admin, d.companyId, d.status === "suspended" ? "platform.company_suspended" : "platform.company_reactivated", { reason: d.reason });
  });
}

const subInput = z.object({
  companyId: zId,
  planId: zId.nullable(),
  status: z.enum(["trialing", "active", "past_due", "cancelled"]),
  currentPeriodEnd: z.iso.date().nullish(),
});

export async function setCompanySubscription(admin: PlatformAdmin, input: z.input<typeof subInput>) {
  const d = parse(subInput, input);
  return withSystem(async (tx) => {
    const [c] = await tx.select({ id: companies.id }).from(companies).where(eq(companies.id, d.companyId));
    if (!c) throw notFound("Entreprise");
    if (d.planId) {
      const [p] = await tx.select({ id: plans.id }).from(plans).where(eq(plans.id, d.planId));
      if (!p) throw notFound("Formule");
    }
    await tx.update(companies).set({ planId: d.planId }).where(eq(companies.id, d.companyId));
    const periodEnd = d.currentPeriodEnd ? new Date(`${d.currentPeriodEnd}T23:59:59Z`) : null;
    if (d.planId) {
      await tx
        .insert(subscriptions)
        .values({ companyId: d.companyId, planId: d.planId, status: d.status, currentPeriodEnd: periodEnd })
        .onConflictDoUpdate({ target: subscriptions.companyId, set: { planId: d.planId, status: d.status, currentPeriodEnd: periodEnd, updatedAt: new Date() } });
    } else {
      await tx.delete(subscriptions).where(eq(subscriptions.companyId, d.companyId));
    }
    await audit(tx, admin, d.companyId, "platform.subscription_changed", { planId: d.planId, status: d.status, currentPeriodEnd: d.currentPeriodEnd ?? null });
  });
}

/* ---------- Formules ---------- */

const moduleKeys = MODULES.map((m) => m.key) as [string, ...string[]];
const planInput = z.object({
  id: zId.nullish(),
  code: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{2,30}$/, "code : lettres minuscules, chiffres et tirets"),
  name: zText(80),
  priceMonthlyCents: z.number().int().min(0).max(10_000_000),
  modules: z.array(z.enum(moduleKeys)).default([]),
  maxUsers: z.number().int().min(1).max(100_000).nullish(),
  maxStorageMb: z.number().int().min(1).max(10_000_000).nullish(),
  maxAiTokensMonthly: z.number().int().min(0).max(2_000_000_000).nullish(),
  maxWhatsappMonthly: z.number().int().min(0).max(1_000_000).nullish(),
  maxVoiceMinutes: z.number().int().min(0).max(100_000).nullish(),
  active: z.boolean().default(true),
  quote: z.boolean().default(false), // sur devis : prix de départ, jamais vendu en ligne
});

export const listPlans = () => withSystem((tx) => tx.select().from(plans).orderBy(plans.priceMonthlyCents));

export async function savePlan(admin: PlatformAdmin, input: z.input<typeof planInput>) {
  const d = parse(planInput, input);
  const values = {
    code: d.code,
    name: d.name,
    priceMonthlyCents: d.priceMonthlyCents,
    modules: d.modules,
    maxUsers: d.maxUsers ?? null,
    maxStorageMb: d.maxStorageMb ?? null,
    maxAiTokensMonthly: d.maxAiTokensMonthly ?? null,
    maxWhatsappMonthly: d.maxWhatsappMonthly ?? null,
    maxVoiceMinutes: d.maxVoiceMinutes ?? null,
    active: d.active,
    features: { quote: d.quote },
  };
  return withSystem(async (tx) => {
    const [dup] = await tx.select({ id: plans.id }).from(plans).where(eq(plans.code, d.code));
    if (dup && dup.id !== d.id) throw new AppError("Ce code de formule existe déjà", "conflict");
    const [p] = d.id
      ? await tx.update(plans).set({ ...values, updatedAt: new Date() }).where(eq(plans.id, d.id)).returning()
      : await tx.insert(plans).values(values).returning();
    if (!p) throw notFound("Formule");
    await audit(tx, admin, null, "platform.plan_saved", { planId: p.id, code: p.code });
    return p;
  });
}

/* ---------- Tickets ---------- */

export async function listTickets(status?: string | null) {
  return withSystem((tx) =>
    tx
      .select({ t: supportTickets, companyName: companies.name, authorName: users.name })
      .from(supportTickets)
      .leftJoin(companies, eq(companies.id, supportTickets.companyId))
      .leftJoin(users, eq(users.id, supportTickets.userId))
      .where(status && ["open", "answered", "closed"].includes(status) ? eq(supportTickets.status, status) : undefined)
      .orderBy(supportTickets.status, desc(supportTickets.updatedAt))
      .limit(200),
  );
}

export async function getTicketAdmin(ticketId: string) {
  const id = parse(zId, ticketId);
  return withSystem(async (tx) => {
    const [row] = await tx
      .select({ t: supportTickets, companyName: companies.name, authorName: users.name })
      .from(supportTickets)
      .leftJoin(companies, eq(companies.id, supportTickets.companyId))
      .leftJoin(users, eq(users.id, supportTickets.userId))
      .where(eq(supportTickets.id, id));
    if (!row) throw notFound("Ticket");
    const thread = await tx
      .select({ m: supportTicketMessages, authorName: users.name })
      .from(supportTicketMessages)
      .leftJoin(users, eq(users.id, supportTicketMessages.authorUserId))
      .where(eq(supportTicketMessages.ticketId, id))
      .orderBy(supportTicketMessages.createdAt);
    return { ...row, thread };
  });
}

const replyInput = z.object({ ticketId: zId, body: zText(5000), close: z.boolean().default(false) });

export async function replyTicketAdmin(admin: PlatformAdmin, input: z.input<typeof replyInput>) {
  const d = parse(replyInput, input);
  return withSystem(async (tx) => {
    const [t] = await tx.select().from(supportTickets).where(eq(supportTickets.id, d.ticketId));
    if (!t) throw notFound("Ticket");
    await tx.insert(supportTicketMessages).values({ ticketId: t.id, authorUserId: admin.userId, fromPlatform: true, body: d.body });
    await tx.update(supportTickets).set({ status: d.close ? "closed" : "answered", updatedAt: new Date() }).where(eq(supportTickets.id, t.id));
    if (t.companyId && t.userId) {
      await notify(tx, t.companyId, [t.userId], { type: "support_reply", title: `Réponse du support : ${t.subject}`, link: `/aide#ticket-${t.id}` });
    }
    await audit(tx, admin, t.companyId, "platform.ticket_replied", { close: d.close }, { type: "support_ticket", id: t.id });
  });
}

export async function setTicketStatusAdmin(admin: PlatformAdmin, ticketId: string, status: string) {
  const d = parse(z.object({ id: zId, status: z.enum(["open", "answered", "closed"]) }), { id: ticketId, status });
  return withSystem(async (tx) => {
    const [t] = await tx.update(supportTickets).set({ status: d.status, updatedAt: new Date() }).where(eq(supportTickets.id, d.id)).returning();
    if (!t) throw notFound("Ticket");
    await audit(tx, admin, t.companyId, "platform.ticket_status", { status: d.status }, { type: "support_ticket", id: t.id });
  });
}

/** Photo jointe à une demande : envoyée exprès à l'équipe, elle ne demande pas d'accès aux données de l'entreprise. */
export async function readTicketFileAdmin(ticketId: string) {
  const [t] = await withSystem((tx) => tx.select({ key: supportTickets.fileKey, mime: supportTickets.fileMime }).from(supportTickets).where(eq(supportTickets.id, parse(zId, ticketId))));
  if (!t?.key) throw notFound("Photo");
  return { mime: t.mime ?? "application/octet-stream", bytes: await storage().get(t.key) };
}

/* ---------- Accès support ---------- */

const accessInput = z.object({ companyId: zId, reason: zText(500), durationHours: z.number().int().min(1).max(72), ticketId: zId.nullish() });

/** Demande d'accès : rien n'est lisible tant que le patron n'a pas accepté. */
export async function requestSupportAccess(admin: PlatformAdmin, input: z.input<typeof accessInput>) {
  const d = parse(accessInput, input);
  return withSystem(async (tx) => {
    const [c] = await tx.select({ id: companies.id }).from(companies).where(eq(companies.id, d.companyId));
    if (!c) throw notFound("Entreprise");
    const [open] = await tx
      .select({ id: supportAccessGrants.id })
      .from(supportAccessGrants)
      .where(
        and(
          eq(supportAccessGrants.companyId, d.companyId),
          eq(supportAccessGrants.adminUserId, admin.userId),
          isNull(supportAccessGrants.refusedAt),
          isNull(supportAccessGrants.revokedAt),
          or(isNull(supportAccessGrants.approvedAt), gt(supportAccessGrants.expiresAt, new Date())),
        ),
      );
    if (open) throw new AppError("Une demande est déjà en attente ou un accès est en cours pour cette entreprise", "conflict");
    const [g] = await tx.insert(supportAccessGrants).values({ companyId: d.companyId, adminUserId: admin.userId, reason: d.reason, durationHours: d.durationHours, ticketId: d.ticketId ?? null }).returning();
    await notify(tx, d.companyId, await ownerIds(tx, d.companyId), { type: "support_access_request", title: "Le support BTP IA demande un accès temporaire", body: `${d.reason} (durée demandée : ${d.durationHours} h)`, link: "/aide#acces", priority: 1 });
    await audit(tx, admin, d.companyId, "platform.support_access_requested", { reason: d.reason, durationHours: d.durationHours }, { type: "support_access", id: g.id });
    return g;
  });
}

export async function activeGrant(tx: Tx, admin: PlatformAdmin, companyId: string) {
  const [g] = await tx
    .select()
    .from(supportAccessGrants)
    .where(
      and(
        eq(supportAccessGrants.companyId, companyId),
        eq(supportAccessGrants.adminUserId, admin.userId),
        isNull(supportAccessGrants.revokedAt),
        gt(supportAccessGrants.expiresAt, new Date()),
      ),
    )
    .orderBy(desc(supportAccessGrants.expiresAt))
    .limit(1);
  return g ?? null;
}

/**
 * Vue support en lecture seule, ouverte seulement avec un accès accordé et non expiré.
 * Chaque consultation est journalisée chez l'entreprise (visible par le patron).
 */
export async function supportView(admin: PlatformAdmin, companyId: string) {
  const id = parse(zId, companyId);
  return withSystem(async (tx) => {
    const grant = await activeGrant(tx, admin, id);
    if (!grant) throw new AppError("Aucun accès support en cours pour cette entreprise", "forbidden");
    await audit(tx, admin, id, "platform.support_view", { grantId: grant.id });
    const [c] = await tx.select({ settings: companies.settings, trades: companies.trades }).from(companies).where(eq(companies.id, id));
    const members = await tx
      .select({ name: users.name, role: memberships.role, status: memberships.status, totp: users.totpEnabled, since: memberships.createdAt })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(eq(memberships.companyId, id))
      .orderBy(memberships.role);
    const [counts] = await tx
      .select({
        sites: sql<number>`(select count(*) from ${sites} where ${sites.companyId} = ${id} and ${sites.deletedAt} is null)::int`,
        quotes: sql<number>`(select count(*) from ${quotes} where ${quotes.companyId} = ${id})::int`,
        invoices: sql<number>`(select count(*) from ${invoices} where ${invoices.companyId} = ${id})::int`,
      })
      .from(sql`(select 1) as x`);
    const events = await tx
      .select({ action: auditLogs.action, actor: auditLogs.actor, agent: auditLogs.agent, entityType: auditLogs.entityType, createdAt: auditLogs.createdAt })
      .from(auditLogs)
      .where(eq(auditLogs.companyId, id))
      .orderBy(desc(auditLogs.createdAt))
      .limit(40);
    const failures = {
      agents: await tx
        .select({ agent: agentRuns.agent, error: agentRuns.error, createdAt: agentRuns.createdAt })
        .from(agentRuns)
        .where(and(eq(agentRuns.companyId, id), eq(agentRuns.status, "error")))
        .orderBy(desc(agentRuns.createdAt))
        .limit(10),
      automations: await tx
        .select({ status: automationRuns.status, error: automationRuns.error, createdAt: automationRuns.createdAt })
        .from(automationRuns)
        .where(and(eq(automationRuns.companyId, id), eq(automationRuns.status, "failed")))
        .orderBy(desc(automationRuns.createdAt))
        .limit(10),
    };
    const openAlerts = await tx
      .select({ title: alerts.title, severity: alerts.severity, createdAt: alerts.createdAt })
      .from(alerts)
      .where(and(eq(alerts.companyId, id), eq(alerts.status, "open")))
      .orderBy(desc(alerts.createdAt))
      .limit(20);
    // Coordonnées bancaires masquées même en mode support.
    const settings = { ...c.settings, legal: c.settings.legal ? { ...c.settings.legal, iban: c.settings.legal.iban ? "••••" : null } : undefined };
    return { grant, settings, trades: c.trades, members, counts, events, failures, openAlerts };
  });
}
