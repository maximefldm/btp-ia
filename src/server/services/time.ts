import "server-only";
import { z } from "zod";
import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, ne, sql } from "drizzle-orm";
import type { Tx } from "../db";
import { sites, timeEntries, workers } from "../db/schema";
import { accessibleSiteIds, assertSiteAccess, can, grantOf, requirePerm, siteFilter, type Ctx } from "../permissions";
import { record } from "../events/record";
import { AppError, forbidden, notFound } from "../lib/errors";
import { mutate, parse, read, zDate, zId, zOptText } from "./_base";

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

const zTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "heure attendue HH:MM");
const zLat = z.number().min(-90).max(90).nullish();
const zLng = z.number().min(-180).max(180).nullish();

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
  const d = parse(z.object({ siteId: zId, taskId: zId.nullish(), latitude: zLat, longitude: zLng, note: zOptText(500), at: zOfflineAt }), input);
  if (!ctx.workerId) throw new AppError("Votre compte n'est pas relié à une fiche salarié : demandez à votre responsable", "invalid");
  return mutate(ctx, async (tx) => {
    await assertCanWriteFor(tx, ctx, ctx.workerId!, d.siteId);
    const [open] = await tx.select({ id: timeEntries.id }).from(timeEntries).where(and(eq(timeEntries.workerId, ctx.workerId!), isNull(timeEntries.endedAt)));
    if (open) throw new AppError("Vous avez déjà un pointage en cours : terminez-le d'abord", "conflict");
    if (d.at) {
      // Pointage hors ligne antidaté : il ne doit pas chevaucher une période déjà pointée.
      const [overlap] = await tx.select({ id: timeEntries.id }).from(timeEntries).where(and(eq(timeEntries.workerId, ctx.workerId!), gt(timeEntries.endedAt, d.at), ne(timeEntries.status, "rejected")));
      if (overlap) throw new AppError("Ce pointage chevauche une période déjà enregistrée", "conflict");
    }
    const w = await workerRow(tx, ctx.workerId!);
    const [e] = await tx
      .insert(timeEntries)
      .values({ companyId: ctx.companyId, workerId: w.id, siteId: d.siteId, taskId: d.taskId ?? null, startedAt: d.at ?? new Date(), hourlyCostCents: w.hourlyCostCents ?? ctx.settings.laborHourlyCostCents ?? null, latitude: d.latitude ?? null, longitude: d.longitude ?? null, note: d.note })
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
    if (!open) throw new AppError("Aucun pointage en cours", "conflict");
    const end = d.at ?? new Date();
    if (end <= open.startedAt) throw new AppError("L'heure de fin précède le début du pointage", "invalid");
    if ((end.getTime() - open.startedAt.getTime()) / 60000 <= d.breakMinutes) throw new AppError("La pause dépasse la durée travaillée", "invalid");
    const [e] = await tx
      .update(timeEntries)
      .set({ endedAt: end, breakMinutes: d.breakMinutes, note: d.note ?? open.note, updatedAt: new Date() })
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
  const end = parisDateTime(d.date, d.end);
  if (end <= start) throw new AppError("L'heure de fin doit suivre l'heure de début", "invalid");
  if ((end.getTime() - start.getTime()) / 60000 <= d.breakMinutes) throw new AppError("La pause dépasse la durée travaillée", "invalid");
  if (start.getTime() > Date.now() + 3600_000) throw new AppError("On ne pointe pas des heures futures", "invalid");
  return mutate(ctx, async (tx) => {
    await assertCanWriteFor(tx, ctx, workerId, d.siteId);
    const w = await workerRow(tx, workerId);
    if (await overlaps(tx, workerId, start, end)) throw new AppError("Ces heures chevauchent un autre pointage", "conflict");
    const [e] = await tx
      .insert(timeEntries)
      .values({ companyId: ctx.companyId, workerId, siteId: d.siteId, taskId: d.taskId ?? null, startedAt: start, endedAt: end, breakMinutes: d.breakMinutes, note: d.note, hourlyCostCents: w.hourlyCostCents ?? ctx.settings.laborHourlyCostCents ?? null })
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
    if (e.status !== "pending") throw new AppError("Heures déjà traitées : demandez une correction à votre responsable", "conflict");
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
