import "server-only";
import { cache } from "react";
import { and, eq, inArray, isNull, or, sql, type SQLWrapper } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { withTenant, type Tx } from "../db";
import {
  agencies,
  clients,
  companies,
  memberPermissionOverrides,
  memberships,
  plans,
  resourceShares,
  rolePermissions,
  siteAssignments,
  sites,
  subscriptions,
  users,
  workers,
  type CompanySettings,
} from "../db/schema";
import type { AssistantTrust } from "@/lib/assistant-trust";
import { forbidden, AppError } from "../lib/errors";
import { subscribed } from "../lib/trial";
import { PERMISSIONS, ROLE_DEFAULTS, type Grant, type Permission, type Role } from "./catalog";

export interface Ctx {
  userId: string;
  userName: string;
  companyId: string;
  companyName: string;
  membershipId: string;
  role: Role;
  workerId: string | null;
  actor: "user" | "ai" | "system";
  agent?: string;
  grants: Map<string, Grant>;
  disabledModules: Set<string>;
  settings: CompanySettings;
  /** Ce que la personne laisse faire seul à son assistant. Absent tant qu'elle n'a pas choisi. */
  trust?: AssistantTrust;
  /** Parties de l'accueil masquées par la personne. */
  dashboardHidden?: string[];
  /** Accord de la personne pour l'envoi de données à une IA extérieure, demandé dans l'application du téléphone. */
  aiConsent?: "yes" | "no";
  /** Automatisations déjà déclenchées en amont (garde anti-boucle, recopiée sur chaque événement produit). */
  automationChain?: string[];
  /** Fin de l'essai gratuit, tant qu'aucun abonnement n'est pris. */
  trialEndsAt?: Date;
  /** Essai terminé : seules les pages de paiement, d'export et de fermeture acceptent encore ce contexte. */
  locked?: boolean;
  /** Travail lancé par le texte d'un tiers : toute écriture attend un accord, y compris dans une mission déléguée. */
  requireApproval?: boolean;
}

/** Direction de l'entreprise : patron et administrateurs. */
export const isLeader = (ctx: Pick<Ctx, "role">) => ctx.role === "owner" || ctx.role === "admin";

/**
 * Résolution des 7 niveaux :
 * 1 entreprise (statut, formule, modules désactivés) → 2 rôle (défauts + personnalisation entreprise)
 * → 3 module (clé de permission) → 4 chantier (scope assigned) → 5 ressource (resource_shares)
 * → 6 champ (field.*) → 7 exception individuelle (overrides, prioritaire).
 */
