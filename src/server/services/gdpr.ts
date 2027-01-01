import "server-only";
import { and, eq, getTableColumns, ne, or, sql } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { db, withSystem, withTenant } from "../db";
import * as schema from "../db/schema";
import { aiConversations, aiMessages, auditLogs, callNotes, calls, memberships, messages, notifications, passkeys, pushSubscriptions, sessions, taskComments, timeEntries, users, workerCertifications, workers } from "../db/schema";
import { record } from "../events/record";
import { verifyPassword, hashPassword } from "../auth/password";
import { randomToken } from "../lib/crypto";
import { AppError, forbidden } from "../lib/errors";
import type { Ctx } from "../permissions";

/**
 * RGPD : portabilité (exports JSON) et effacement du compte personnel.
 * Les pièces comptables (factures, avoirs, paiements) restent conservées 10 ans par l'entreprise (obligation légale) :
 * un compte supprimé est anonymisé, les documents de l'entreprise ne sont pas détruits.
 */

const EXCLUDED_TABLES = new Set(["sessions", "passkeys", "push_subscriptions", "sync_mutations", "domain_events", "number_sequences", "rate_limits", "invitations", "support_access_grants", "memberships"]);
const SECRET_COLUMNS = new Set(["token_hash", "secrets", "password_hash", "totp_secret_enc", "storage_key", "proof_key", "file_key", "client_mutation_id", "code_hash", "presented_pdf", "signed_pdf", "drawing", "logo", "offer_sdp", "answer_sdp"]);
const MAX_ROWS = 50_000;

function tenantTables() {
  return (Object.values(schema) as unknown[])
    .filter((t): t is PgTable => t instanceof PgTable)
    .map((t) => ({ t, cfg: getTableConfig(t) }))
    .filter(({ cfg }) => cfg.columns.some((c) => c.name === "company_id") && !EXCLUDED_TABLES.has(cfg.name));
}

