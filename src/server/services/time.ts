import "server-only";
import { z } from "zod";
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, ne, notInArray, or, sql } from "drizzle-orm";
import type { Tx } from "../db";
import { sites, tasks, timeEntries, workers } from "../db/schema";
import { accessibleSiteIds, assertSiteAccess, can, grantOf, requirePerm, siteFilter, type Ctx } from "../permissions";
import { record } from "../events/record";
import { AppError, forbidden, notFound } from "../lib/errors";
import { assertRefs, mutate, parse, read, zDate, zId, zOptText } from "./_base";

const TZ = "Europe/Paris";

/** Décalage (ms) du fuseau de Paris à un instant donné. */
function parisOffset(at: number) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(at)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - at;
}
/** « 2026-12-19 » + « 08:30 » à Paris → instant UTC. */
export function parisDateTime(date: string, time: string) {
  const [y, m, d] = date.split("-").map(Number);
  const [h, min] = time.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, h, min);
  let t = guess - parisOffset(guess);
  t = guess - parisOffset(t); // second passage : correct autour des changements d'heure
  return new Date(t);
}

/** Jour et heure à Paris d'un instant. */
export function parisDay(d: Date) {
  const s = new Date(d.getTime() + parisOffset(d.getTime())).toISOString();
  return { day: s.slice(0, 10), time: s.slice(11, 16) };
}

const zTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "heure attendue HH:MM");

async function workerRow(tx: Tx, id: string) {
  const [w] = await tx.select().from(workers).where(and(eq(workers.id, id), isNull(workers.deletedAt)));
  if (!w) throw notFound("Salarié");
  return w;
}

/** Pointer pour quelqu'un d'autre demande un droit plus large que « ses propres heures ». */
async function assertCanWriteFor(tx: Tx, ctx: Ctx, workerId: string, siteId: string | null) {
  const g = requirePerm(ctx, "time.write");
  if (workerId === ctx.workerId) {
    if (siteId) await assertSiteAccess(tx, ctx, "sites.read", siteId);
    return;
  }
  if (g.scope === "own") throw forbidden("Vous ne pouvez pointer que vos propres heures");
  if (siteId) await assertSiteAccess(tx, ctx, "time.write", siteId);
  else if (g.scope !== "all") throw forbidden("Précisez le chantier");
}

async function overlaps(tx: Tx, workerId: string, start: Date, end: Date, exceptId?: string) {
  const rows = await tx
    .select({ id: timeEntries.id })
    .from(timeEntries)
    .where(
      and(
        eq(timeEntries.workerId, workerId),
        ne(timeEntries.status, "rejected"),
        exceptId ? ne(timeEntries.id, exceptId) : undefined,
        lt(timeEntries.startedAt, end),
        sql`coalesce(${timeEntries.endedAt}, now()) > ${start.toISOString()}`,
      ),
    )
    .limit(1);
  return rows.length > 0;
}

// ---------- Pointage oublié ----------

/** Au-delà, « Terminer » a été oublié : le pointage est arrêté à une heure estimée, à confirmer. */
export const MAX_SHIFT_HOURS = 14;
const tooLong = (start: Date, end: Date) => end.getTime() - start.getTime() > MAX_SHIFT_HOURS * 3600_000;

/** Journée habituelle de la personne (médiane de ses 20 derniers pointages), sinon 8 h de présence dont 1 h de pause. */
async function usualDay(tx: Tx, workerId: string) {
  const last = await tx
    .select({ s: timeEntries.startedAt, e: timeEntries.endedAt, b: timeEntries.breakMinutes })
    .from(timeEntries)
    .where(and(eq(timeEntries.workerId, workerId), isNotNull(timeEntries.endedAt), inArray(timeEntries.status, ["pending", "validated"])))
    .orderBy(desc(timeEntries.startedAt))
    .limit(20);
  const days = last.map((x) => ({ minutes: Math.round((x.e!.getTime() - x.s.getTime()) / 60_000), pause: x.b })).filter((x) => x.minutes >= 180 && x.minutes <= 12 * 60);
  if (days.length < 3) return { minutes: 480, pause: 60 };
  return days.sort((a, b) => a.minutes - b.minutes)[Math.floor(days.length / 2)];
}

