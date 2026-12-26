import "server-only";
import { z } from "zod";
import { and, desc, eq, gte, like, lt } from "drizzle-orm";
import { withTenant } from "../db";
import { auditLogs, memberPermissionOverrides, memberships, rolePermissions, users } from "../db/schema";
import { record } from "../events/record";
import { AppError, forbidden, notFound } from "../lib/errors";
import { grantOf, requirePerm, type Ctx } from "../permissions";
import { PERMISSIONS, ROLE_DEFAULTS, type Grant, type Permission, type Role } from "../permissions/catalog";
import { parse, read, zDate, zId } from "./_base";

/**
 * Niveaux 2 et 7 : personnalisation des rôles par l'entreprise et exceptions individuelles.
 * Garde-fous anti-escalade : le rôle patron n'est jamais modifiable ; seul le patron accorde la gestion
 * des permissions ; un administrateur ne peut pas donner un droit qu'il n'a pas lui-même, ni se modifier.
 */

export const EDITABLE_ROLES = ["admin", "office", "site_manager", "worker", "subcontractor", "client"] as const satisfies Role[];
export const PERM_VALUES = ["default", "none", "all", "assigned", "own"] as const;
export type PermValue = (typeof PERM_VALUES)[number];
const PERM_KEYS = Object.keys(PERMISSIONS) as Permission[];

const toValue = (g: Grant | null | undefined): PermValue => (!g ? "default" : g.allowed ? g.scope : "none");
export const describe = (g: Grant | null | undefined) => (!g || !g.allowed ? "none" : g.scope);

function guard(ctx: Ctx, perm: Permission, value: PermValue) {
  if (value === "default" || value === "none") return;
  if (perm === "admin.permissions" && ctx.role !== "owner") throw forbidden("Seul le patron peut accorder la gestion des permissions");
  if (ctx.role !== "owner") {
    const mine = grantOf(ctx, perm);
    if (!mine) throw forbidden(`Vous ne pouvez pas accorder un droit que vous n'avez pas : ${PERMISSIONS[perm].label}`);
    if (mine.scope !== "all" && value === "all") throw forbidden(`Portée trop large pour : ${PERMISSIONS[perm].label}`);
  }
}

export async function roleMatrix(ctx: Ctx, role: Role) {
  requirePerm(ctx, "admin.permissions");
  const custom = await read(ctx, (tx) => tx.select().from(rolePermissions).where(eq(rolePermissions.role, role)));
  return PERM_KEYS.map((perm) => {
    const c = custom.find((r) => r.permission === perm);
    return { perm, label: PERMISSIONS[perm].label, module: PERMISSIONS[perm].module, def: describe(ROLE_DEFAULTS[role][perm]), value: toValue(c ? { allowed: c.allowed, scope: c.scope as Grant["scope"] } : null) };
  });
}

const valuesSchema = z.record(z.string(), z.enum(PERM_VALUES));

async function applyValues(
  ctx: Ctx,
  values: Record<string, PermValue>,
  current: Map<string, PermValue>,
  write: (perm: Permission, value: PermValue) => Promise<void>,
) {
  const changed: Record<string, PermValue> = {};
  for (const perm of PERM_KEYS) {
    const v = values[perm];
    if (!v || v === (current.get(perm) ?? "default")) continue;
    guard(ctx, perm, v);
    await write(perm, v);
    changed[perm] = v;
  }
  return changed;
}

export async function saveRoleMatrix(ctx: Ctx, roleInput: string, valuesInput: unknown) {
  requirePerm(ctx, "admin.permissions");
  const role = parse(z.enum(EDITABLE_ROLES), roleInput);
  const values = parse(valuesSchema, valuesInput);
  if (role === "admin" && ctx.role !== "owner") throw forbidden("Seul le patron modifie le rôle administrateur");
  const current = new Map((await roleMatrix(ctx, role)).map((r) => [r.perm, r.value]));
  return withTenant(ctx.companyId, async (tx) => {
    const changed = await applyValues(ctx, values, current, async (perm, v) => {
      await tx.delete(rolePermissions).where(and(eq(rolePermissions.role, role), eq(rolePermissions.permission, perm)));
      if (v !== "default") await tx.insert(rolePermissions).values({ companyId: ctx.companyId, role, permission: perm, allowed: v !== "none", scope: v === "none" ? "all" : v });
    });
    if (Object.keys(changed).length) await record(tx, ctx, { type: "permissions.role_changed", entityType: "role", payload: { role, changed } });
    return Object.keys(changed).length;
  });
}

