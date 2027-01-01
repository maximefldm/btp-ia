import "server-only";
import { and, asc, count, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { aiPendingActions, auditLogs, automations, clients, invoiceDueNow, invoiceDueSince, invoiceOverdue, invoices, notifications, purchaseOrders, quotes, siteAssignments, sites, tasks, workers, absences } from "../db/schema";
import { accessibleSiteIds, assertSiteAccess, can, requirePerm, siteFilter, type Ctx } from "../permissions";
import { notFound } from "../lib/errors";
import { read, today } from "./_base";
import { openAlerts } from "./alerts";
import { poScope } from "./stock";
import { findConflicts } from "./sites";

/** Centre de contrôle : données hiérarchisées, filtrées selon le rôle et les permissions. */
export async function overview(ctx: Ctx) {
  return read(ctx, async (tx) => {
    const d = today();
    const siteIds = can(ctx, "sites.read") ? await accessibleSiteIds(tx, ctx, "sites.read") : [];
    const activeSites = can(ctx, "sites.read")
      ? await tx
          .select({ id: sites.id, name: sites.name, reference: sites.reference, status: sites.status, progress: sites.progress, startDate: sites.startDate, endDate: sites.endDate, city: sites.city, address: sites.address, postalCode: sites.postalCode })
          .from(sites)
          .where(and(isNull(sites.deletedAt), siteFilter(sites.id, siteIds), sql`${sites.status} in ('planned','in_progress','delayed','paused')`))
          .orderBy(asc(sites.startDate))
          .limit(100)
      : [];
    const late = activeSites.filter((s) => s.status === "delayed" || (s.endDate && s.endDate < d && s.status !== "completed"));

    const taskScope = can(ctx, "tasks.read") ? await accessibleSiteIds(tx, ctx, "tasks.read") : [];
    const todayTasks = can(ctx, "tasks.read")
      ? await tx
          .select({ id: tasks.id, title: tasks.title, status: tasks.status, startDate: tasks.startDate, dueDate: tasks.dueDate, siteId: tasks.siteId, siteName: sites.name, priority: tasks.priority })
          .from(tasks)
          .leftJoin(sites, eq(sites.id, tasks.siteId))
          .where(
            and(
              isNull(tasks.deletedAt),
              isNull(sites.deletedAt),
              taskScope === null ? undefined : ctx.workerId ? or(siteFilter(tasks.siteId, taskScope), sql`${tasks.id} in (select task_id from task_assignees where worker_id = ${ctx.workerId})`) : siteFilter(tasks.siteId, taskScope),
              sql`${tasks.status} in ('todo','in_progress','blocked')`,
              sql`coalesce(${tasks.startDate}, ${tasks.dueDate}, current_date) <= current_date`,
            ),
          )
          .orderBy(asc(tasks.priority), asc(tasks.dueDate))
          .limit(50)
      : [];

    const finance = can(ctx, "invoices.read") && can(ctx, "finance.read");
    const invoiceSites = finance ? and(siteFilter(invoices.siteId, await accessibleSiteIds(tx, ctx, "invoices.read")), siteFilter(invoices.siteId, await accessibleSiteIds(tx, ctx, "finance.read"))) : undefined;
    const quoteSites = can(ctx, "quotes.send") ? siteFilter(quotes.siteId, await accessibleSiteIds(tx, ctx, "quotes.send")) : undefined;
    const [unpaid, quotesToFollow, [waiting], siteAlerts, pendingActions, pendingOrders, activeAutomations, aiActivity, absentToday, available] = await Promise.all([
      finance
        ? tx
            .select({ id: invoices.id, number: invoices.number, dueDate: invoiceDueSince, remaining: invoiceDueNow, clientId: invoices.clientId, clientName: clients.name, siteId: invoices.siteId, siteName: sites.name })
            .from(invoices)
            .leftJoin(clients, eq(clients.id, invoices.clientId))
            .leftJoin(sites, eq(sites.id, invoices.siteId))
            .where(and(invoiceOverdue, invoiceSites))
            .orderBy(asc(invoiceDueSince))
            .limit(20)
        : [],
      can(ctx, "quotes.send")
        ? tx
            .select({ id: quotes.id, number: quotes.number, title: quotes.title, sentAt: quotes.sentAt, totalHtCents: quotes.totalHtCents, clientName: clients.name })
            .from(quotes)
            .leftJoin(clients, eq(clients.id, quotes.clientId))
            .where(and(eq(quotes.status, "sent"), isNull(quotes.deletedAt), sql`${quotes.sentAt} < now() - interval '7 days'`, quoteSites))
            .orderBy(asc(quotes.sentAt))
            .limit(20)
        : [],
      can(ctx, "quotes.send")
        ? tx.select({ n: count(), clients: sql<number>`count(distinct ${quotes.clientId})::int`, htCents: sql<number>`coalesce(sum(${quotes.totalHtCents}), 0)::float8` }).from(quotes).where(and(eq(quotes.status, "sent"), isNull(quotes.deletedAt), quoteSites))
        : [],
      openAlerts(tx, ctx, { limit: 30 }),
      tx.select().from(aiPendingActions).where(and(eq(aiPendingActions.userId, ctx.userId), eq(aiPendingActions.status, "pending"))).orderBy(desc(aiPendingActions.createdAt)).limit(20),
      can(ctx, "stock.read")
        ? tx
            .select({ id: purchaseOrders.id, number: purchaseOrders.number, status: purchaseOrders.status, expectedDate: purchaseOrders.expectedDate })
            .from(purchaseOrders)
            .where(and(sql`${purchaseOrders.status} in ('requested','approved','ordered','partially_delivered')`, await poScope(tx, ctx)))
            .orderBy(asc(purchaseOrders.expectedDate))
            .limit(20)
        : [],
      can(ctx, "automations.read") ? tx.select({ id: automations.id, name: automations.name, trigger: automations.trigger }).from(automations).where(eq(automations.enabled, true)) : [],
      can(ctx, "audit.read") ? tx.select().from(auditLogs).where(and(eq(auditLogs.companyId, ctx.companyId), sql`${auditLogs.actor} in ('ai','system')`)).orderBy(desc(auditLogs.createdAt)).limit(15) : [],
      can(ctx, "absences.read")
        ? tx.select({ workerId: absences.workerId, firstName: workers.firstName, lastName: workers.lastName, type: absences.type }).from(absences).innerJoin(workers, eq(workers.id, absences.workerId)).where(sql`${absences.startDate} <= current_date and ${absences.endDate} >= current_date and ${absences.status} = 'approved'`)
        : [],
      can(ctx, "team.read")
        ? tx
            .select({ id: workers.id, firstName: workers.firstName, lastName: workers.lastName })
            .from(workers)
            .where(
              and(
                isNull(workers.deletedAt),
                eq(workers.active, true),
                eq(workers.kind, "employee"),
                sql`${workers.id} not in (select worker_id from absences where start_date <= current_date and end_date >= current_date and status = 'approved')`,
                sql`${workers.id} not in (select sa.worker_id from site_assignments sa join sites s on s.id = sa.site_id where s.status in ('in_progress','planned','delayed') and s.deleted_at is null and coalesce(sa.start_date, s.start_date, '1900-01-01') <= current_date and coalesce(sa.end_date, s.end_date, '2999-12-31') >= current_date)`,
              ),
            )
        : [],
    ]);

    return { date: d, activeSites, lateSites: late, todayTasks, unpaidInvoices: unpaid, quotesToFollow, waitingQuotes: waiting, alerts: siteAlerts, pendingActions, pendingOrders, activeAutomations, aiActivity, absentToday, availableWorkers: available };
  });
}

/** Dernières notifications de la personne, les non lues d'abord : synthèse de l'accueil sur téléphone. */
export const recentNotifications = (ctx: Ctx, limit = 4) =>
  read(ctx, (tx) => tx.select({ id: notifications.id, title: notifications.title, body: notifications.body, link: notifications.link, readAt: notifications.readAt, createdAt: notifications.createdAt }).from(notifications).where(eq(notifications.userId, ctx.userId)).orderBy(sql`${notifications.readAt} is not null`, desc(notifications.createdAt)).limit(limit));

/** Simulation d'un décalage : aucune écriture, uniquement l'analyse des conséquences. */
export async function simulateShift(ctx: Ctx, siteId: string, days: number) {
  requirePerm(ctx, "sites.read");
  return read(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "sites.read", siteId);
    const [site] = await tx.select().from(sites).where(eq(sites.id, siteId));
    if (!site) throw notFound("Chantier");
    const shift = (d: string | null) => (d ? new Date(Date.parse(d) + days * 86400000).toISOString().slice(0, 10) : null);
    const team = await tx.select().from(siteAssignments).where(eq(siteAssignments.siteId, siteId));
    const newStart = shift(site.startDate);
    const newEnd = shift(site.endDate) ?? newStart;
    const conflicts = newStart && team.length ? await findConflicts(tx, team.map((t) => t.workerId), newStart, newEnd!, siteId) : [];
    const names = team.length ? await tx.select({ id: workers.id, firstName: workers.firstName, lastName: workers.lastName }).from(workers).where(inArray(workers.id, team.map((t) => t.workerId))) : [];
    const openTasks = await tx.select({ id: tasks.id, title: tasks.title, dueDate: tasks.dueDate }).from(tasks).where(and(eq(tasks.siteId, siteId), isNull(tasks.deletedAt), sql`${tasks.status} not in ('done','validated','cancelled')`));
    return {
      simulation: true,
      note: "Simulation uniquement : aucune donnée n'a été modifiée.",
      site: { name: site.name, from: { startDate: site.startDate, endDate: site.endDate }, to: { startDate: newStart, endDate: shift(site.endDate) } },
      tasksMoved: openTasks.map((t) => ({ title: t.title, from: t.dueDate, to: shift(t.dueDate) })),
      teamConflicts: conflicts.map((c) => ({ ...c, name: names.find((n) => n.id === c.workerId) ? `${names.find((n) => n.id === c.workerId)!.firstName} ${names.find((n) => n.id === c.workerId)!.lastName}`.trim() : c.workerId })),
    };
  });
}
