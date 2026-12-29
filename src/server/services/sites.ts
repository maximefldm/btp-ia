import "server-only";
import { z } from "zod";
import { dateFr, periodFr } from "@/lib/format";
import { and, asc, desc, eq, getTableColumns, ilike, inArray, isNull, ne, or, sql } from "drizzle-orm";
import {
  absences,
  agencies,
  appointments,
  auditLogs,
  channels,
  clients,
  documents,
  expenses,
  folders,
  invoices,
  purchaseOrders,
  quotes,
  siteAssignments,
  siteEvents,
  sites,
  stockItems,
  taskAssignees,
  tasks,
  timeEntries,
  workers,
  SITE_STATUSES,
  stockMovements,
  suppliers,
  lessons,
} from "../db/schema";
import { workerFor } from "./workers";
import { accessibleSiteIds, assertSiteAccess, can, redact, requirePerm, siteFilter, type Ctx } from "../permissions";
import { record } from "../events/record";
import { openAlerts } from "./alerts";
import { visibilityScope } from "./documents";
import { audienceFilter, siteKindsFor } from "./messaging";
import { assertAgency } from "./agencies";
import { expiredCertifications } from "./certifications";
import { seesPurchasePrices } from "./stock";
import { AppError, notFound } from "../lib/errors";
import { geocode, unambiguous } from "../lib/geocode";
import { assertRefs, mutate, nextNumber, parse, read, today, zDate, zId, zOptText, zText, parsePartial, pageWindow } from "./_base";
import type { Tx } from "../db";

export const DEFAULT_SITE_FOLDERS = ["Plans", "Photos", "Devis", "Factures", "Contrats", "Comptes rendus", "Documents administratifs"];

export const siteInput = z.object({
  clientId: zId.nullish(),
  name: zText(200),
  description: zOptText(5000),
  workType: zOptText(120),
  status: z.enum(SITE_STATUSES).default("planned"),
  address: zOptText(300),
  city: zOptText(120),
  postalCode: zOptText(12),
  latitude: z.number().min(-90).max(90).nullish(),
  longitude: z.number().min(-180).max(180).nullish(),
  startDate: zDate.nullish(),
  endDate: zDate.nullish(),
  actualStartDate: zDate.nullish(),
  actualEndDate: zDate.nullish(),
  agencyId: zId.nullish(),
  progress: z.number().int().min(0).max(100).optional(),
  budgetCents: z.number().int().min(0).nullish(),
  managerEmployeeId: zId.nullish(),
  accessInfo: zOptText(2000),
  instructions: zOptText(5000),
  quoteId: zId.nullish(),
});
export type SiteInput = z.input<typeof siteInput>;

function checkDates(d: { startDate?: string | null; endDate?: string | null; actualStartDate?: string | null; actualEndDate?: string | null }) {
  if (d.actualStartDate && d.actualEndDate && d.actualEndDate < d.actualStartDate) throw new AppError("La fin réelle précède le démarrage réel");
  if (d.startDate && d.endDate && d.endDate < d.startDate) throw new AppError("La date de fin précède la date de début");
}

export async function listSites(ctx: Ctx, opts: { q?: string; status?: string; clientId?: string; agencyId?: string; includeArchived?: boolean; page?: number } = {}) {
  requirePerm(ctx, "sites.read");
  const w = pageWindow(opts.page, 500);
  const closed = sql`${sites.status} in ('completed', 'archived')`;
  return read(ctx, async (tx) => {
    const ids = await accessibleSiteIds(tx, ctx, "sites.read");
    const q = opts.q?.trim();
    const rows = await tx
      .select({ site: sites, clientName: clients.name })
      .from(sites)
      .leftJoin(clients, eq(clients.id, sites.clientId))
      .where(
        and(
          isNull(sites.deletedAt),
          siteFilter(sites.id, ids),
          opts.status ? eq(sites.status, opts.status) : opts.includeArchived ? undefined : sql`${sites.status} <> 'archived'`,
          opts.clientId ? eq(sites.clientId, opts.clientId) : undefined,
          opts.agencyId ? eq(sites.agencyId, opts.agencyId) : undefined,
          q ? or(ilike(sites.name, `%${q}%`), ilike(sites.reference, `%${q}%`), ilike(sites.address, `%${q}%`), ilike(sites.city, `%${q}%`), ilike(clients.name, `%${q}%`)) : undefined,
        ),
      )
      // Chantiers ouverts d'abord (par date de début), puis les terminés du plus récent au plus ancien.
      .orderBy(closed, sql`case when not (${closed}) then ${sites.startDate} end`, desc(sites.startDate), desc(sites.createdAt), asc(sites.id))
      .limit(w.limit)
      .offset(w.offset);
    return rows.map((r) => ({ ...redact(ctx, r.site, { "field.site.budget": ["budgetCents"] }), clientName: r.clientName }));
  });
}