export async function loadCtx(userId: string, companyId: string, opts: { evenLocked?: boolean } = {}): Promise<Ctx> {
  // Appelé à chaque page : tout est lu en une seule requête.
  const { row, plan, custom, overrides, workerId } = await withTenant(companyId, async (tx) => {
    const list = (q: SQLWrapper) => sql<{ permission: string; allowed: boolean; scope: string }[]>`(select coalesce(json_agg(x), '[]') from ${q} x)`;
    const grant = { permission: rolePermissions.permission, allowed: rolePermissions.allowed, scope: rolePermissions.scope };
    const own = { permission: memberPermissionOverrides.permission, allowed: memberPermissionOverrides.allowed, scope: memberPermissionOverrides.scope };
    const [r] = await tx
      .select({
        m: memberships,
        c: companies,
        u: users,
        plan: plans.modules,
        sub: sql<string | null>`(select ${subscriptions.status} from ${subscriptions} where ${subscriptions.companyId} = ${companies.id})`,
        custom: list(tx.select(grant).from(rolePermissions).where(sql`${rolePermissions.role} = ${memberships.role}`)),
        overrides: list(tx.select(own).from(memberPermissionOverrides).where(sql`${memberPermissionOverrides.membershipId} = ${memberships.id}`)),
        workerId: sql<string | null>`(select ${workers.id} from ${workers} where ${workers.membershipId} = ${memberships.id} and ${workers.deletedAt} is null limit 1)`,
      })
      .from(memberships)
      .innerJoin(companies, eq(companies.id, memberships.companyId))
      .innerJoin(users, eq(users.id, memberships.userId))
      .leftJoin(plans, eq(plans.id, companies.planId))
      .where(and(eq(memberships.userId, userId), eq(memberships.companyId, companyId), eq(memberships.status, "active")))
      .limit(1);
    return { row: r, plan: r?.plan, custom: r?.custom ?? [], overrides: r?.overrides ?? [], workerId: r?.workerId ?? null };
  });
  if (!row) throw new AppError("Accès à cette entreprise refusé", "forbidden");
  if (row.c.status !== "active") throw new AppError("Ce compte entreprise est suspendu", "suspended");
  const trialEndsAt = subscribed(row.sub) ? undefined : (row.c.trialEndsAt ?? undefined);
  // Relu seulement une fois l'essai fini : aucune requête de plus pour les autres.
  const locked = !!trialEndsAt && trialEndsAt <= new Date() && (await (await import("../services/sale-settings")).offerOf("subscription")).open;
  if (locked && !opts.evenLocked) throw new AppError("L'accès de cette entreprise est en pause", "trial_ended");

  const role = row.m.role as Role;
  const disabled = new Set(row.c.settings.disabledModules ?? []);
  if (plan?.length) for (const k of Object.values(PERMISSIONS).map((p) => p.module)) if (!plan.includes(k)) disabled.add(k);

  const grants = new Map<string, Grant>(Object.entries(ROLE_DEFAULTS[role]) as [string, Grant][]);
  for (const c of custom) grants.set(c.permission, { allowed: c.allowed, scope: c.scope as Grant["scope"] });
  for (const o of overrides) grants.set(o.permission, { allowed: o.allowed, scope: o.scope as Grant["scope"] });
  // Le patron garde toujours la gestion des permissions (anti-verrouillage).
  if (role === "owner") grants.set("admin.permissions", { allowed: true, scope: "all" });

  // Accord refusé : plus aucune fonction d'IA pour cette personne, quel que soit son rôle.
  if (row.m.preferences.aiConsent === "no") grants.set("ai.use", { allowed: false, scope: "all" });

  return {
    userId,
    userName: row.u.name,
    companyId,
    companyName: row.c.name,
    membershipId: row.m.id,
    role,
    workerId,
    actor: "user",
    grants,
    disabledModules: disabled,
    settings: row.c.settings,
    trust: row.m.preferences.assistantTrust,
    dashboardHidden: row.m.preferences.dashboardHidden,
    aiConsent: row.m.preferences.aiConsent,
    trialEndsAt,
    locked,
  };
}

export function grantOf(ctx: Ctx, perm: Permission): Grant | null {
  const def = PERMISSIONS[perm];
  if (ctx.disabledModules.has(def.module)) return null;
  const g = ctx.grants.get(perm);
  return g?.allowed ? g : null;
}

export const can = (ctx: Ctx, perm: Permission) => grantOf(ctx, perm) !== null;

export function requirePerm(ctx: Ctx, perm: Permission): Grant {
  const g = grantOf(ctx, perm);
  if (!g) throw forbidden(`Permission manquante : ${PERMISSIONS[perm].label}`);
  return g;
}

/** Mémoire d'un seul affichage de page. Hors affichage (action, API, tâche de fond), React ne garde rien : la lecture est refaite à chaque fois. */
const pageMemo = cache((ctx: Ctx): { ctx: Ctx; ids?: Promise<string[]> } => ({ ctx }));

/** Chantiers accessibles (niveau 4 + 5). null = tous les chantiers de l'entreprise. */
export async function accessibleSiteIds(tx: Tx, ctx: Ctx, perm: Permission): Promise<string[] | null> {
  const g = requirePerm(ctx, perm);
  if (g.scope === "all") return null;
  return [...(await (pageMemo(ctx).ids ??= ownSiteIds(tx, ctx)))];
}

