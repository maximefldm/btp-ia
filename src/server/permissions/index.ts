import "server-only";
import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { db, withTenant, type Tx } from "../db";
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
  users,
  workers,
  type CompanySettings,
} from "../db/schema";
import type { AssistantTrust } from "@/lib/assistant-trust";
import { forbidden, AppError } from "../lib/errors";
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
  /** Accord de la personne pour l'envoi de données à une IA extérieure, demandé dans l'application du téléphone. */
  aiConsent?: "yes" | "no";
  /** Automatisations déjà déclenchées en amont (garde anti-boucle, recopiée sur chaque événement produit). */
  automationChain?: string[];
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
export async function loadCtx(userId: string, companyId: string): Promise<Ctx> {
  const [row] = await db
    .select({ m: memberships, c: companies, u: users })
    .from(memberships)
    .innerJoin(companies, eq(companies.id, memberships.companyId))
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(memberships.userId, userId), eq(memberships.companyId, companyId), eq(memberships.status, "active")))
    .limit(1);
  if (!row) throw new AppError("Accès à cette entreprise refusé", "forbidden");
  if (row.c.status !== "active") throw new AppError("Ce compte entreprise est suspendu", "suspended");

  const role = row.m.role as Role;
  const disabled = new Set(row.c.settings.disabledModules ?? []);
  if (row.c.planId) {
    const [plan] = await db.select({ modules: plans.modules }).from(plans).where(eq(plans.id, row.c.planId));
    if (plan && plan.modules.length) {
      for (const k of Object.values(PERMISSIONS).map((p) => p.module)) if (!plan.modules.includes(k)) disabled.add(k);
    }
  }

  const { custom, overrides, workerId } = await withTenant(companyId, async (tx) => ({
    custom: await tx.select().from(rolePermissions).where(eq(rolePermissions.role, role)),
    overrides: await tx.select().from(memberPermissionOverrides).where(eq(memberPermissionOverrides.membershipId, row.m.id)),
    workerId: (await tx.select({ id: workers.id }).from(workers).where(and(eq(workers.membershipId, row.m.id), isNull(workers.deletedAt))).limit(1))[0]?.id ?? null,
  }));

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
    aiConsent: row.m.preferences.aiConsent,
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

/** Chantiers accessibles (niveau 4 + 5). null = tous les chantiers de l'entreprise. */
export async function accessibleSiteIds(tx: Tx, ctx: Ctx, perm: Permission): Promise<string[] | null> {
  const g = requirePerm(ctx, perm);
  if (g.scope === "all") return null;
  const ids = new Set<string>();
  if (ctx.workerId) {
    const rows = await tx.select({ id: siteAssignments.siteId }).from(siteAssignments).where(eq(siteAssignments.workerId, ctx.workerId));
    rows.forEach((r) => ids.add(r.id));
    const managed = await tx.select({ id: sites.id }).from(sites).where(eq(sites.managerEmployeeId, ctx.workerId));
    managed.forEach((r) => ids.add(r.id));
    // Établissement : son responsable voit tous ses chantiers ; une secrétaire au périmètre limité, ceux du sien.
    const mine = tx.select({ id: workers.agencyId }).from(workers).where(eq(workers.id, ctx.workerId));
    const branch = await tx
      .select({ id: sites.id })
      .from(sites)
      .innerJoin(agencies, eq(agencies.id, sites.agencyId))
      .where(and(isNull(agencies.deletedAt), or(eq(agencies.managerWorkerId, ctx.workerId), ctx.role === "office" ? inArray(agencies.id, mine) : undefined)));
    branch.forEach((r) => ids.add(r.id));
  }
  if (ctx.role === "client") {
    const rows = await tx
      .select({ id: sites.id })
      .from(sites)
      .innerJoin(clients, eq(clients.id, sites.clientId))
      .where(eq(clients.portalMembershipId, ctx.membershipId));
    rows.forEach((r) => ids.add(r.id));
  }
  const shared = await tx
    .select({ id: resourceShares.resourceId })
    .from(resourceShares)
    .where(and(eq(resourceShares.membershipId, ctx.membershipId), eq(resourceShares.resourceType, "site")));
  shared.forEach((r) => ids.add(r.id));
  return [...ids];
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