/** Vue centrale du chantier : toutes les informations reliées en un seul appel. */
/** Chantiers ouverts visibles par la personne, pour le choix de la vue 3D de l'accueil. */
export const activeSiteNames = (ctx: Ctx) =>
  read(ctx, async (tx) => tx.select({ id: sites.id, name: sites.name }).from(sites).where(and(isNull(sites.deletedAt), siteFilter(sites.id, await accessibleSiteIds(tx, ctx, "sites.read")), sql`${sites.status} in ('planned','in_progress','delayed','paused')`)).orderBy(asc(sites.name)).limit(100));

/** Sur le chantier, l'équipe a besoin du nom et du téléphone du client, rien de plus de sa fiche. */
function siteClient(ctx: Ctx, c: typeof clients.$inferSelect) {
  const { id, name, contactName, phone } = c;
  const full = can(ctx, "clients.read");
  return { id, name, contactName, phone, email: full ? c.email : null, notes: full ? c.notes : null };
}

export async function getSite360(ctx: Ctx, id: string) {
  requirePerm(ctx, "sites.read");
  return read(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "sites.read", id);
    const [row] = await tx.select({ site: sites, agencyName: agencies.name }).from(sites).leftJoin(agencies, eq(agencies.id, sites.agencyId)).where(and(eq(sites.id, id), isNull(sites.deletedAt)));
    if (!row) throw notFound("Chantier");
    const site = { ...row.site, agencyName: row.agencyName };
    const showMoney = can(ctx, "field.site.budget");
    const [client] = site.clientId ? await tx.select().from(clients).where(eq(clients.id, site.clientId)) : [null];
    const team = await tx
      .select({ a: siteAssignments, w: workers })
      .from(siteAssignments)
      .innerJoin(workers, eq(workers.id, siteAssignments.workerId))
      .where(eq(siteAssignments.siteId, id));
    const siteTasks = await tx.select().from(tasks).where(and(eq(tasks.siteId, id), isNull(tasks.deletedAt))).orderBy(asc(tasks.sortOrder), asc(tasks.dueDate));
    const assignees = siteTasks.length
      ? await tx.select().from(taskAssignees).where(inArray(taskAssignees.taskId, siteTasks.map((t) => t.id)))
      : [];
    const canQuotes = can(ctx, "quotes.read");
    const canInvoices = can(ctx, "invoices.read");
    const canExpenses = can(ctx, "expenses.read");
    const [siteQuotes, siteInvoices, siteExpenses, siteDocs, events, siteAppointments, orders, equipment, used, siteAlerts, siteChannels, history, hours] =
      await Promise.all([
        canQuotes ? tx.select().from(quotes).where(and(eq(quotes.siteId, id), isNull(quotes.deletedAt))).orderBy(desc(quotes.createdAt)) : [],
        canInvoices ? tx.select().from(invoices).where(eq(invoices.siteId, id)).orderBy(desc(invoices.createdAt)) : [],
        canExpenses ? tx.select().from(expenses).where(eq(expenses.siteId, id)).orderBy(desc(expenses.spentOn)) : [],
        can(ctx, "documents.read")
          ? tx.select().from(documents).where(and(eq(documents.siteId, id), isNull(documents.deletedAt), isNull(documents.replacedAt), visibilityScope(ctx))).orderBy(desc(documents.createdAt)).limit(100)
          : [],
        tx.select().from(siteEvents).where(eq(siteEvents.siteId, id)).orderBy(desc(siteEvents.createdAt)).limit(100),
        tx.select().from(appointments).where(eq(appointments.siteId, id)).orderBy(asc(appointments.startsAt)),
        can(ctx, "stock.read") ? tx.select({ ...getTableColumns(purchaseOrders), supplier: suppliers.name }).from(purchaseOrders).innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId)).where(eq(purchaseOrders.siteId, id)).orderBy(desc(purchaseOrders.createdAt)) : [],
        can(ctx, "stock.read") ? tx.select().from(stockItems).where(eq(stockItems.currentSiteId, id)) : [],
        // Sorties moins retours : ce qui a été utilisé sur place.
        can(ctx, "stock.read")
          ? tx.select({ id: stockItems.id, name: stockItems.name, unit: stockItems.unit, quantity: sql<number>`(-sum(${stockMovements.delta}))::float8` }).from(stockMovements).innerJoin(stockItems, eq(stockItems.id, stockMovements.stockItemId)).where(and(eq(stockMovements.siteId, id), eq(stockItems.kind, "consumable"), inArray(stockMovements.reason, ["out", "return"]))).groupBy(stockItems.id).having(sql`-sum(${stockMovements.delta}) > 0`).orderBy(asc(stockItems.name)).limit(100)
          : [],
        openAlerts(tx, ctx, { siteId: id }),
        can(ctx, "messaging.read") ? tx.select().from(channels).where(and(eq(channels.siteId, id), eq(channels.archived, false), inArray(channels.kind, [...siteKindsFor(ctx), "topic"]), audienceFilter(ctx))) : [],
        !can(ctx, "sites.write") ? [] : tx.select().from(auditLogs).where(and(eq(auditLogs.entityId, id), eq(auditLogs.companyId, ctx.companyId))).orderBy(desc(auditLogs.createdAt)).limit(50),
        tx
          .select({
            minutes: sql<number>`coalesce(sum(extract(epoch from (coalesce(${timeEntries.endedAt}, now()) - ${timeEntries.startedAt})) / 60 - ${timeEntries.breakMinutes}), 0)::float`,
            costCents: sql<number>`coalesce(sum((extract(epoch from (coalesce(${timeEntries.endedAt}, now()) - ${timeEntries.startedAt})) / 3600 - ${timeEntries.breakMinutes} / 60.0) * coalesce(${timeEntries.hourlyCostCents}, 0)), 0)::float`,
          })
          .from(timeEntries)
          .where(and(eq(timeEntries.siteId, id), ne(timeEntries.status, "rejected"))),
      ]);

    return {
      site: showMoney ? site : { ...site, budgetCents: null },
      client: client && siteClient(ctx, client),
      team: team.map((t) => ({ ...t.a, worker: workerFor(ctx, t.w) })),
      tasks: siteTasks.map((t) => ({ ...t, assigneeIds: assignees.filter((a) => a.taskId === t.id).map((a) => a.workerId) })),
      quotes: can(ctx, "field.site.budget") ? siteQuotes : siteQuotes.map((q) => ({ ...q, estimatedCostCents: 0 })),
      invoices: siteInvoices,
      expenses: siteExpenses,
      documents: siteDocs,
      events,
      appointments: siteAppointments,
      // Même règle que le module Stock : les équipes voient les commandes et le matériel, pas les prix d'achat.
      purchaseOrders: seesPurchasePrices(ctx) ? orders : orders.map((o) => ({ ...o, totalHtCents: null })),
      equipment: seesPurchasePrices(ctx) ? equipment : equipment.map((e) => ({ ...e, unitCostCents: null })),
      used,
      alerts: siteAlerts,
      channels: siteChannels,
      history,
      hours: { minutes: Math.round(hours[0]?.minutes ?? 0), costCents: showMoney ? Math.round(hours[0]?.costCents ?? 0) : null },
    };
  });
}

