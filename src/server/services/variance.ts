import "server-only";
import { and, asc, eq, gte, sql } from "drizzle-orm";
import { absences, siteFindings, siteSnapshots, workers } from "../db/schema";
import { accessibleSiteIds, assertSiteAccess, can, type Ctx } from "../permissions";
import { notFound } from "../lib/errors";
import { dateFr } from "@/lib/format";
import { addDays, workdays } from "@/lib/workdays";
import { read, today } from "./_base";
import { canControl } from "./findings";
import { forecastSites } from "./forecast";
import { loadSiteFile } from "./site-check";

const done = (t: { status: string }) => t.status === "done" || t.status === "validated";
const CATEGORY: Record<string, string> = { labor: "Main-d'œuvre", material: "Matériaux", subcontracting: "Sous-traitance", equipment: "Matériel et location", other: "Autres", work: "Ouvrages complets" };

/**
 * Prévu contre réel pour un chantier, à partir des données enregistrées.
 * Une donnée absente est signalée (missing) : elle n'est jamais remplacée par un zéro.
 */
export async function siteVariance(ctx: Ctx, siteId: string) {
  if (!canControl(ctx)) throw notFound("Chantier");
  const money = can(ctx, "finance.read") && can(ctx, "field.site.budget");
  const billing = can(ctx, "invoices.read") && can(ctx, "quotes.read");
  return read(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "sites.write", siteId);
    const f = await loadSiteFile(tx, siteId);
    if (!f) throw notFound("Chantier");
    const now = today();
    const { site } = f;
    const [forecast] = await forecastSites(tx, ctx.companyId, [siteId]);
    const spentOn = await tx.execute(sql`select task_id, sum(greatest(extract(epoch from (ended_at - started_at)) / 60 - break_minutes, 0))::float as minutes, sum(greatest(extract(epoch from (ended_at - started_at)) / 3600 - break_minutes / 60.0, 0) * coalesce(hourly_cost_cents, 0))::float as cents, count(*) filter (where hourly_cost_cents is null)::int as unpriced from time_entries where site_id = ${siteId} and status <> 'rejected' and ended_at is not null group by task_id`);
    const clock = spentOn.rows as { task_id: string | null; minutes: number; cents: number; unpriced: number }[];
    const missing: string[] = [];

    // ----- Tâches -----
    const taskRows = f.tasks.map((t) => {
      const c = clock.find((x) => x.task_id === t.id);
      const actual = c ? c.minutes / 60 : 0;
      const late = !done(t) && t.dueDate && t.dueDate < now ? workdays(addDays(t.dueDate, 1), now).length : 0;
      return { id: t.id, title: t.title, status: t.status, start: t.startDate, due: t.dueDate, planned: t.estimatedHours, actual, late, over: !!t.estimatedHours && actual > t.estimatedHours * 1.15 };
    });
    const planned = f.tasks.every((t) => t.estimatedHours != null) && f.tasks.length ? f.tasks.reduce((s, t) => s + t.estimatedHours!, 0) : null;
    const pointed = clock.reduce((s, c) => s + c.minutes, 0) / 60;
    if (planned == null) missing.push("des heures estimées sur chaque tâche");
    if (!pointed) missing.push("des heures pointées");
    // Heures qui auraient dû être consommées pour l'avancement atteint.
    const earned = planned != null ? (planned * site.progress) / 100 : null;
    const hoursRatio = earned && pointed && site.progress >= 10 ? pointed / earned : null;

    // ----- Coûts, par nature -----
    const accepted = f.quotes.filter((q) => q.status === "accepted");
    const lines = f.lines.filter((l) => accepted.some((q) => q.id === l.quoteId));
    const labor = clock.reduce((s, c) => s + c.cents, 0);
    if (clock.some((c) => c.unpriced)) missing.push("le coût horaire de certains salariés");
    let costs: { label: string; planned: number | null; actual: number }[] | null = null;
    const budget = site.budgetCents || Math.round(accepted.reduce((s, q) => s + q.estimatedCostCents, 0)) || null;
    const spent = Math.round(labor + f.expenses.reduce((s, x) => s + x.e.amountHtCents, 0));
    if (money) {
      const plan = new Map<string, number>(), real = new Map<string, number>([["labor", labor]]);
      for (const l of lines) if (l.unitCostCents != null) plan.set(l.kind ?? "work", (plan.get(l.kind ?? "work") ?? 0) + l.quantity * l.unitCostCents);
      for (const { e } of f.expenses) { const k = e.category === "fuel" ? "other" : e.category; real.set(k, (real.get(k) ?? 0) + e.amountHtCents); }
      costs = Object.keys(CATEGORY).filter((k) => plan.has(k) || (real.get(k) ?? 0) > 0).map((k) => ({ label: CATEGORY[k], planned: plan.has(k) ? Math.round(plan.get(k)!) : null, actual: Math.round(real.get(k) ?? 0) }));
      // Un ouvrage complet mêle pose et fournitures : ses coûts ne se comparent qu'au total, pas nature par nature.
      if (plan.has("work")) costs = [{ label: "Total", planned: Math.round([...plan.values()].reduce((s, n) => s + n, 0)), actual: spent }, ...costs.filter((c) => c.actual > 0).map((c) => ({ ...c, planned: null }))];
      if (!budget) missing.push("un budget ou des coûts au devis");
    }

    // ----- Livraisons et consommations -----
    const deliveries = !can(ctx, "stock.read") ? [] : f.orders.filter((o) => o.po.expectedDate && (o.po.deliveredAt ? o.po.deliveredAt.toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" }) : now) > o.po.expectedDate && !["closed", "draft", "requested"].includes(o.po.status)).map((o) => ({ id: o.po.id, number: o.po.number, supplier: o.supplier, expected: o.po.expectedDate!, delivered: o.po.deliveredAt }));

    // ----- Ce qui a changé depuis le devis -----
    const signedAt = accepted.map((q) => q.acceptedAt ?? q.createdAt).sort((a, b) => a.getTime() - b.getTime())[0];
    const findings = await tx.select().from(siteFindings).where(and(eq(siteFindings.siteId, siteId), sql`${siteFindings.status} in ('open','confirmed')`));
    const extras = findings.filter((x) => x.kind === "extra_work" && (!x.need || can(ctx, x.need)));
    const changes = [
      ...(can(ctx, "quotes.read") ? f.quotes.filter((q) => q.parentQuoteId && q.status !== "refused").map((q) => ({ label: `Avenant ${q.number} : ${q.title}`, detail: q.status === "accepted" ? "Signé" : "Pas encore signé", href: `/quotes/${q.id}` })) : []),
      ...f.docs.filter((d) => d.kind === "plan" && !d.replacedAt && d.versionNo > 1 && signedAt && d.createdAt > signedAt).map((d) => ({ label: `Plan modifié : ${d.name}`, detail: `Version ${d.versionNo}, ${dateFr(d.createdAt)}`, href: `/documents/${d.id}` })),
      ...(extras.length ? [{ label: extras.length > 1 ? `${extras.length} demandes peut-être hors devis` : "Une demande peut-être hors devis", detail: "À confirmer", href: `/sites/${siteId}/controle?tab=travaux` }] : []),
    ];

    // ----- Ce qui peut gêner les 14 prochains jours -----
    const soon = addDays(now, 14);
    const next: { tone: "red" | "amber"; title: string; detail: string; href?: string }[] = [];
    for (const t of f.tasks.filter((x) => !done(x) && x.startDate && x.startDate >= now && x.startDate <= soon)) {
      const waiting = f.deps.filter((d) => d.taskId === t.id).map((d) => f.tasks.find((x) => x.id === d.dependsOnId)).filter((x) => x && !done(x));
      const stuck = waiting.filter((x) => (x!.dueDate && x!.dueDate < now) || x!.status === "blocked");
      if (stuck.length) next.push({ tone: "red", title: `« ${t.title} » risque de ne pas démarrer`, detail: `Prévue le ${dateFr(t.startDate)}, elle attend « ${stuck[0]!.title} », ${stuck[0]!.status === "blocked" ? "bloquée" : "en retard"}.`, href: `/planning/tasks/${t.id}` });
      if (!f.people.some((p) => p.taskId === t.id)) next.push({ tone: "amber", title: `Personne sur « ${t.title} »`, detail: `La tâche commence le ${dateFr(t.startDate)}.`, href: `/planning/tasks/${t.id}` });
    }
    const crew = [...new Set(f.people.map((p) => p.workerId))];
    if (crew.length) {
      const away = await tx.select({ a: absences, first: workers.firstName, last: workers.lastName }).from(absences).innerJoin(workers, eq(workers.id, absences.workerId)).where(and(eq(absences.status, "approved"), sql`${absences.startDate} <= ${soon} and ${absences.endDate} >= ${now}`));
      for (const { a, first, last } of away) for (const t of f.tasks.filter((x) => !done(x) && f.people.some((p) => p.taskId === x.id && p.workerId === a.workerId) && (x.startDate ?? x.dueDate ?? "9") <= a.endDate && (x.dueDate ?? x.startDate ?? "0") >= a.startDate)) next.push({ tone: "amber", title: `${`${first} ${last}`.trim()} sera absent`, detail: `Du ${dateFr(a.startDate)} au ${dateFr(a.endDate)}, pendant « ${t.title} ».`, href: `/planning/tasks/${t.id}` });
    }
    if (can(ctx, "stock.read")) for (const o of f.orders.filter((x) => ["approved", "ordered", "partially_delivered"].includes(x.po.status) && x.po.expectedDate && x.po.expectedDate <= soon)) {
      const late = o.po.expectedDate! < now;
      next.push({ tone: late ? "red" : "amber", title: late ? `Livraison ${o.po.number} en retard` : `Livraison ${o.po.number} attendue`, detail: `${o.supplier}, prévue le ${dateFr(o.po.expectedDate)}.`, href: `/purchases/${o.po.id}` });
    }
    for (const e of f.events.filter((x) => x.kind === "blocker" && x.status === "open")) next.push({ tone: "red", title: `Blocage : ${e.title}`, detail: `Signalé le ${dateFr(e.createdAt)}, toujours ouvert.`, href: `/sites/${siteId}` });

    const trend = await tx.select().from(siteSnapshots).where(and(eq(siteSnapshots.siteId, siteId), gte(siteSnapshots.day, addDays(now, -60)))).orderBy(asc(siteSnapshots.day));
    const market = accepted.reduce((s, q) => s + q.totalHtCents, 0), billed = f.invoices.reduce((s, i) => s + i.totalHtCents, 0);
    return {
      site: { id: site.id, name: site.name, status: site.status, progress: site.progress, startDate: site.startDate, endDate: site.endDate, actualEndDate: site.actualEndDate },
      forecast: forecast ? { expectedProgress: forecast.expectedProgress, projectedEnd: forecast.projectedEnd, lateDays: forecast.lateDays, projectedCostCents: money ? forecast.projectedCostCents : null } : null,
      overdueDays: site.endDate && site.endDate < now && !["completed", "archived"].includes(site.status) ? workdays(addDays(site.endDate, 1), now).length : 0,
      hours: { planned, pointed, earned, ratio: hoursRatio, abnormal: hoursRatio != null && hoursRatio > 1.15 },
      photo: f.photo && f.photo.status !== "dismissed" ? { percent: f.photo.percent, at: f.photo.createdAt } : null,
      money: money ? { budget, spent, costs: costs! } : null,
      billing: billing && market ? { market, billed, billedRate: (billed / market) * 100 } : null,
      tasks: taskRows, deliveries, changes, next: next.sort((a, b) => (a.tone === b.tone ? 0 : a.tone === "red" ? -1 : 1)).slice(0, 12),
      trend: trend.map((s) => ({ day: s.day, progress: s.progress, expected: s.expectedProgress, lateDays: s.lateDays })),
      missing,
    };
  });
}
export type SiteVariance = Awaited<ReturnType<typeof siteVariance>>;