/** Arrête un pointage oublié. Le coût du chantier reste réaliste et la paie attend l'heure confirmée. */
export async function closeForgotten(tx: Tx, open: { id: string; workerId: string; startedAt: Date }) {
  const day = await usualDay(tx, open.workerId);
  const [e] = await tx
    .update(timeEntries)
    .set({ endedAt: new Date(open.startedAt.getTime() + day.minutes * 60_000), breakMinutes: day.pause, status: "to_confirm", updatedAt: new Date() })
    .where(and(eq(timeEntries.id, open.id), isNull(timeEntries.endedAt)))
    .returning();
  return e;
}

const closedPayload = (e: typeof timeEntries.$inferSelect) => ({ workerId: e.workerId, siteId: e.siteId, startedAt: e.startedAt.toISOString() });

/** Fin de journée « HH:MM » : avant l'heure de début, c'est le lendemain (équipe de nuit). */
function shiftEnd(start: Date, date: string, startTime: string, endTime: string) {
  const next = endTime <= startTime ? new Date(Date.parse(`${date}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10) : date;
  const end = parisDateTime(next, endTime);
  if (tooLong(start, end)) throw new AppError(`Cela ferait plus de ${MAX_SHIFT_HOURS} h d'affilée : vérifiez les heures de début et de fin`, "invalid");
  return end;
}

const spell = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${p2(min % 60)}` : ""}`);
const p2 = (n: number) => String(n).padStart(2, "0");
/** La pause fait partie de la présence : elle est toujours plus courte. Le message donne la durée et le maximum. */
function checkBreak(start: Date, end: Date, breakMinutes: number) {
  const present = Math.floor((end.getTime() - start.getTime()) / 60_000);
  if (breakMinutes === 0 || breakMinutes < present) return;
  const since = `Vous avez commencé à ${parisDay(start).time.replace(":", " h ")}, soit ${present < 1 ? "moins d'une minute" : spell(present)} de présence.`;
  throw new AppError(`${since} Une pause de ${spell(breakMinutes)} est donc trop longue : ${present > 1 ? `mettez ${spell(present - 1)} au maximum, ou 0` : "mettez 0"}.`, "invalid");
}

/** Patron et administrateur : personne ne valide leurs propres heures, elles le sont d'office (comme leurs absences). */
const isBoss = (ctx: Ctx) => ctx.role === "owner" || ctx.role === "admin";
const reviewed = (ctx: Ctx, workerId: string) => (isBoss(ctx) && workerId === ctx.workerId ? { status: "validated", validatedBy: ctx.userId } : { status: "pending" });

/** Heure réelle de fin d'un pointage arrêté automatiquement, donnée par la personne ou par son responsable. */
export async function confirmTime(ctx: Ctx, input: unknown) {
  const d = parse(z.object({ id: zId, end: zTime, breakMinutes: z.number().int().min(0).max(600).default(0) }), input);
  return mutate(ctx, async (tx) => {
    const [e] = await tx.select().from(timeEntries).where(eq(timeEntries.id, d.id)).for("update");
    if (!e) throw notFound("Pointage");
    if (e.workerId === ctx.workerId) requirePerm(ctx, "time.write");
    else {
      requirePerm(ctx, "time.validate");
      const ids = await accessibleSiteIds(tx, ctx, "time.validate");
      if (ids !== null && (!e.siteId || !ids.includes(e.siteId))) throw notFound("Pointage");
    }
    if (e.status !== "to_confirm") throw new AppError("Ce pointage a déjà une heure de fin confirmée", "conflict");
    const p = parisDay(e.startedAt);
    const end = shiftEnd(e.startedAt, p.day, p.time, d.end);
    if (end.getTime() > Date.now() + 60_000) throw new AppError("L'heure de fin est dans le futur", "invalid");
    checkBreak(e.startedAt, end, d.breakMinutes);
    if (await overlaps(tx, e.workerId, e.startedAt, end, e.id)) throw new AppError("Ces heures chevauchent un autre pointage", "conflict");
    const [out] = await tx.update(timeEntries).set({ endedAt: end, breakMinutes: d.breakMinutes, ...reviewed(ctx, e.workerId), updatedAt: new Date() }).where(eq(timeEntries.id, e.id)).returning();
    await record(tx, ctx, { type: "time.confirmed", entityType: "time_entry", entityId: e.id, payload: { workerId: e.workerId, siteId: e.siteId, hours: hoursOf(out) } });
    return out;
  });
}

/** Pointages arrêtés automatiquement qui attendent l'heure réelle : les siens, et ceux que la personne valide. */
export async function timeToConfirm(ctx: Ctx) {
  return read(ctx, async (tx) => {
    const ids = can(ctx, "time.validate") ? await accessibleSiteIds(tx, ctx, "time.validate") : [];
    const mine = ctx.workerId ? eq(timeEntries.workerId, ctx.workerId) : undefined;
    const rows = await tx
      .select({ entry: timeEntries, siteName: sites.name, firstName: workers.firstName, lastName: workers.lastName })
      .from(timeEntries)
      .innerJoin(workers, eq(workers.id, timeEntries.workerId))
      .leftJoin(sites, eq(sites.id, timeEntries.siteId))
      .where(and(eq(timeEntries.status, "to_confirm"), ids === null ? undefined : or(mine, siteFilter(timeEntries.siteId, ids))))
      .orderBy(desc(timeEntries.startedAt))
      .limit(50);
    return rows.map((r) => ({ id: r.entry.id, startedAt: r.entry.startedAt, endedAt: r.entry.endedAt!, breakMinutes: r.entry.breakMinutes, siteName: r.siteName, workerName: `${r.firstName} ${r.lastName}`.trim(), mine: r.entry.workerId === ctx.workerId }));
  });
}

// ---------- Pointage en direct ----------

export async function currentEntry(ctx: Ctx) {
  if (!ctx.workerId) return null;
  return read(ctx, async (tx) => {
    const [e] = await tx
      .select({ entry: timeEntries, siteName: sites.name })
      .from(timeEntries)
      .leftJoin(sites, eq(sites.id, timeEntries.siteId))
      .where(and(eq(timeEntries.workerId, ctx.workerId!), isNull(timeEntries.endedAt)))
      .limit(1);
    return e ?? null;
  });
}

/** Heure réelle d'une action faite hors ligne : 72 h maximum dans le passé, jamais dans le futur. */
const zOfflineAt = z.iso
  .datetime({ offset: true })
  .nullish()
  .transform((v) => (v ? new Date(v) : null))
  .refine((d) => !d || (d.getTime() <= Date.now() + 120_000 && d.getTime() >= Date.now() - 72 * 3600_000), "heure hors ligne invalide (72 h maximum)");

export async function clockIn(ctx: Ctx, input: unknown) {
  const d = parse(z.object({ siteId: zId, taskId: zId.nullish(), note: zOptText(500), at: zOfflineAt }), input);
  if (!ctx.workerId) throw new AppError("Votre compte n'est pas relié à une fiche salarié : demandez à votre responsable", "invalid");
  return mutate(ctx, async (tx) => {
    await assertCanWriteFor(tx, ctx, ctx.workerId!, d.siteId);
    await assertRefs(tx, tasks, [d.taskId], "Tâche");
    const [open] = await tx.select().from(timeEntries).where(and(eq(timeEntries.workerId, ctx.workerId!), isNull(timeEntries.endedAt))).for("update");
    if (open && tooLong(open.startedAt, d.at ?? new Date())) {
      const closed = await closeForgotten(tx, open);
      await record(tx, ctx, { type: "time.auto_closed", entityType: "time_entry", entityId: closed.id, payload: closedPayload(closed) });
    } else if (open) throw new AppError("Vous avez déjà un pointage en cours : terminez-le d'abord", "conflict");
    if (d.at) {
      // Pointage hors ligne antidaté : il ne doit pas chevaucher une période déjà pointée.
      const [overlap] = await tx.select({ id: timeEntries.id }).from(timeEntries).where(and(eq(timeEntries.workerId, ctx.workerId!), gt(timeEntries.endedAt, d.at), notInArray(timeEntries.status, ["rejected", "to_confirm"])));
      if (overlap) throw new AppError("Ce pointage chevauche une période déjà enregistrée", "conflict");
    }
    const w = await workerRow(tx, ctx.workerId!);
    const [e] = await tx
      .insert(timeEntries)
      .values({ companyId: ctx.companyId, workerId: w.id, siteId: d.siteId, taskId: d.taskId ?? null, startedAt: d.at ?? new Date(), hourlyCostCents: w.hourlyCostCents ?? ctx.settings.laborHourlyCostCents ?? null, note: d.note })
      .returning();
    await record(tx, ctx, { type: "time.clocked_in", entityType: "time_entry", entityId: e.id, payload: { workerId: w.id, siteId: d.siteId, offline: !!d.at }, audit: false });
    return e;
  });
}

export async function clockOut(ctx: Ctx, input: unknown) {
  const d = parse(z.object({ breakMinutes: z.number().int().min(0).max(600).default(0), note: zOptText(500), at: zOfflineAt }), input);
  if (!ctx.workerId) throw new AppError("Aucun pointage en cours", "invalid");
  return mutate(ctx, async (tx) => {
    const [open] = await tx.select().from(timeEntries).where(and(eq(timeEntries.workerId, ctx.workerId!), isNull(timeEntries.endedAt))).for("update");
    const end = d.at ?? new Date();
    if (!open && d.at) {
      // « Terminer » appuyé sans réseau, reçu après l'arrêt automatique : l'heure réelle remplace l'estimation.
      const [auto] = await tx.select().from(timeEntries).where(and(eq(timeEntries.workerId, ctx.workerId!), eq(timeEntries.status, "to_confirm"), lt(timeEntries.startedAt, end))).orderBy(desc(timeEntries.startedAt)).limit(1);
      if (auto && !tooLong(auto.startedAt, end)) {
        checkBreak(auto.startedAt, end, d.breakMinutes);
        if (await overlaps(tx, auto.workerId, auto.startedAt, end, auto.id)) throw new AppError("Ces heures chevauchent un autre pointage", "conflict");
        const [e] = await tx.update(timeEntries).set({ endedAt: end, breakMinutes: d.breakMinutes, note: d.note ?? auto.note, ...reviewed(ctx, auto.workerId), updatedAt: new Date() }).where(eq(timeEntries.id, auto.id)).returning();
        await record(tx, ctx, { type: "time.confirmed", entityType: "time_entry", entityId: e.id, payload: { workerId: e.workerId, siteId: e.siteId, hours: hoursOf(e) } });
        return e;
      }
    }
    if (!open) throw new AppError("Aucun pointage en cours", "conflict");
    if (end <= open.startedAt) throw new AppError("L'heure de fin précède le début du pointage", "invalid");
    if (tooLong(open.startedAt, end)) {
      const closed = await closeForgotten(tx, open);
      await record(tx, ctx, { type: "time.auto_closed", entityType: "time_entry", entityId: closed.id, payload: closedPayload(closed) });
      return closed;
    }
    checkBreak(open.startedAt, end, d.breakMinutes);
    const [e] = await tx
      .update(timeEntries)
      .set({ endedAt: end, breakMinutes: d.breakMinutes, note: d.note ?? open.note, ...reviewed(ctx, open.workerId), updatedAt: new Date() })
      .where(eq(timeEntries.id, open.id))
      .returning();
    await record(tx, ctx, { type: "time.clocked_out", entityType: "time_entry", entityId: e.id, payload: { workerId: e.workerId, siteId: e.siteId, hours: hoursOf(e) } });
    return e;
  });
}

// ---------- Saisie et correction ----------

export const timeInput = z.object({
  workerId: zId.optional(),
  siteId: zId,
  taskId: zId.nullish(),
  date: zDate,
  start: zTime,
  end: zTime,
  breakMinutes: z.number().int().min(0).max(600).default(0),
  note: zOptText(500),
});

export async function recordTime(ctx: Ctx, input: z.input<typeof timeInput>) {
  const d = parse(timeInput, input);
  const workerId = d.workerId ?? ctx.workerId;
  if (!workerId) throw new AppError("Choisissez la personne concernée", "invalid");
  const start = parisDateTime(d.date, d.start);
  if (d.end === d.start) throw new AppError("L'heure de fin doit être différente de l'heure de début", "invalid");
  const end = shiftEnd(start, d.date, d.start, d.end);
  checkBreak(start, end, d.breakMinutes);
  if (start.getTime() > Date.now() + 3600_000) throw new AppError("On ne pointe pas des heures futures", "invalid");
  return mutate(ctx, async (tx) => {
    await assertCanWriteFor(tx, ctx, workerId, d.siteId);
    await assertRefs(tx, tasks, [d.taskId], "Tâche");
    const w = await workerRow(tx, workerId);
    if (await overlaps(tx, workerId, start, end)) throw new AppError("Ces heures chevauchent un autre pointage", "conflict");
    const [e] = await tx
      .insert(timeEntries)
      .values({ companyId: ctx.companyId, workerId, siteId: d.siteId, taskId: d.taskId ?? null, startedAt: start, endedAt: end, breakMinutes: d.breakMinutes, note: d.note, ...reviewed(ctx, workerId), hourlyCostCents: w.hourlyCostCents ?? ctx.settings.laborHourlyCostCents ?? null })
      .returning();
    await record(tx, ctx, { type: "time.recorded", entityType: "time_entry", entityId: e.id, payload: { workerId, siteId: d.siteId, hours: hoursOf(e) } });
    return e;
  });
}

/** Seules les heures en attente se suppriment ; une heure validée se rejette (traçabilité). */
export async function deleteTimeEntry(ctx: Ctx, id: string) {
  return mutate(ctx, async (tx) => {
    const [e] = await tx.select().from(timeEntries).where(eq(timeEntries.id, id));
    if (!e) throw notFound("Pointage");
    await assertCanWriteFor(tx, ctx, e.workerId, e.siteId);
    if (!["pending", "to_confirm"].includes(e.status) && !(e.status === "validated" && isBoss(ctx) && e.workerId === ctx.workerId)) throw new AppError("Heures déjà traitées : demandez une correction à votre responsable", "conflict");
    await tx.delete(timeEntries).where(eq(timeEntries.id, id));
    await record(tx, ctx, { type: "time.deleted", entityType: "time_entry", entityId: id, payload: { workerId: e.workerId, siteId: e.siteId } });
    return { ok: true };
  });
}

export async function reviewTime(ctx: Ctx, input: unknown) {
  requirePerm(ctx, "time.validate");
  const d = parse(z.object({ ids: z.array(zId).min(1).max(500), status: z.enum(["validated", "rejected"]) }), input);
  return mutate(ctx, async (tx) => {
    const ids = await accessibleSiteIds(tx, ctx, "time.validate");
    const rows = await tx
      .select()
      .from(timeEntries)
      .where(and(inArray(timeEntries.id, d.ids), siteFilter(timeEntries.siteId, ids)));
    if (rows.length !== d.ids.length) throw forbidden("Certaines heures ne sont pas dans votre périmètre");
    if (rows.some((r) => !r.endedAt)) throw new AppError("Un pointage en cours ne peut pas être validé", "conflict");
    if (d.status === "validated" && rows.some((r) => r.status === "to_confirm")) throw new AppError("Certaines heures ont été arrêtées automatiquement : confirmez d'abord l'heure de fin", "conflict");
    if (rows.some((r) => r.workerId === ctx.workerId) && grantOf(ctx, "time.validate")?.scope !== "all") throw forbidden("Vos propres heures sont validées par un responsable");
    await tx.update(timeEntries).set({ status: d.status, validatedBy: ctx.userId, updatedAt: new Date() }).where(inArray(timeEntries.id, d.ids));
    await record(tx, ctx, { type: d.status === "validated" ? "time.validated" : "time.rejected", entityType: "time_entry", payload: { count: rows.length, ids: d.ids } });
    return { count: rows.length };
  });
}

// ---------- Consultation ----------

export const hoursOf = (e: { startedAt: Date; endedAt: Date | null; breakMinutes: number }) =>
  e.endedAt ? Math.max(0, (e.endedAt.getTime() - e.startedAt.getTime()) / 3600000 - e.breakMinutes / 60) : null;

export async function listTime(ctx: Ctx, opts: { from: string; to: string; workerId?: string; siteId?: string; status?: string }) {
  const g = requirePerm(ctx, "time.read");
  const from = parisDateTime(opts.from, "00:00");
  const to = parisDateTime(opts.to, "00:00");
  to.setUTCDate(to.getUTCDate() + 1);
  return read(ctx, async (tx) => {
    const siteIds = g.scope === "own" ? null : await accessibleSiteIds(tx, ctx, "time.read");
    if (g.scope === "own" && !ctx.workerId) return [];
    const rows = await tx
      .select({ entry: timeEntries, siteName: sites.name, firstName: workers.firstName, lastName: workers.lastName })
      .from(timeEntries)
      .innerJoin(workers, eq(workers.id, timeEntries.workerId))
      .leftJoin(sites, eq(sites.id, timeEntries.siteId))
      .where(
        and(
          gte(timeEntries.startedAt, from),
          lt(timeEntries.startedAt, to),
          g.scope === "own" ? eq(timeEntries.workerId, ctx.workerId!) : siteFilter(timeEntries.siteId, siteIds),
          opts.workerId ? eq(timeEntries.workerId, opts.workerId) : undefined,
          opts.siteId ? eq(timeEntries.siteId, opts.siteId) : undefined,
          opts.status ? eq(timeEntries.status, opts.status) : undefined,
        ),
      )
      .orderBy(desc(timeEntries.startedAt), asc(workers.lastName))
      .limit(2000);
    const showCost = can(ctx, "field.worker.cost");
    return rows.map((r) => ({
      ...r,
      entry: showCost ? r.entry : { ...r.entry, hourlyCostCents: null },
      hours: hoursOf(r.entry),
      workerName: `${r.firstName} ${r.lastName}`.trim(),
    }));
  });
}

/** Totaux par personne sur la période (heures, dont validées). */
export function totalsByWorker(rows: Awaited<ReturnType<typeof listTime>>) {
  const m = new Map<string, { workerId: string; name: string; hours: number; validated: number; pending: number }>();
  for (const r of rows) {
    if (r.entry.status === "rejected" || r.hours == null) continue;
    const t = m.get(r.entry.workerId) ?? { workerId: r.entry.workerId, name: r.workerName, hours: 0, validated: 0, pending: 0 };
    t.hours += r.hours;
    if (r.entry.status === "validated") t.validated += r.hours;
    else t.pending += r.hours;
    m.set(r.entry.workerId, t);
  }
  return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
}