async function resolveGeo<T extends { address?: string | null; city?: string | null; postalCode?: string | null; latitude?: number | null; longitude?: number | null }>(
  data: T,
): Promise<{ data: T; geoWarning?: string }> {
  if (!data.address || (data.latitude != null && data.longitude != null)) return { data };
  const full = [data.address, data.postalCode, data.city].filter(Boolean).join(" ");
  const results = await geocode(full);
  const best = unambiguous(results);
  if (!best) {
    return {
      data,
      geoWarning: results.length ? `Adresse ambiguë (${results.map((r) => r.label).join(" | ")}), non géolocalisée.` : "Adresse non géolocalisée (service indisponible ou adresse introuvable).",
    };
  }
  return { data: { ...data, latitude: best.latitude, longitude: best.longitude, city: data.city ?? best.city ?? null, postalCode: data.postalCode ?? best.postalCode ?? null } };
}

async function assertManager(tx: Tx, id: string) {
  const [w] = await tx.select({ id: workers.id }).from(workers).where(and(eq(workers.id, id), isNull(workers.deletedAt)));
  if (!w) throw notFound("Responsable du chantier");
}

export async function createSite(ctx: Ctx, input: SiteInput) {
  const g = requirePerm(ctx, "sites.write");
  if (g.scope !== "all") throw new AppError("Seuls les rôles disposant d'un accès global peuvent créer un chantier", "forbidden");
  const parsed = parse(siteInput, input);
  checkDates(parsed);
  const { data, geoWarning } = await resolveGeo(parsed);
  const site = await mutate(ctx, async (tx) => {
    if (data.clientId) {
      const [c] = await tx.select({ id: clients.id }).from(clients).where(eq(clients.id, data.clientId));
      if (!c) throw notFound("Client");
    }
    await assertAgency(tx, data.agencyId);
    await assertRefs(tx, quotes, [data.quoteId], "Devis");
    if (data.managerEmployeeId) await assertManager(tx, data.managerEmployeeId);
    const reference = await nextNumber(tx, ctx.companyId, "site", "CH");
    const [s] = await tx.insert(sites).values({ ...data, companyId: ctx.companyId, reference, createdBy: ctx.userId }).returning();
    // Dossier documentaire et canal de chantier créés automatiquement (interconnexion).
    await tx.insert(folders).values(DEFAULT_SITE_FOLDERS.map((name) => ({ companyId: ctx.companyId, siteId: s.id, name, system: true })));
    await tx.insert(channels).values({ companyId: ctx.companyId, kind: "site", name: s.name, siteId: s.id, createdBy: ctx.userId });
    await record(tx, ctx, { type: "site.created", entityType: "site", entityId: s.id, payload: { name: s.name, reference, clientId: s.clientId, startDate: s.startDate } });
    return s;
  });
  return { ...site, geoWarning };
}