async function ownSiteIds(tx: Tx, ctx: Ctx): Promise<string[]> {
  // Une seule requête, une branche par façon d'avoir accès.
  const by: SQLWrapper[] = [
    tx.select({ id: resourceShares.resourceId }).from(resourceShares).where(and(eq(resourceShares.membershipId, ctx.membershipId), eq(resourceShares.resourceType, "site"))),
  ];
  if (ctx.workerId) {
    // Établissement : son responsable voit tous ses chantiers ; une secrétaire au périmètre limité, ceux du sien.
    const mine = tx.select({ id: workers.agencyId }).from(workers).where(eq(workers.id, ctx.workerId));
    by.push(
      tx.select({ id: siteAssignments.siteId }).from(siteAssignments).where(eq(siteAssignments.workerId, ctx.workerId)),
      tx.select({ id: sites.id }).from(sites).where(eq(sites.managerEmployeeId, ctx.workerId)),
      tx
        .select({ id: sites.id })
        .from(sites)
        .innerJoin(agencies, eq(agencies.id, sites.agencyId))
        .where(and(isNull(agencies.deletedAt), or(eq(agencies.managerWorkerId, ctx.workerId), ctx.role === "office" ? inArray(agencies.id, mine) : undefined))),
    );
  }
  if (ctx.role === "client") by.push(tx.select({ id: sites.id }).from(sites).innerJoin(clients, eq(clients.id, sites.clientId)).where(eq(clients.portalMembershipId, ctx.membershipId)));
  const { rows } = await tx.execute<{ id: string }>(sql`select x.id from (${sql.join(by.map((q) => sql`${q}`), sql` union `)}) as x(id)`);
  return rows.map((r) => r.id);
}

export async function assertSiteAccess(tx: Tx, ctx: Ctx, perm: Permission, siteId: string) {
  const ids = await accessibleSiteIds(tx, ctx, perm);
  // Périmètre complet : le chantier doit quand même exister dans l'entreprise. Une clé étrangère seule accepterait celui d'une autre.
  const known = ids ? ids.includes(siteId) : (await tx.select({ id: sites.id }).from(sites).where(and(eq(sites.id, siteId), eq(sites.companyId, ctx.companyId)))).length > 0;
  if (!known) throw forbidden("Ce chantier ne vous est pas accessible");
}

/** Filtre SQL réutilisable sur une colonne site_id selon le périmètre. */
export function siteFilter(col: AnyPgColumn, ids: string[] | null) {
  if (ids === null) return undefined;
  if (ids.length === 0) return sql`false`;
  return inArray(col, ids);
}

/** Niveau 6 : masque les champs sensibles non autorisés. */
export function redact<T extends Record<string, unknown>>(ctx: Ctx, row: T, fields: Partial<Record<Permission, (keyof T)[]>>): T {
  const out = { ...row };
  for (const [perm, keys] of Object.entries(fields) as [Permission, (keyof T)[]][]) {
    if (!can(ctx, perm)) for (const k of keys) (out as Record<keyof T, unknown>)[k] = null;
  }
  return out;
}

/** Vérifie si une ressource (document, canal...) est partagée explicitement au membre. */
export async function isShared(tx: Tx, ctx: Ctx, type: string, resourceId: string) {
  const rows = await tx
    .select({ id: resourceShares.id })
    .from(resourceShares)
    .where(and(eq(resourceShares.membershipId, ctx.membershipId), eq(resourceShares.resourceType, type), eq(resourceShares.resourceId, resourceId)))
    .limit(1);
  return rows.length > 0;
}

/** Page « Scanner » : au moins une chose à y faire (pièce ou photo, ticket, étiquette). */
export const canScan = (ctx: Ctx) => ctx.role !== "subcontractor" && (["documents.write", "expenses.write", "stock.read"] as const).some((p) => can(ctx, p));
