import "server-only";
import { and, eq, ne } from "drizzle-orm";
import { withSystem } from "../db";
import { memberships, passkeys, pushSubscriptions, sessions, workers } from "../db/schema";
import { AppError, forbidden, notFound } from "../lib/errors";
import { requirePerm, type Ctx } from "../permissions";
import { mutate, parse, read, zId } from "./_base";
import { record } from "../events/record";
import { pushWipe } from "./push";

/**
 * Appareils d'une personne : les déconnecter coupe l'accès tout de suite, et fait effacer ce qu'ils gardaient pour le hors ligne
 * (par une notification si elles sont activées, sinon dès que l'appareil retrouve du réseau, au plus tard après 7 jours).
 */
async function cut(ctx: Ctx, userId: string, keepSession: string | null, keepEndpoint: string | null) {
  // Sur toutes les entreprises de la personne pour elle-même ; un responsable n'agit que dans la sienne.
  const own = userId === ctx.userId;
  const { subs, n } = await withSystem(async (tx) => {
    const mine = own ? eq(sessions.userId, userId) : and(eq(sessions.userId, userId), eq(sessions.companyId, ctx.companyId));
    const gone = await tx.delete(sessions).where(and(mine, keepSession ? ne(sessions.id, keepSession) : undefined)).returning({ id: sessions.id });
    // Une clé peut suivre la personne sur plusieurs appareils (trousseau iCloud, Google) : elles partent toutes, le mot de passe en refait une.
    await tx.delete(passkeys).where(eq(passkeys.userId, userId));
    const scope = and(eq(pushSubscriptions.userId, userId), own ? undefined : eq(pushSubscriptions.companyId, ctx.companyId), keepEndpoint ? ne(pushSubscriptions.endpoint, keepEndpoint) : undefined);
    return { subs: await tx.delete(pushSubscriptions).where(scope).returning(), n: gone.length };
  });
  pushWipe(subs);
  return n;
}

export async function otherSessions(ctx: Ctx, sessionId: string) {
  const rows = await withSystem((tx) => tx.select({ id: sessions.id, at: sessions.createdAt, agent: sessions.userAgent, until: sessions.expiresAt }).from(sessions).where(and(eq(sessions.userId, ctx.userId), ne(sessions.id, sessionId))));
  return rows.filter((r) => r.until > new Date()).sort((a, b) => b.at.getTime() - a.at.getTime()).map(({ id, at, agent }) => ({ id, at, name: deviceName(agent) }));
}
export const deviceName = (ua: string | null) => {
  const a = ua ?? "";
  const kind = /iPhone/.test(a) ? "iPhone" : /iPad/.test(a) ? "iPad" : /Android/.test(a) ? "Téléphone Android" : /Windows/.test(a) ? "Ordinateur Windows" : /Macintosh/.test(a) ? "Mac" : "Appareil";
  return /BTPIA-App/.test(a) ? `${kind}, application BTP IA` : kind;
};

export async function disconnectOthers(ctx: Ctx, sessionId: string, endpoint: string | null) {
  const n = await cut(ctx, ctx.userId, sessionId, endpoint);
  await mutate(ctx, (tx) => record(tx, ctx, { type: "member.devices_cut", entityType: "membership", entityId: ctx.membershipId }));
  return n;
}

/** Téléphone perdu ou volé d'un membre : il est déconnecté partout, et garde son compte pour se reconnecter sur un autre. */
export async function cutDevices(ctx: Ctx, workerId: string) {
  requirePerm(ctx, "team.write");
  if (ctx.role !== "owner" && ctx.role !== "admin") throw forbidden("Seule la direction peut déconnecter les appareils d'un membre");
  const id = parse(zId, workerId);
  const [m] = await read(ctx, (tx) => tx.select({ id: memberships.id, role: memberships.role, userId: memberships.userId }).from(workers).innerJoin(memberships, eq(memberships.id, workers.membershipId)).where(and(eq(workers.id, id), eq(memberships.companyId, ctx.companyId))));
  if (!m) throw notFound("Compte");
  if (m.userId === ctx.userId) throw new AppError("Pour vos propres appareils, passez par Paramètres, Cet appareil", "conflict");
  if (m.role === "owner" || (m.role === "admin" && ctx.role !== "owner")) throw forbidden("Seul le patron peut faire cela");
  const n = await cut(ctx, m.userId, null, null);
  await mutate(ctx, (tx) => record(tx, ctx, { type: "member.devices_cut", entityType: "membership", entityId: m.id }));
  return n;
}