export async function updateSite(ctx: Ctx, id: string, input: Partial<SiteInput> & { expectedVersion?: number }) {
  requirePerm(ctx, "sites.write");
  const { expectedVersion, ...rest } = input;
  const parsed = parsePartial(siteInput, rest);
  if (!can(ctx, "field.site.budget")) delete parsed.budgetCents;
  const { data, geoWarning } = parsed.address !== undefined ? await resolveGeo(parsed) : { data: parsed, geoWarning: undefined };
  const site = await mutate(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "sites.write", id);
    const [before] = await tx.select().from(sites).where(eq(sites.id, id)).for("update");
    if (!before) throw notFound("Chantier");
    if (expectedVersion !== undefined && expectedVersion !== before.version) {
      throw new AppError("Le chantier a été modifié entre-temps. Rechargez avant d'enregistrer.", "conflict");
    }
    await assertAgency(tx, data.agencyId);
    if (data.quoteId !== before.quoteId) await assertRefs(tx, quotes, [data.quoteId], "Devis");
    if (data.managerEmployeeId && data.managerEmployeeId !== before.managerEmployeeId) await assertManager(tx, data.managerEmployeeId);
    // Dates réelles : posées quand le chantier démarre et se termine, sauf si la personne les a saisies.
    if (data.status && data.status !== before.status) {
      if (["in_progress", "completed"].includes(data.status) && !before.actualStartDate && !data.actualStartDate) data.actualStartDate = data.status === "completed" && before.startDate && before.startDate <= today() ? before.startDate : today();
      if (data.status === "completed" && !data.actualEndDate) data.actualEndDate = today();
      if (before.status === "completed" && !["completed", "archived"].includes(data.status)) data.actualEndDate = null;
    }
    checkDates({ startDate: data.startDate ?? before.startDate, endDate: data.endDate ?? before.endDate, actualStartDate: data.actualStartDate === undefined ? before.actualStartDate : data.actualStartDate, actualEndDate: data.actualEndDate === undefined ? before.actualEndDate : data.actualEndDate });
    const [s] = await tx.update(sites).set({ ...data, version: before.version + 1 }).where(eq(sites.id, id)).returning();
    const datesChanged = (data.startDate !== undefined && data.startDate !== before.startDate) || (data.endDate !== undefined && data.endDate !== before.endDate);
    await record(tx, ctx, {
      type: datesChanged ? "site.rescheduled" : data.status && data.status !== before.status ? "site.status_changed" : "site.updated",
      entityType: "site",
      entityId: id,
      payload: { name: s.name, quoteId: s.quoteId, changes: Object.keys(data), from: { status: before.status, startDate: before.startDate, endDate: before.endDate }, to: { status: s.status, startDate: s.startDate, endDate: s.endDate } },
    });
    return s;
  });
  return { ...site, geoWarning };
}