/** Tous les chantiers en cours, du plus en écart au moins en écart. */
export async function varianceOverview(ctx: Ctx) {
  if (!canControl(ctx)) throw notFound("Contrôle");
  const money = can(ctx, "field.site.budget") && can(ctx, "finance.read");
  return read(ctx, async (tx) => {
    const ids = await accessibleSiteIds(tx, ctx, "sites.write");
    const rows = await forecastSites(tx, ctx.companyId, ids);
    const extra = await tx.execute(sql`select s.id, (select sum(estimated_hours)::float from tasks where site_id = s.id and deleted_at is null and status <> 'cancelled') as planned, (select count(*)::int from tasks where site_id = s.id and deleted_at is null and status <> 'cancelled' and estimated_hours is null) as unknown, (select sum(greatest(extract(epoch from (ended_at - started_at)) / 3600 - break_minutes / 60.0, 0))::float from time_entries where site_id = s.id and status <> 'rejected' and ended_at is not null) as hours, (select late_days from site_snapshots where site_id = s.id and day <= current_date - 7 order by day desc limit 1) as before from sites s where s.company_id = ${ctx.companyId} and s.deleted_at is null and s.status in ('in_progress','delayed')`);
    const by = new Map((extra.rows as { id: string; planned: number | null; unknown: number; hours: number | null; before: number | null }[]).map((x) => [x.id, x]));
    return rows.map((r) => {
      const x = by.get(r.siteId);
      const earned = x?.planned && !x.unknown && r.progress >= 10 ? (x.planned * r.progress) / 100 : null;
      const overdue = r.endDate < today() && r.progress < 100 ? workdays(addDays(r.endDate, 1), today()).length : 0;
      return { siteId: r.siteId, name: r.name, progress: r.progress, expected: r.expectedProgress, endDate: r.endDate, projectedEnd: r.projectedEnd, lateDays: Math.max(r.lateDays, overdue), lateBefore: x?.before ?? null, hoursRatio: earned && x?.hours ? x.hours / earned : null, spentCents: money ? r.spentCents : null, budgetCents: money ? r.budgetCents : null, projectedCostCents: money ? r.projectedCostCents : null };
    }).sort((a, b) => b.lateDays - a.lateDays || a.progress - a.expected - (b.progress - b.expected));
  });
}
