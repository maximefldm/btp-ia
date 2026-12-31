import "server-only";
import { z } from "zod";
import { and, desc, eq, gt, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { withSystem, type Tx } from "../db";
import { callNotes, calls, memberships, siteAssignments, sites, users, workers } from "../db/schema";
import { accessibleSiteIds, can, requirePerm, type Ctx } from "../permissions";
import type { Role } from "../permissions/catalog";
import { AppError, forbidden, notFound } from "../lib/errors";
import { notify } from "../events/processor";
import { parse, read, zId } from "./_base";
import { NOTE_OVER } from "@/lib/call-notes";
import { RING_SECONDS } from "@/lib/calls";

/**
 * Appels voix et vidéo entre membres d'une même entreprise.
 * Le serveur met les deux appareils en relation ; la conversation va ensuite de l'un à l'autre, chiffrée, sans aucun son gardé.
 * L'historique n'est visible que des deux personnes concernées, pas de la direction.
 * Écrire un appel est à part, avec l'accord des deux : voir call-notes.ts.
 */
type Call = typeof calls.$inferSelect;

const STAFF = ["owner", "admin", "office", "site_manager", "worker"] satisfies Role[];
const OFFICE: string[] = ["owner", "admin", "office"];
/** Sans nouvelle d'un des deux appareils depuis ce délai, l'appel est terminé. */
const SILENT_MS = 90_000;
const OWN_SILENT_MS = 12_000;
const ago = (ms: number) => new Date(Date.now() - ms);

/** Droit d'écrire des messages = droit d'appeler. Un client passe par la conversation de son chantier. */
export const canCall = (ctx: Ctx) => ctx.role !== "client" && can(ctx, "messaging.write");
function requireCall(ctx: Ctx) {
  requirePerm(ctx, "messaging.write");
  if (ctx.role === "client") throw forbidden("Les appels sont réservés à l'équipe");
}

/** Toute l'équipe s'appelle librement. Un sous-traitant joint la direction, le bureau et les personnes de ses chantiers. */
async function reachable(tx: Tx, ctx: Ctx, only?: string) {
  const rows = await tx
    .select({ membershipId: memberships.id, userId: users.id, name: users.name, role: memberships.role, job: workers.jobTitle, workerId: workers.id })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .leftJoin(workers, and(eq(workers.membershipId, memberships.id), isNull(workers.deletedAt)))
    .where(and(eq(memberships.companyId, ctx.companyId), eq(memberships.status, "active"), inArray(memberships.role, [...STAFF, "subcontractor"]), only ? eq(memberships.id, only) : undefined))
    .orderBy(users.name);
  const others = [...new Map(rows.filter((r) => r.membershipId !== ctx.membershipId).map((r) => [r.membershipId, r])).values()];
  if (ctx.role !== "subcontractor") return others;
  const siteIds = await accessibleSiteIds(tx, ctx, "messaging.write");
  if (siteIds === null) return others;
  const near = new Set<string | null>();
  if (siteIds.length) {
    (await tx.select({ id: siteAssignments.workerId }).from(siteAssignments).where(inArray(siteAssignments.siteId, siteIds))).forEach((r) => near.add(r.id));
    (await tx.select({ id: sites.managerEmployeeId }).from(sites).where(inArray(sites.id, siteIds))).forEach((r) => near.add(r.id));
  }
  return others.filter((r) => OFFICE.includes(r.role) || (r.workerId && near.has(r.workerId)));
}

export async function listCallable(ctx: Ctx) {
  requireCall(ctx);
  const rows = await read(ctx, (tx) => reachable(tx, ctx));
  return rows.map(({ membershipId, name, role, job }) => ({ membershipId, name, role, job }));
}

/** La personne d'une conversation directe ou d'une fiche, si on peut l'appeler. */
export async function callableMember(ctx: Ctx, membershipId: string | null | undefined) {
  if (!canCall(ctx) || !membershipId || membershipId === ctx.membershipId) return null;
  const [p] = await read(ctx, (tx) => reachable(tx, ctx, membershipId));
  return p ? { membershipId: p.membershipId, name: p.name } : null;
}

const mine = (ctx: Ctx) => or(eq(calls.callerMembershipId, ctx.membershipId), eq(calls.calleeMembershipId, ctx.membershipId));

export async function callHistory(ctx: Ctx) {
  requireCall(ctx);
  return read(ctx, async (tx) => {
    const rows = await tx.select().from(calls).where(and(mine(ctx), or(eq(calls.status, "ended"), eq(calls.status, "missed"), eq(calls.status, "declined"), eq(calls.status, "busy")))).orderBy(desc(calls.createdAt)).limit(30);
    const ids = [...new Set(rows.map((c) => (c.callerMembershipId === ctx.membershipId ? c.calleeMembershipId : c.callerMembershipId)))];
    const names = ids.length ? await tx.select({ id: memberships.id, name: users.name }).from(memberships).innerJoin(users, eq(users.id, memberships.userId)).where(and(eq(memberships.companyId, ctx.companyId), inArray(memberships.id, ids))) : [];
    const written = new Set(rows.length ? (await tx.select({ id: callNotes.callId }).from(callNotes).where(and(inArray(callNotes.callId, rows.map((c) => c.id)), inArray(callNotes.status, NOTE_OVER)))).map((n) => n.id) : []);
    return rows.map((c) => {
      const outgoing = c.callerMembershipId === ctx.membershipId;
      const other = outgoing ? c.calleeMembershipId : c.callerMembershipId;
      return { id: c.id, written: written.has(c.id), outgoing, membershipId: other, name: names.find((n) => n.id === other)?.name ?? "Ancien collègue", video: c.video, status: c.status, at: c.createdAt, seconds: c.answeredAt && c.endedAt ? Math.max(0, Math.round((c.endedAt.getTime() - c.answeredAt.getTime()) / 1000)) : null };
    });
  });
}

const ringing = (c: Pick<Call, "status" | "createdAt">) => c.status === "ringing" && c.createdAt > ago((RING_SECONDS + 5) * 1000);
const live = (c: Call) => ringing(c) || (c.status === "active" && c.callerSeenAt > ago(SILENT_MS) && (c.calleeSeenAt ?? c.answeredAt ?? c.createdAt) > ago(SILENT_MS));
const wipe = { offerSdp: null, answerSdp: null };

async function missed(tx: Tx, c: Pick<Call, "companyId" | "callerMembershipId" | "calleeMembershipId">) {
  const people = await tx.select({ id: memberships.id, userId: users.id, name: users.name }).from(memberships).innerJoin(users, eq(users.id, memberships.userId)).where(and(eq(memberships.companyId, c.companyId), inArray(memberships.id, [c.callerMembershipId, c.calleeMembershipId])));
  const to = people.find((p) => p.id === c.calleeMembershipId);
  const from = people.find((p) => p.id === c.callerMembershipId);
  if (to && from) await notify(tx, c.companyId, [to.userId], { type: "call", title: `Appel manqué de ${from.name}`, link: "/messages/appels" });
}

export const startInput = z.object({ to: zId, device: zId, video: z.boolean().default(false) });

/** Lance un appel. Deux appels croisés ou deux appareils ne peuvent pas ouvrir deux conversations pour la même personne. */
export async function startCall(ctx: Ctx, input: unknown) {
  requireCall(ctx);
  const d = parse(startInput, input);
  return read(ctx, async (tx) => {
    const [to] = await reachable(tx, ctx, d.to);
    if (!to) throw notFound("Collègue");
    for (const id of [ctx.membershipId, to.membershipId].sort()) await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${id}, 7))`);
    const people = [ctx.membershipId, to.membershipId];
    const open = (await tx.select().from(calls).where(and(inArray(calls.status, ["ringing", "active"]), or(inArray(calls.callerMembershipId, people), inArray(calls.calleeMembershipId, people))))).filter(live);
    const has = (c: Call, id: string) => c.callerMembershipId === id || c.calleeMembershipId === id;
    if (open.some((c) => c.callerMembershipId === to.membershipId && c.calleeMembershipId === ctx.membershipId && c.status === "ringing")) throw new AppError(`${to.name} vous appelle en ce moment : décrochez`, "conflict");
    // Application fermée ou téléphone redémarré en plein appel : on peut rappeler sans attendre, l'ancien appel est clos.
    const silent = (c: Call) => c.status === "active" && (c.callerMembershipId === ctx.membershipId ? c.callerSeenAt : (c.calleeSeenAt ?? c.createdAt)) < ago(OWN_SILENT_MS);
    const dead = open.filter((c) => has(c, ctx.membershipId) && silent(c));
    if (dead.length) await tx.update(calls).set({ status: "ended", endedAt: new Date(), ...wipe }).where(inArray(calls.id, dead.map((c) => c.id)));
    const current = open.filter((c) => !dead.includes(c));
    if (current.some((c) => has(c, ctx.membershipId))) throw new AppError("Vous êtes déjà en appel", "conflict");
    const busy = current.some((c) => has(c, to.membershipId));
    const [c] = await tx
      .insert(calls)
      .values({ companyId: ctx.companyId, callerMembershipId: ctx.membershipId, calleeMembershipId: to.membershipId, video: d.video, callerDevice: d.device, ...(busy ? { status: "busy", endedAt: new Date() } : {}) })
      .returning();
    if (busy) await missed(tx, c);
    return { id: c.id, busy, name: to.name, userId: to.userId, video: c.video };
  });
}

/** Appel qui sonne chez la personne connectée. */
export async function incomingCall(ctx: Ctx) {
  if (!canCall(ctx)) return null;
  return read(ctx, async (tx) => {
    const [c] = await tx
      .select({ id: calls.id, video: calls.video, name: users.name, status: calls.status, createdAt: calls.createdAt })
      .from(calls)
      .innerJoin(memberships, eq(memberships.id, calls.callerMembershipId))
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(and(eq(calls.calleeMembershipId, ctx.membershipId), eq(calls.status, "ringing"), eq(memberships.companyId, ctx.companyId)))
      .orderBy(desc(calls.createdAt))
      .limit(1);
    return c && ringing(c) ? { id: c.id, video: c.video, name: c.name } : null;
  });
}

export async function loadCall(tx: Tx, ctx: Ctx, id: string) {
  const [c] = await tx.select().from(calls).where(and(eq(calls.id, parse(zId, id)), mine(ctx))).for("update");
  if (!c) throw notFound("Appel");
  return { c, caller: c.callerMembershipId === ctx.membershipId };
}

/** L'appel est-il à la personne connectée ? */
export const ownCall = (ctx: Ctx, id: string) => read(ctx, async (tx) => (await loadCall(tx, ctx, id)).c.id);

/** État d'un appel pour l'un des deux appareils : c'est aussi le signe de vie de celui-ci. */
export async function callState(ctx: Ctx, id: string, device: string) {
  return read(ctx, async (tx) => {
    const { c, caller } = await loadCall(tx, ctx, id);
    if (caller ? c.callerDevice !== device : c.calleeDevice && c.calleeDevice !== device) return { status: "elsewhere" as const };
    if (["ringing", "active"].includes(c.status) && !live(c)) return { status: c.status === "ringing" ? "missed" : "ended" };
    if (c.status === "ringing" && !caller) return { status: c.status };
    if (c.status === "ringing" || c.status === "active") await tx.update(calls).set(caller ? { callerSeenAt: new Date() } : { calleeSeenAt: new Date() }).where(eq(calls.id, c.id));
    return caller ? { status: c.status, rev: c.answerRev, sdp: c.answerSdp } : { status: c.status, rev: c.offerRev, sdp: c.offerSdp };
  });
}

const sdp = { rev: z.number().int().min(1).max(500), sdp: z.string().min(10).max(60_000) };
export const callAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("accept"), device: zId }),
  z.object({ action: z.literal("sdp"), device: zId, ...sdp }),
  z.object({ action: z.literal("end"), device: zId }),
]);

export async function updateCall(ctx: Ctx, id: string, input: unknown) {
  const d = parse(callAction, input);
  if (d.action === "accept") requireCall(ctx); // un accès retiré ne raccroche pas : il empêche de décrocher
  return read(ctx, async (tx) => {
    const { c, caller } = await loadCall(tx, ctx, id);
    const now = new Date();
    const set = (v: Partial<typeof calls.$inferInsert>) => tx.update(calls).set(v).where(eq(calls.id, c.id));
    if (d.action === "accept") {
      if (caller || !ringing(c)) throw new AppError(c.status === "active" ? "Appel pris sur un autre appareil" : "L'appel est terminé", "conflict");
      await set({ status: "active", calleeDevice: d.device, answeredAt: now, calleeSeenAt: now });
      return { ok: true, rang: true };
    }
    // Un autre appareil peut refuser l'appel tant qu'il sonne, jamais toucher à une conversation prise ailleurs.
    const owner = caller ? c.callerDevice : c.calleeDevice;
    if (owner ? owner !== d.device : d.action !== "end") throw new AppError("Appel pris sur un autre appareil", "conflict");
    if (d.action === "sdp") {
      if (!live(c)) throw new AppError("L'appel est terminé", "conflict");
      if (caller) await set({ offerRev: d.rev, offerSdp: d.sdp, callerSeenAt: now });
      else await set({ answerRev: d.rev, answerSdp: d.sdp, calleeSeenAt: now });
      return { ok: true };
    }
    if (c.status === "active") await set({ status: "ended", endedAt: now, ...wipe });
    else if (c.status === "ringing") {
      await set({ status: caller ? "missed" : "declined", endedAt: now, ...wipe });
      if (caller) await missed(tx, c);
    }
    return { ok: true, over: c.status === "active", missed: c.status === "ringing" && caller, rang: c.status === "ringing" };
  });
}

/** Téléphone éteint ou page fermée sans raccrocher : l'appel est clos et la personne prévenue qu'on l'a cherchée. */
export async function closeStaleCalls() {
  return withSystem(async (tx) => {
    const lost = await tx.update(calls).set({ status: "missed", endedAt: new Date(), ...wipe }).where(and(eq(calls.status, "ringing"), lt(calls.createdAt, ago((RING_SECONDS + 5) * 1000)))).returning();
    for (const c of lost) await missed(tx, c);
    await tx
      .update(calls)
      .set({ status: "ended", endedAt: sql`least(${calls.callerSeenAt}, coalesce(${calls.calleeSeenAt}, ${calls.answeredAt}))`, ...wipe })
      .where(and(eq(calls.status, "active"), or(lt(calls.callerSeenAt, ago(SILENT_MS)), lt(sql`coalesce(${calls.calleeSeenAt}, ${calls.answeredAt})`, ago(SILENT_MS)))));
    return lost.length;
  });
}

// ---------- Sonnerie dans l'application ouverte ----------

type Ring = { id: string; membershipId: string };
const LOOK_MS = 2000;
const g = globalThis as unknown as { btpRings?: { listeners: Set<(r: Ring) => void>; timer: ReturnType<typeof setInterval> | null; busy: boolean } };
const rings = (g.btpRings ??= { listeners: new Set(), timer: null, busy: false });

/**
 * Prévient les flux ouverts qu'un appel sonne. Une seule lecture toutes les 2 secondes par instance, quel que soit
 * le nombre de personnes connectées : LISTEN ne traverse pas le pooler de la base en ligne.
 */
export function onRing(fn: (r: Ring) => void) {
  rings.listeners.add(fn);
  rings.timer ??= setInterval(async () => {
    if (rings.busy) return;
    rings.busy = true;
    try {
      const rows = await withSystem((tx) => tx.select({ id: calls.id, membershipId: calls.calleeMembershipId }).from(calls).where(and(eq(calls.status, "ringing"), gt(calls.createdAt, ago(RING_SECONDS * 1000)))).limit(500));
      for (const r of rows) for (const l of rings.listeners) l(r);
    } catch (e) {
      console.error("[appels]", (e as Error).message);
    } finally {
      rings.busy = false;
    }
  }, LOOK_MS);
  return () => {
    rings.listeners.delete(fn);
    if (!rings.listeners.size && rings.timer) {
      clearInterval(rings.timer);
      rings.timer = null;
    }
  };
}