/**
 * Décale un chantier et répercute le décalage sur ses tâches et rendez-vous (une date, tous les modules).
 */
export async function shiftSite(ctx: Ctx, id: string, days: number) {
  requirePerm(ctx, "sites.write");
  if (!Number.isInteger(days) || Math.abs(days) > 3650) throw new AppError("Décalage invalide");
  return mutate(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "sites.write", id);
    const interval = sql.raw(`interval '${days} days'`);
    const [s] = await tx
      .update(sites)
      .set({
        startDate: sql`${sites.startDate} + ${interval}`,
        endDate: sql`${sites.endDate} + ${interval}`,
        version: sql`${sites.version} + 1`,
      })
      .where(eq(sites.id, id))
      .returning();
    if (!s) throw notFound("Chantier");
    const moved = await tx
      .update(tasks)
      .set({ startDate: sql`${tasks.startDate} + ${interval}`, dueDate: sql`${tasks.dueDate} + ${interval}` })
      .where(and(eq(tasks.siteId, id), sql`${tasks.status} not in ('done','validated','cancelled')`))
      .returning({ id: tasks.id });
    await tx
      .update(appointments)
      .set({ startsAt: sql`(${appointments.startsAt} at time zone 'Europe/Paris' + ${interval}) at time zone 'Europe/Paris'`, endsAt: sql`(${appointments.endsAt} at time zone 'Europe/Paris' + ${interval}) at time zone 'Europe/Paris'` }) // même heure sur place, même après un changement d'heure
      .where(and(eq(appointments.siteId, id), sql`${appointments.startsAt} > now()`));
    await tx
      .update(siteAssignments)
      .set({ startDate: sql`${siteAssignments.startDate} + ${interval}`, endDate: sql`${siteAssignments.endDate} + ${interval}` })
      .where(eq(siteAssignments.siteId, id));
    await record(tx, ctx, { type: "site.rescheduled", entityType: "site", entityId: id, payload: { days, tasksMoved: moved.length, startDate: s.startDate, endDate: s.endDate } });
    return { site: s, tasksMoved: moved.length };
  });
}

