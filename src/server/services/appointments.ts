import "server-only";
import { z } from "zod";
import { and, asc, eq, gt, inArray, lt, ne, or, sql } from "drizzle-orm";
import { absences, appointments, clients, sites, workers } from "../db/schema";
import { accessibleSiteIds, assertSiteAccess, requirePerm, type Ctx } from "../permissions";
import { record } from "../events/record";
import { AppError, forbidden, notFound } from "../lib/errors";
import { mutate, parse, parsePartial, read, zId, zOptText, zText } from "./_base";

/**
 * Rendez-vous (visites client, réunions de chantier, livraisons à réceptionner…).
 * Droits : ceux du planning (tasks.read / tasks.write) ; un rendez-vous de chantier suit l'accès au chantier.
 * Les heures sont saisies et affichées à l'heure de Paris, stockées en UTC.
 */

const TZ = "Europe/Paris";

/** "2026-12-21" + "09:30" (heure de Paris) → Date UTC, changements d'heure compris. */
export function parisTime(day: string, hhmm: string) {
  const guess = new Date(`${day}T${hhmm}:00Z`);
  const local = new Date(guess.toLocaleString("en-US", { timeZone: TZ }));
  const utc = new Date(guess.toLocaleString("en-US", { timeZone: "UTC" }));
  return new Date(guess.getTime() - (local.getTime() - utc.getTime()));
}