async function loadMember(ctx: Ctx, membershipId: string) {
  const id = parse(zId, membershipId);
  const [m] = await withTenant(ctx.companyId, (tx) =>
    tx.select({ id: memberships.id, role: memberships.role, name: users.name }).from(memberships).innerJoin(users, eq(users.id, memberships.userId)).where(and(eq(memberships.id, id), eq(memberships.companyId, ctx.companyId))),
  );
  if (!m) throw notFound("Membre");
  return m;
}

export async function memberMatrix(ctx: Ctx, membershipId: string) {
  requirePerm(ctx, "admin.permissions");
  const m = await loadMember(ctx, membershipId);
  const overrides = await read(ctx, (tx) => tx.select().from(memberPermissionOverrides).where(eq(memberPermissionOverrides.membershipId, m.id)));
  const roleCustom = await read(ctx, (tx) => tx.select().from(rolePermissions).where(eq(rolePermissions.role, m.role)));
  return {
    member: m,
    rows: PERM_KEYS.map((perm) => {
      const o = overrides.find((r) => r.permission === perm);
      const rc = roleCustom.find((r) => r.permission === perm);
      const roleGrant = rc ? { allowed: rc.allowed, scope: rc.scope as Grant["scope"] } : ROLE_DEFAULTS[m.role as Role][perm];
      return { perm, label: PERMISSIONS[perm].label, module: PERMISSIONS[perm].module, def: describe(roleGrant), value: toValue(o ? { allowed: o.allowed, scope: o.scope as Grant["scope"] } : null) };
    }),
  };
}

export async function saveMemberOverrides(ctx: Ctx, membershipId: string, valuesInput: unknown) {
  requirePerm(ctx, "admin.permissions");
  const values = parse(valuesSchema, valuesInput);
  const { member, rows } = await memberMatrix(ctx, membershipId);
  if (member.role === "owner") throw forbidden("Les droits du patron ne se modifient pas");
  if (member.id === ctx.membershipId) throw forbidden("Vous ne pouvez pas modifier vos propres droits");
  if (member.role === "admin" && ctx.role !== "owner") throw forbidden("Seul le patron modifie les droits d'un administrateur");
  const current = new Map(rows.map((r) => [r.perm, r.value]));
  return withTenant(ctx.companyId, async (tx) => {
    const changed = await applyValues(ctx, values, current, async (perm, v) => {
      await tx.delete(memberPermissionOverrides).where(and(eq(memberPermissionOverrides.membershipId, member.id), eq(memberPermissionOverrides.permission, perm)));
      if (v !== "default") await tx.insert(memberPermissionOverrides).values({ companyId: ctx.companyId, membershipId: member.id, permission: perm, allowed: v !== "none", scope: v === "none" ? "all" : v });
    });
    if (Object.keys(changed).length) await record(tx, ctx, { type: "permissions.member_changed", entityType: "membership", entityId: member.id, payload: { changed } });
    return Object.keys(changed).length;
  });
}

/* ---------- Journal d'activité ---------- */

const auditFilter = z.object({
  actor: z.enum(["user", "ai", "system", "platform_admin"]).nullish(),
  action: z.string().trim().max(60).regex(/^[a-z_.]*$/, "action invalide").nullish(),
  from: zDate.nullish(),
  to: zDate.nullish(),
  page: z.number().int().min(1).max(1000).default(1),
});

export async function listAudit(ctx: Ctx, input: z.input<typeof auditFilter>) {
  requirePerm(ctx, "audit.read");
  const f = parse(auditFilter, input);
  const PAGE = 50;
  if (f.from && f.to && f.from > f.to) throw new AppError("La date de début dépasse la date de fin", "invalid");
  return read(ctx, async (tx) => {
    const rows = await tx
      .select({ l: auditLogs, userName: users.name })
      .from(auditLogs)
      .leftJoin(users, eq(users.id, auditLogs.userId))
      .where(
        and(
          eq(auditLogs.companyId, ctx.companyId),
          f.actor ? eq(auditLogs.actor, f.actor) : undefined,
          f.action ? like(auditLogs.action, `${f.action}%`) : undefined,
          f.from ? gte(auditLogs.createdAt, new Date(`${f.from}T00:00:00`)) : undefined,
          f.to ? lt(auditLogs.createdAt, new Date(new Date(`${f.to}T00:00:00`).getTime() + 86400000)) : undefined,
        ),
      )
      .orderBy(desc(auditLogs.createdAt))
      .limit(PAGE + 1)
      .offset((f.page - 1) * PAGE);
    return { rows: rows.slice(0, PAGE), hasMore: rows.length > PAGE, page: f.page };
  });
}