export async function archiveSite(ctx: Ctx, id: string) {
  requirePerm(ctx, "sites.delete");
  return mutate(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "sites.delete", id);
    const [s] = await tx.update(sites).set({ status: "archived" }).where(eq(sites.id, id)).returning();
    if (!s) throw notFound("Chantier");
    await record(tx, ctx, { type: "site.archived", entityType: "site", entityId: id });
    return s;
  });
}

/** Suppression logique (restaurable). Refusée si des factures sont émises. */
export async function deleteSite(ctx: Ctx, id: string) {
  requirePerm(ctx, "sites.delete");
  return mutate(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "sites.delete", id);
    const issued = await tx.select({ id: invoices.id }).from(invoices).where(and(eq(invoices.siteId, id), sql`${invoices.status} <> 'draft'`)).limit(1);
    if (issued.length) throw new AppError("Ce chantier a des factures émises : archivez-le plutôt que de le supprimer", "conflict");
    const [s] = await tx.update(sites).set({ deletedAt: new Date() }).where(eq(sites.id, id)).returning();
    if (!s) throw notFound("Chantier");
    await record(tx, ctx, { type: "site.deleted", entityType: "site", entityId: id, payload: { name: s.name } });
    return s;
  });
}

export async function restoreSite(ctx: Ctx, id: string) {
  requirePerm(ctx, "sites.delete");
  return mutate(ctx, async (tx) => {
    const [s] = await tx.update(sites).set({ deletedAt: null }).where(eq(sites.id, id)).returning();
    if (!s) throw notFound("Chantier");
    await record(tx, ctx, { type: "site.restored", entityType: "site", entityId: id });
    return s;
  });
}

export const assignInput = z.object({
  workerIds: z.array(zId).min(1).max(100),
  role: zOptText(80),
  startDate: zDate.nullish(),
  endDate: zDate.nullish(),
});

/** Affecte des intervenants et signale les conflits (absences, autres chantiers sur la même période). */
export async function assignWorkers(ctx: Ctx, siteId: string, input: z.input<typeof assignInput>) {
  requirePerm(ctx, "sites.write");
  const data = parse(assignInput, input);
  return mutate(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "sites.write", siteId);
    const [site] = await tx.select().from(sites).where(eq(sites.id, siteId));
    if (!site) throw notFound("Chantier");
    const found = await tx.select().from(workers).where(and(inArray(workers.id, data.workerIds), isNull(workers.deletedAt)));
    if (found.length !== data.workerIds.length) throw notFound("Intervenant");
    const start = data.startDate ?? site.startDate;
    const end = data.endDate ?? site.endDate ?? start;
    await tx
      .insert(siteAssignments)
      .values(data.workerIds.map((workerId) => ({ companyId: ctx.companyId, siteId, workerId, role: data.role, startDate: start, endDate: end })))
      .onConflictDoUpdate({ target: [siteAssignments.siteId, siteAssignments.workerId], set: { role: data.role, startDate: start, endDate: end } });
    const conflicts = start ? await findConflicts(tx, data.workerIds, start, end ?? start, siteId) : [];
    await record(tx, ctx, { type: "site.workers_assigned", entityType: "site", entityId: siteId, payload: { workerIds: data.workerIds, startDate: start, endDate: end } });
    return { assigned: found.map((w) => `${w.firstName} ${w.lastName}`.trim()), conflicts };
  });
}

export async function unassignWorker(ctx: Ctx, siteId: string, workerId: string) {
  requirePerm(ctx, "sites.write");
  return mutate(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "sites.write", siteId);
    await tx.delete(siteAssignments).where(and(eq(siteAssignments.siteId, siteId), eq(siteAssignments.workerId, workerId)));
    await record(tx, ctx, { type: "site.worker_unassigned", entityType: "site", entityId: siteId, payload: { workerId } });
    return { ok: true };
  });
}