const strip = (rows: Record<string, unknown>[]) => rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !SECRET_COLUMNS.has(k.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`)))));

/** Export complet de l'entreprise (patron uniquement). Fichiers : métadonnées seulement, téléchargeables un à un. */
export async function exportCompany(ctx: Ctx) {
  if (ctx.role !== "owner") throw forbidden("Seul le patron peut exporter toutes les données de l'entreprise");
  const [company] = await withSystem((tx) => tx.select().from(schema.companies).where(eq(schema.companies.id, ctx.companyId)));
  const members = await db
    .select({ name: users.name, email: users.email, role: memberships.role, status: memberships.status, since: memberships.createdAt })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(eq(memberships.companyId, ctx.companyId));
  const tables: Record<string, unknown[]> = {};
  await withTenant(ctx.companyId, async (tx) => {
    for (const { t, cfg } of tenantTables()) {
      const rows = (await tx
        // Colonnes écartées dès la requête : un devis signé pèse deux PDF.
        .select(Object.fromEntries(Object.entries(getTableColumns(t)).filter(([, c]) => !SECRET_COLUMNS.has(c.name))))
        .from(t)
        .where(sql`company_id = ${ctx.companyId}`)
        .limit(MAX_ROWS)) as Record<string, unknown>[];
      if (rows.length) tables[cfg.name] = rows;
    }
    await record(tx, ctx, { type: "company.exported", payload: { tables: Object.keys(tables).length } });
  });
  return { format: "btp-pro-export", version: 1, exportedAt: new Date().toISOString(), company, members, tables };
}

/** Export des données personnelles de l'utilisateur, toutes entreprises confondues. */
export async function exportMe(userId: string) {
  const [u] = await db.select({ id: users.id, email: users.email, name: users.name, phone: users.phone, totpEnabled: users.totpEnabled, createdAt: users.createdAt }).from(users).where(eq(users.id, userId));
  if (!u) throw new AppError("Compte introuvable", "not_found");
  const mems = await db.select({ companyId: memberships.companyId, membershipId: memberships.id, role: memberships.role, status: memberships.status, company: schema.companies.name, since: memberships.createdAt }).from(memberships).innerJoin(schema.companies, eq(schema.companies.id, memberships.companyId)).where(eq(memberships.userId, userId));
  const companies = [];
  for (const m of mems) {
    companies.push(
      await withTenant(m.companyId, async (tx) => {
        const worker = await tx.select().from(workers).where(eq(workers.membershipId, m.membershipId));
        return {
          company: m.company,
          role: m.role,
          status: m.status,
          since: m.since,
          workerProfile: strip(worker as Record<string, unknown>[]),
          timeEntries: worker.length ? await tx.select().from(timeEntries).where(eq(timeEntries.workerId, worker[0].id)).limit(MAX_ROWS) : [],
          messages: await tx.select({ body: messages.body, createdAt: messages.createdAt, channelId: messages.channelId }).from(messages).where(eq(messages.authorMembershipId, m.membershipId)).limit(MAX_ROWS),
          calls: await tx.select({ outgoing: sql<boolean>`${calls.callerMembershipId} = ${m.membershipId}`, video: calls.video, status: calls.status, createdAt: calls.createdAt, answeredAt: calls.answeredAt, endedAt: calls.endedAt }).from(calls).where(or(eq(calls.callerMembershipId, m.membershipId), eq(calls.calleeMembershipId, m.membershipId))).limit(MAX_ROWS),
          // Appels écrits : ses propres phrases et le brief. Celles de l'autre personne sont ses données à elle.
          writtenCalls: (await tx.select({ n: callNotes }).from(callNotes).innerJoin(calls, eq(calls.id, callNotes.callId)).where(or(eq(calls.callerMembershipId, m.membershipId), eq(calls.calleeMembershipId, m.membershipId))).limit(MAX_ROWS)).map(({ n }) => ({ createdAt: n.createdAt, agreedAt: n.agreedAt, summary: n.summary, points: n.points, myWords: n.lines.filter((l) => l.by === m.membershipId).map((l) => ({ at: new Date(l.at), text: l.text })) })),
          taskComments: await tx.select({ body: taskComments.body, createdAt: taskComments.createdAt, taskId: taskComments.taskId }).from(taskComments).where(eq(taskComments.userId, userId)).limit(MAX_ROWS),
          certifications: worker.length ? strip((await tx.select().from(workerCertifications).where(eq(workerCertifications.workerId, worker[0].id))) as Record<string, unknown>[]) : [],
          notifications: await tx.select({ title: notifications.title, body: notifications.body, createdAt: notifications.createdAt }).from(notifications).where(eq(notifications.userId, userId)).limit(MAX_ROWS),
          aiConversations: await tx
            .select({ title: aiConversations.title, role: aiMessages.role, content: aiMessages.content, at: aiMessages.createdAt })
            .from(aiMessages)
            .innerJoin(aiConversations, eq(aiConversations.id, aiMessages.conversationId))
            .where(eq(aiConversations.userId, userId))
            .limit(MAX_ROWS),
          activity: await tx.select({ action: auditLogs.action, at: auditLogs.createdAt, ip: auditLogs.ip }).from(auditLogs).where(and(eq(auditLogs.companyId, m.companyId), eq(auditLogs.userId, userId))).limit(MAX_ROWS),
        };
      }),
    );
  }
  const loginSessions = await db.select({ createdAt: sessions.createdAt, ip: sessions.ip, userAgent: sessions.userAgent, expiresAt: sessions.expiresAt }).from(sessions).where(eq(sessions.userId, userId));
  const quickLogins = await db.select({ device: passkeys.device, createdAt: passkeys.createdAt, lastUsedAt: passkeys.lastUsedAt }).from(passkeys).where(eq(passkeys.userId, userId));
  return { format: "btp-pro-personal-export", version: 1, exportedAt: new Date().toISOString(), profile: u, sessions: loginSessions, quickLogins, companies };
}

/**
 * Suppression du compte personnel : refusée si l'utilisateur est le seul patron d'une entreprise active
 * (il doit d'abord nommer un autre patron ou fermer l'entreprise avec le support).
 */
/** Nom d'une entreprise dont la personne est le seul patron : son compte ne part qu'avec elle. */
export async function onlyOwnerSomewhere(userId: string): Promise<string | null> {
  const [r] = await db
    .select({ name: schema.companies.name })
    .from(memberships)
    .innerJoin(schema.companies, eq(schema.companies.id, memberships.companyId))
    .where(and(eq(memberships.userId, userId), eq(memberships.role, "owner"), eq(memberships.status, "active"), sql`not exists (select 1 from memberships o where o.company_id = ${memberships.companyId} and o.role = 'owner' and o.status = 'active' and o.user_id <> ${userId})`))
    .limit(1);
  return r?.name ?? null;
}

export async function deleteMyAccount(userId: string, password: string, confirm: string) {
  if (confirm.trim().toUpperCase() !== "SUPPRIMER") throw new AppError("Tapez SUPPRIMER pour confirmer", "invalid");
  const [u] = await db.select().from(users).where(eq(users.id, userId));
  if (!u) throw new AppError("Compte introuvable", "not_found");
  if (!(await verifyPassword(u.passwordHash, password))) throw new AppError("Mot de passe incorrect", "invalid");
  if (u.isPlatformAdmin) throw new AppError("Retirez d'abord le rôle d'administrateur plateforme", "conflict");
  const owned = await db.select({ companyId: memberships.companyId }).from(memberships).where(and(eq(memberships.userId, userId), eq(memberships.role, "owner"), eq(memberships.status, "active")));
  for (const o of owned) {
    const [other] = await db
      .select({ id: memberships.id })
      .from(memberships)
      .where(and(eq(memberships.companyId, o.companyId), eq(memberships.role, "owner"), eq(memberships.status, "active"), ne(memberships.userId, userId)))
      .limit(1);
    if (!other) throw new AppError("Vous êtes le seul patron d'une entreprise : nommez un autre patron ou demandez la fermeture de l'entreprise au support avant de supprimer votre compte.", "conflict");
  }
  const mems = await db.select({ id: memberships.id, companyId: memberships.companyId }).from(memberships).where(eq(memberships.userId, userId));
  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({ email: `supprime-${u.id}@invalid.local`, name: "Compte supprimé", phone: null, passwordHash: await hashPassword(randomToken()), totpSecretEnc: null, totpEnabled: false, lastCompanyId: null, failedLogins: 0, lockedUntil: null, updatedAt: new Date() })
      .where(eq(users.id, userId));
    await tx.update(memberships).set({ status: "disabled", updatedAt: new Date() }).where(eq(memberships.userId, userId));
    await tx.delete(sessions).where(eq(sessions.userId, userId));
    await tx.delete(passkeys).where(eq(passkeys.userId, userId));
    await tx.delete(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
  });
  for (const m of mems) {
    await withTenant(m.companyId, async (tx) => {
      await tx.delete(notifications).where(eq(notifications.userId, userId));
      await tx.insert(auditLogs).values({ companyId: m.companyId, userId, actor: "user", action: "account.deleted" });
    });
  }
}