/** Date UTC → { day: "2026-12-21", time: "09:30" } à l'heure de Paris. */
export function parisParts(d: Date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

const zDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date invalide");
const zHour = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Heure invalide");

const appointmentBase = z.object({
  title: zText(200),
  day: zDay,
  start: zHour,
  end: zHour,
  siteId: zId.nullish(),
  clientId: zId.nullish(),
  location: zOptText(300),
  notes: zOptText(2000),
  workerIds: z.array(zId).max(30).default([]),
  /** Choix explicite : un rendez-vous de chantier peut ne concerner que l'équipe. */
  remindClient: z.boolean().default(false),
});
export const appointmentInput = appointmentBase.refine((d) => d.end > d.start, { message: "L'heure de fin doit suivre l'heure de début", path: ["end"] });

/** Rendez-vous où figure au moins un de ces intervenants (identifiants revérifiés : aucune injection). */
const withAnyWorker = (ids: string[]) => sql`${appointments.workerIds} ?| ${sql.raw(`array[${ids.map((w) => `'${z.uuid().parse(w)}'`).join(",")}]`)}`;

type Row = typeof appointments.$inferSelect;

async function visibility(tx: Parameters<Parameters<typeof read>[1]>[0], ctx: Ctx) {
  const ids = await accessibleSiteIds(tx, ctx, "tasks.read");
  if (ids === null) return undefined;
  const mine = ctx.workerId ? sql`${appointments.workerIds} @> ${JSON.stringify([ctx.workerId])}::jsonb` : sql`false`;
  return or(ids.length ? inArray(appointments.siteId, ids) : sql`false`, mine, eq(appointments.createdBy, ctx.userId));
}

export async function listAppointments(ctx: Ctx, opts: { from: string; to: string; siteId?: string; workerId?: string }) {
  requirePerm(ctx, "tasks.read");
  const from = parisTime(opts.from, "00:00");
  const to = new Date(parisTime(opts.to, "00:00").getTime() + 86_400_000);
  return read(ctx, async (tx) =>
    tx
      .select({ a: appointments, siteName: sites.name, clientName: clients.name })
      .from(appointments)
      .leftJoin(sites, eq(sites.id, appointments.siteId))
      .leftJoin(clients, eq(clients.id, appointments.clientId))
      .where(
        and(
          lt(appointments.startsAt, to),
          gt(appointments.endsAt, from),
          opts.siteId ? eq(appointments.siteId, opts.siteId) : undefined,
          opts.workerId ? sql`${appointments.workerIds} @> ${JSON.stringify([opts.workerId])}::jsonb` : undefined,
          await visibility(tx, ctx),
        ),
      )
      .orderBy(asc(appointments.startsAt))
      .limit(500),
  );
}

/** Conflits : rendez-vous qui se chevauchent pour les mêmes intervenants, et absences ce jour-là. */
async function conflicts(tx: Parameters<Parameters<typeof read>[1]>[0], workerIds: string[], startsAt: Date, endsAt: Date, day: string, exceptId?: string) {
  if (!workerIds.length) return [] as string[];
  const out: string[] = [];
  const names = new Map((await tx.select({ id: workers.id, name: sql<string>`${workers.firstName} || ' ' || ${workers.lastName}` }).from(workers).where(inArray(workers.id, workerIds))).map((w) => [w.id, w.name]));
  if (names.size !== new Set(workerIds).size) throw new AppError("Intervenant inconnu");
  const overlap = await tx
    .select({ title: appointments.title, workerIds: appointments.workerIds })
    .from(appointments)
    .where(and(lt(appointments.startsAt, endsAt), gt(appointments.endsAt, startsAt), exceptId ? ne(appointments.id, exceptId) : undefined, withAnyWorker(workerIds)));
  for (const o of overlap) for (const w of o.workerIds.filter((x) => workerIds.includes(x))) out.push(`${names.get(w)} a déjà « ${o.title} » sur ce créneau`);
  const abs = await tx.select({ workerId: absences.workerId }).from(absences).where(and(inArray(absences.workerId, workerIds), ne(absences.status, "rejected"), sql`${absences.startDate} <= ${day}::date and ${absences.endDate} >= ${day}::date`));
  for (const a of abs) out.push(`${names.get(a.workerId)} est absent ce jour-là`);
  return out;
}

async function checkLinks(tx: Parameters<Parameters<typeof read>[1]>[0], ctx: Ctx, d: { siteId?: string | null; clientId?: string | null }) {
  if (d.siteId) {
    await assertSiteAccess(tx, ctx, "tasks.write", d.siteId);
    const [s] = await tx.select({ clientId: sites.clientId }).from(sites).where(eq(sites.id, d.siteId));
    if (!s) throw notFound("Chantier");
    return { clientId: d.clientId ?? s.clientId };
  }
  if (requirePerm(ctx, "tasks.write").scope !== "all") throw forbidden("Choisissez un de vos chantiers");
  if (d.clientId && !(await tx.select({ id: clients.id }).from(clients).where(eq(clients.id, d.clientId))).length) throw notFound("Client");
  return { clientId: d.clientId ?? null };
}

export async function createAppointment(ctx: Ctx, input: z.input<typeof appointmentInput>) {
  requirePerm(ctx, "tasks.write");
  const d = parse(appointmentInput, input);
  const startsAt = parisTime(d.day, d.start);
  const endsAt = parisTime(d.day, d.end);
  return mutate(ctx, async (tx) => {
    const { clientId } = await checkLinks(tx, ctx, d);
    const warnings = await conflicts(tx, d.workerIds, startsAt, endsAt, d.day);
    const [a] = await tx
      .insert(appointments)
      .values({ companyId: ctx.companyId, title: d.title, startsAt, endsAt, siteId: d.siteId ?? null, clientId, location: d.location, notes: d.notes, workerIds: [...new Set(d.workerIds)], remindClient: d.remindClient && !!clientId, createdBy: ctx.userId })
      .returning();
    await record(tx, ctx, { type: "appointment.created", entityType: "appointment", entityId: a.id, payload: { title: a.title, siteId: a.siteId, clientId: a.clientId, startsAt: a.startsAt.toISOString(), workerIds: a.workerIds } });
    return { appointment: a, warnings };
  });
}

async function loadEditable(tx: Parameters<Parameters<typeof read>[1]>[0], ctx: Ctx, id: string): Promise<Row> {
  const [a] = await tx.select().from(appointments).where(and(eq(appointments.id, id), await visibility(tx, ctx)));
  if (!a) throw notFound("Rendez-vous");
  if (a.siteId) await assertSiteAccess(tx, ctx, "tasks.write", a.siteId);
  else if (requirePerm(ctx, "tasks.write").scope !== "all" && a.createdBy !== ctx.userId) throw forbidden();
  return a;
}

export async function updateAppointment(ctx: Ctx, id: string, input: Partial<z.input<typeof appointmentInput>>) {
  requirePerm(ctx, "tasks.write");
  return mutate(ctx, async (tx) => {
    const cur = await loadEditable(tx, ctx, id);
    const now = { ...parisParts(cur.startsAt), end: parisParts(cur.endsAt).time };
    const patch = parsePartial(appointmentBase, input);
    const merged = parse(appointmentInput, {
      title: patch.title ?? cur.title,
      day: patch.day ?? now.day,
      start: patch.start ?? now.time,
      end: patch.end ?? now.end,
      siteId: patch.siteId !== undefined ? patch.siteId : cur.siteId,
      clientId: patch.clientId !== undefined ? patch.clientId : cur.clientId,
      location: patch.location !== undefined ? patch.location : cur.location,
      notes: patch.notes !== undefined ? patch.notes : cur.notes,
      workerIds: patch.workerIds ?? cur.workerIds,
      remindClient: patch.remindClient ?? cur.remindClient,
    });
    const { clientId } = await checkLinks(tx, ctx, merged);
    const startsAt = parisTime(merged.day, merged.start);
    const endsAt = parisTime(merged.day, merged.end);
    const warnings = await conflicts(tx, merged.workerIds, startsAt, endsAt, merged.day, id);
    const [a] = await tx
      .update(appointments)
      .set({ title: merged.title, startsAt, endsAt, siteId: merged.siteId ?? null, clientId, location: merged.location, notes: merged.notes, workerIds: [...new Set(merged.workerIds)], remindClient: merged.remindClient && !!clientId, ...(startsAt.getTime() !== cur.startsAt.getTime() ? { remindedAt: null } : {}), updatedAt: new Date() })
      .where(eq(appointments.id, id))
      .returning();
    await record(tx, ctx, { type: "appointment.updated", entityType: "appointment", entityId: id, payload: { title: a.title, startsAt: a.startsAt.toISOString(), siteId: a.siteId } });
    return { appointment: a, warnings };
  });
}

export async function deleteAppointment(ctx: Ctx, id: string) {
  requirePerm(ctx, "tasks.write");
  return mutate(ctx, async (tx) => {
    const a = await loadEditable(tx, ctx, id);
    await tx.delete(appointments).where(eq(appointments.id, id));
    await record(tx, ctx, { type: "appointment.cancelled", entityType: "appointment", entityId: id, payload: { title: a.title, startsAt: a.startsAt.toISOString(), siteId: a.siteId, workerIds: a.workerIds } });
    return { reminded: !!a.remindedAt && a.startsAt > new Date() };
  });
}

/**
 * Créneaux libres pour un rendez-vous : jours ouvrés, 8 h – 18 h (heure de Paris), sans chevauchement
 * avec les rendez-vous des intervenants choisis (ou de toute l'entreprise si aucun) ni leurs absences.
 */
export async function proposeSlots(ctx: Ctx, opts: { durationMinutes: number; workerIds?: string[]; fromDay?: string; days?: number; dayStart?: string; dayEnd?: string; max?: number }) {
  requirePerm(ctx, "tasks.read");
  const duration = Math.min(Math.max(Math.round(opts.durationMinutes), 15), 600);
  const days = Math.min(Math.max(opts.days ?? 10, 1), 30);
  const dayStart = zHour.safeParse(opts.dayStart).success ? opts.dayStart! : "08:00";
  const dayEnd = zHour.safeParse(opts.dayEnd).success ? opts.dayEnd! : "18:00";
  const workerIds = [...new Set(opts.workerIds ?? [])];
  const first = zDay.safeParse(opts.fromDay).success ? opts.fromDay! : parisParts(new Date(Date.now() + 86_400_000)).day;
  const dayList: string[] = [];
  for (let i = 0; dayList.length < days && i < days * 2 + 7; i++) {
    const d = new Date(Date.parse(`${first}T12:00:00Z`) + i * 86_400_000);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) dayList.push(d.toISOString().slice(0, 10));
  }
  const rangeFrom = parisTime(dayList[0], "00:00");
  const rangeTo = new Date(parisTime(dayList.at(-1)!, "00:00").getTime() + 86_400_000);
  return read(ctx, async (tx) => {
    const busy = await tx
      .select({ s: appointments.startsAt, e: appointments.endsAt })
      .from(appointments)
      .where(and(lt(appointments.startsAt, rangeTo), gt(appointments.endsAt, rangeFrom), workerIds.length ? withAnyWorker(workerIds) : undefined));
    const off = workerIds.length
      ? await tx.select({ s: absences.startDate, e: absences.endDate }).from(absences).where(and(inArray(absences.workerId, workerIds), ne(absences.status, "rejected"), sql`${absences.endDate} >= ${dayList[0]}::date and ${absences.startDate} <= ${dayList.at(-1)}::date`))
      : [];
    const slots: { day: string; start: string; end: string }[] = [];
    const max = Math.min(opts.max ?? 6, 20);
    const earliest = Date.now() + 60 * 60_000;
    for (const day of dayList) {
      if (off.some((o) => o.s <= day && o.e >= day)) continue;
      let t = parisTime(day, dayStart).getTime();
      const end = parisTime(day, dayEnd).getTime();
      let perDay = 0;
      while (t + duration * 60_000 <= end && perDay < 2) {
        const s = t;
        const e = t + duration * 60_000;
        const clash = busy.find((b) => b.s.getTime() < e && b.e.getTime() > s);
        if (clash) {
          t = Math.ceil(clash.e.getTime() / (15 * 60_000)) * 15 * 60_000;
          continue;
        }
        if (s >= earliest) {
          slots.push({ day, start: parisParts(new Date(s)).time, end: parisParts(new Date(e)).time });
          perDay++;
          if (slots.length >= max) return slots;
        }
        // Un créneau le matin, un l'après-midi : propositions variées.
        t = Math.max(e, parisTime(day, "14:00").getTime() > e ? parisTime(day, "14:00").getTime() : e);
      }
    }
    return slots;
  });
}