/** Conflits d'affectation : absences et chevauchement avec d'autres chantiers. */
export async function findConflicts(tx: Tx, workerIds: string[], start: string, end: string, excludeSiteId?: string) {
  const out: { workerId: string; kind: "absence" | "other_site" | "certification"; detail: string }[] = [];
  const abs = await tx
    .select()
    .from(absences)
    .where(and(inArray(absences.workerId, workerIds), sql`${absences.startDate} <= ${end}`, sql`${absences.endDate} >= ${start}`, sql`${absences.status} <> 'rejected'`));
  abs.forEach((a) => out.push({ workerId: a.workerId, kind: "absence", detail: `${a.status === "requested" ? "Absence demandée" : "Absent"} ${periodFr(a.startDate, a.endDate)}` }));
  const expired = await expiredCertifications(tx, workerIds, end);
  expired.forEach((c) => out.push({ workerId: c.workerId, kind: "certification", detail: `Habilitation « ${c.name} » expirée le ${dateFr(c.expiresOn)}` }));
  const other = await tx
    .select({ a: siteAssignments, name: sites.name })
    .from(siteAssignments)
    .innerJoin(sites, eq(sites.id, siteAssignments.siteId))
    .where(
      and(
        inArray(siteAssignments.workerId, workerIds),
        excludeSiteId ? sql`${siteAssignments.siteId} <> ${excludeSiteId}` : undefined,
        sql`${sites.status} in ('planned','in_progress','delayed')`,
        isNull(sites.deletedAt),
        sql`coalesce(${siteAssignments.startDate}, ${sites.startDate}) <= ${end}`,
        sql`coalesce(${siteAssignments.endDate}, ${sites.endDate}, ${siteAssignments.startDate}, ${sites.startDate}) >= ${start}`,
      ),
    );
  other.forEach((o) => out.push({ workerId: o.a.workerId, kind: "other_site", detail: `Déjà affecté au chantier « ${o.name} »` }));
  return out;
}

export const siteEventInput = z.object({
  kind: z.enum(["incident", "blocker", "change_request", "report", "note"]),
  title: zText(200),
  body: zOptText(10000),
  severity: z.number().int().min(1).max(3).default(2),
  source: z.object({ type: z.string().max(40), id: z.string().max(80).optional(), excerpt: z.string().max(500).optional() }).nullish(),
});

/** Incident, blocage, demande de modification ou compte rendu, avec la source de l'information. */
export async function addSiteEvent(ctx: Ctx, siteId: string, input: z.input<typeof siteEventInput>) {
  requirePerm(ctx, "sites.read");
  const data = parse(siteEventInput, input);
  return mutate(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "sites.read", siteId);
    const [e] = await tx
      .insert(siteEvents)
      .values({ ...data, source: data.source ?? { type: ctx.actor === "ai" ? "ai" : "manual" }, companyId: ctx.companyId, siteId, createdBy: ctx.userId })
      .returning();
    await record(tx, ctx, { type: `site.${data.kind}_reported`, entityType: "site", entityId: siteId, payload: { eventId: e.id, title: e.title, severity: e.severity } });
    return e;
  });
}

export async function resolveSiteEvent(ctx: Ctx, eventId: string, solution?: string | null) {
  requirePerm(ctx, "sites.write");
  const how = parse(zOptText(4000), solution);
  return mutate(ctx, async (tx) => {
    const [e] = await tx.update(siteEvents).set({ status: "resolved", resolvedAt: new Date() }).where(eq(siteEvents.id, eventId)).returning();
    if (!e) throw notFound("Événement");
    await assertSiteAccess(tx, ctx, "sites.write", e.siteId);
    // La solution rejoint la mémoire de l'entreprise : elle servira au prochain chantier.
    if (how) {
      const [s] = await tx.select({ workType: sites.workType }).from(sites).where(eq(sites.id, e.siteId));
      await tx.insert(lessons).values({ companyId: ctx.companyId, siteId: e.siteId, kind: "problem", title: e.title.slice(0, 200), problem: e.body, solution: how, workType: s?.workType ?? null, source: { type: "site_event", id: e.id }, createdBy: ctx.userId });
    }
    await record(tx, ctx, { type: "site.event_resolved", entityType: "site", entityId: e.siteId, payload: { eventId, solution: how ?? undefined } });
    return e;
  });
}
