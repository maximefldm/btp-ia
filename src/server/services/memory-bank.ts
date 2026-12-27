import "server-only";
import { z } from "zod";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Tx } from "../db";
import { lessons, siteEvents, siteFindings, sites, users } from "../db/schema";
import { accessibleSiteIds, assertSiteAccess, can, grantOf, siteFilter, type Ctx } from "../permissions";
import { record } from "../events/record";
import { forbidden, notFound } from "../lib/errors";
import { alike, words } from "@/lib/findings";
import { workdays } from "@/lib/workdays";
import { mutate, parse, read, zId, zOptText, zText } from "./_base";

/**
 * Mémoire de l'entreprise : ce qu'elle a appris sur ses propres chantiers.
 * Tout est calculé sur ses données à elle ; rien n'est partagé avec une autre entreprise, ni moyenné entre entreprises.
 */
const staff = (ctx: Ctx) => { if (["client", "subcontractor"].includes(ctx.role) || !can(ctx, "sites.read")) throw notFound("Mémoire de l'entreprise"); };
/** Les bilans chiffrés comparent des chantiers et des personnes entre eux : réservés à l'encadrement. */
export const canSeeRecord = (ctx: Ctx) => !["client", "subcontractor", "worker"].includes(ctx.role) && can(ctx, "sites.write");
const canSeeMoney = (ctx: Ctx) => grantOf(ctx, "finance.read")?.scope === "all";

export const LESSON_KIND = { problem: "Problème résolu", method: "Méthode efficace", supplier: "Fournisseur", material: "Matériau", client: "Relation client" } as const;

export interface PastSite {
  id: string; name: string; workType: string | null; endedOn: string | null;
  plannedDays: number | null; actualDays: number | null;
  plannedHours: number | null; actualHours: number | null;
  plannedCostCents: number | null; actualCostCents: number | null; laborCents: number; plannedLaborCents: number | null;
  saleCents: number | null; extraCents: number; incidents: number; lateOrders: number;
}

/** Chantiers terminés : prévu contre réel. Une valeur jamais saisie reste vide, elle n'est pas comptée comme zéro. */
export async function pastSites(tx: Tx, companyId: string, ids: string[] | null = null): Promise<PastSite[]> {
  const r = await tx.execute(sql`
    select s.id, s.name, s.work_type, s.start_date::text, s.end_date::text, s.budget_cents,
      coalesce(s.actual_start_date, h.first)::text as began, coalesce(s.actual_end_date, h.last)::text as ended,
      k.hours as task_hours, k.missing as task_missing, h.hours as real_hours, h.cents as labor_cents, h.missing_cost,
      q.sale, q.cost, q.extra, q.labor as quoted_labor, e.cents as expense_cents, coalesce(ev.n, 0)::int as incidents, coalesce(po.late, 0)::int as late_orders
    from sites s
    left join lateral (select sum(estimated_hours)::float as hours, count(*) filter (where estimated_hours is null)::int as missing from tasks where site_id = s.id and deleted_at is null and status <> 'cancelled') k on true
    left join lateral (select sum(greatest(extract(epoch from (ended_at - started_at)) / 3600 - break_minutes / 60.0, 0))::float as hours, sum(greatest(extract(epoch from (ended_at - started_at)) / 3600 - break_minutes / 60.0, 0) * coalesce(hourly_cost_cents, 0))::float as cents, count(*) filter (where hourly_cost_cents is null)::int as missing_cost, min((started_at at time zone 'Europe/Paris')::date) as first, max((started_at at time zone 'Europe/Paris')::date) as last from time_entries where site_id = s.id and status <> 'rejected' and ended_at is not null) h on true
    left join lateral (select sum(total_ht_cents)::float as sale, sum(estimated_cost_cents)::float as cost, sum(total_ht_cents) filter (where parent_quote_id is not null)::float as extra, (select sum(l.quantity * l.unit_cost_cents) from quote_lines l join quotes x on x.id = l.quote_id where x.site_id = s.id and x.status = 'accepted' and x.deleted_at is null and l.kind = 'labor')::float as labor from quotes where site_id = s.id and status = 'accepted' and deleted_at is null) q on true
    left join lateral (select sum(amount_ht_cents)::float as cents from expenses where site_id = s.id) e on true
    left join lateral (select count(*) as n from site_events where site_id = s.id and kind in ('incident','blocker')) ev on true
    left join lateral (select count(*) as late from purchase_orders where site_id = s.id and status <> 'cancelled' and expected_date is not null and (delivered_at at time zone 'Europe/Paris')::date > expected_date) po on true
    where s.company_id = ${companyId} and s.deleted_at is null and (s.status = 'completed' or (s.status = 'archived' and s.actual_end_date is not null))
    order by coalesce(s.actual_end_date, s.end_date) desc nulls last limit 500`);
  return (r.rows as Record<string, string | number | null>[]).filter((x) => !ids || ids.includes(x.id as string)).map((x) => {
    const n = (v: string | number | null) => (v == null ? null : Number(v));
    const days = (a: unknown, b: unknown) => (a && b && a <= b ? Math.max(workdays(a as string, b as string).length, 1) : null);
    const labor = n(x.labor_cents) ?? 0, spent = n(x.expense_cents) ?? 0;
    const hours = n(x.real_hours) || null;
    return {
      id: x.id as string, name: x.name as string, workType: x.work_type as string | null, endedOn: (x.ended ?? x.end_date) as string | null,
      plannedDays: days(x.start_date, x.end_date), actualDays: days(x.began, x.ended),
      plannedHours: n(x.task_hours) && !n(x.task_missing) ? n(x.task_hours) : null, actualHours: hours,
      plannedCostCents: n(x.cost) || n(x.budget_cents) || null,
      // Sans heures ou sans dépenses enregistrées, le coût réel serait faux : on ne le donne pas.
      actualCostCents: hours && spent && !n(x.missing_cost) ? Math.round(labor + spent) : null,
      laborCents: Math.round(labor), plannedLaborCents: n(x.quoted_labor) ? Math.round(n(x.quoted_labor)!) : null,
      saleCents: n(x.sale) || null, extraCents: n(x.extra) ?? 0, incidents: Number(x.incidents), lateOrders: Number(x.late_orders),
    };
  });
}

/** Valeur à une position de la liste triée (0,5 = la moitié des cas), avec interpolation. */
export function quantile(list: number[], q: number) {
  const s = [...list].sort((a, b) => a - b);
  if (!s.length) return null;
  const p = (s.length - 1) * q, i = Math.floor(p);
  return s[i] + ((s[i + 1] ?? s[i]) - s[i]) * (p - i);
}
export interface Ratio { n: number; low: number; mid: number; high: number }
/** Réel divisé par prévu. Bornes : un quart des chantiers font mieux, un quart font moins bien. */
export function ratioOf(list: PastSite[], planned: (s: PastSite) => number | null, actual: (s: PastSite) => number | null): Ratio | null {
  const r = list.flatMap((s) => { const p = planned(s), a = actual(s); return p && a ? [a / p] : []; });
  return r.length ? { n: r.length, low: quantile(r, 0.25)!, mid: quantile(r, 0.5)!, high: quantile(r, 0.75)! } : null;
}
export const ratiosFor = (list: PastSite[]) => ({
  days: ratioOf(list, (s) => s.plannedDays, (s) => s.actualDays),
  hours: ratioOf(list, (s) => s.plannedHours, (s) => s.actualHours),
  cost: ratioOf(list, (s) => s.plannedCostCents, (s) => s.actualCostCents),
  // Coût hors main-d'œuvre, au même taux horaire des deux côtés : l'écart d'heures n'y est pas compté une seconde fois.
  purchases: ratioOf(list, (s) => (s.plannedCostCents && s.plannedHours && s.actualHours ? Math.max(s.plannedCostCents - (s.plannedHours * s.laborCents) / s.actualHours, 0) : null), (s) => (s.actualCostCents ? s.actualCostCents - s.laborCents : null)),
});

/** Chantiers comparables : même type de travaux ou intitulé proche, puis taille voisine. */
export function similarSites(list: PastSite[], to: { text: string; workType?: string | null; saleCents?: number | null; id?: string }) {
  return list
    .filter((s) => s.id !== to.id)
    .map((s) => {
      const type = to.workType && s.workType ? alike(to.workType, s.workType) : 0;
      const text = alike(`${s.name} ${s.workType ?? ""}`, to.text);
      const size = to.saleCents && s.saleCents ? Math.min(to.saleCents, s.saleCents) / Math.max(to.saleCents, s.saleCents) : null;
      return { site: s, type: Math.max(type, text), size, score: Math.max(type, text) * 0.7 + (size ?? 0.5) * 0.3 };
    })
    .filter((x) => x.type >= 0.5 && (x.size == null || x.size >= 0.2))
    .sort((a, b) => b.score - a.score)
    .slice(0, 12);
}

/** Causes de dépassement constatées, chacune avec sa règle : aucune n'est devinée. */
export function overrunCauses(list: PastSite[]) {
  const over = list.filter((s) => s.plannedCostCents && s.actualCostCents && s.actualCostCents > s.plannedCostCents * 1.05);
  const count = (f: (s: PastSite) => boolean) => over.filter(f).map((s) => s.id);
  const causes = [
    { key: "hours", label: "Heures plus longues que prévu", sites: count((s) => !!s.plannedHours && !!s.actualHours && s.actualHours > s.plannedHours * 1.1) },
    { key: "purchases", label: "Achats plus chers que prévu", sites: count((s) => s.plannedLaborCents != null && s.actualCostCents! - s.laborCents > (s.plannedCostCents! - s.plannedLaborCents) * 1.1) },
    { key: "delay", label: "Chantier plus long que prévu", sites: count((s) => !!s.plannedDays && !!s.actualDays && s.actualDays > s.plannedDays * 1.1) },
    { key: "late_orders", label: "Livraisons en retard", sites: count((s) => s.lateOrders > 0) },
    { key: "incidents", label: "Incidents ou blocages", sites: count((s) => s.incidents > 0) },
    { key: "no_extra", label: "Aucun avenant signé", sites: count((s) => s.extraCents === 0) },
  ].filter((c) => c.sites.length).sort((a, b) => b.sites.length - a.sites.length);
  return { over: over.length, measured: list.filter((s) => s.plannedCostCents && s.actualCostCents).length, causes };
}

/** Ponctualité des fournisseurs et écarts de livraison. */
export async function supplierRecord(tx: Tx, companyId: string) {
  const r = await tx.execute(sql`
    select p.id, p.name, count(*)::int as orders, count(*) filter (where o.expected_date is not null and o.delivered_at is not null)::int as dated,
      count(*) filter (where o.expected_date is not null and (o.delivered_at at time zone 'Europe/Paris')::date <= o.expected_date)::int as on_time,
      avg(greatest((o.delivered_at at time zone 'Europe/Paris')::date - o.expected_date, 0)) filter (where o.expected_date is not null and o.delivered_at is not null)::float as late_days,
      count(*) filter (where o.status = 'closed')::int as incomplete, sum(o.total_ht_cents)::float as cents
    from purchase_orders o join suppliers p on p.id = o.supplier_id
    where o.company_id = ${companyId} and o.status in ('delivered','closed') and o.created_at > now() - interval '3 years' group by p.id, p.name`);
  return (r.rows as { id: string; name: string; orders: number; dated: number; on_time: number; late_days: number | null; incomplete: number; cents: number }[])
    .map((s) => ({ id: s.id, name: s.name, orders: s.orders, dated: s.dated, onTimeRate: s.dated ? s.on_time / s.dated : null, lateDays: s.late_days == null ? null : Math.round(s.late_days * 10) / 10, incomplete: s.incomplete, cents: Number(s.cents) }))
    .sort((a, b) => (b.onTimeRate ?? -1) - (a.onTimeRate ?? -1) || a.incomplete - b.incomplete || b.orders - a.orders);
}

/** Rendements constatés : heures pointées sur une tâche finie, divisées par la quantité du devis qui porte son nom. */
async function yields(tx: Tx, companyId: string) {
  const r = await tx.execute(sql`
    select t.title, t.site_id, l.unit, sum(distinct_l.q)::float as quantity, max(h.hours)::float as hours, max(t.estimated_hours)::float as planned
    from tasks t
    join lateral (select sum(greatest(extract(epoch from (ended_at - started_at)) / 3600 - break_minutes / 60.0, 0)) as hours from time_entries where task_id = t.id and status <> 'rejected' and ended_at is not null) h on h.hours > 0
    join lateral (select q.id, x.unit, sum(x.quantity) as q, count(*) over () as units from quote_lines x join quotes q on q.id = x.quote_id where q.site_id = t.site_id and q.status = 'accepted' and q.deleted_at is null and coalesce(x.section, x.label) = t.title and x.unit in ('m²','m2','ml','m³','m3','u') group by q.id, x.unit) distinct_l on distinct_l.units = 1
    cross join lateral (select distinct_l.unit) l
    where t.company_id = ${companyId} and t.deleted_at is null and t.status in ('done','validated') group by t.id, t.title, t.site_id, l.unit`);
  const groups = new Map<string, { label: string; unit: string; rates: number[]; planned: number[] }>();
  for (const x of r.rows as { title: string; unit: string; quantity: number; hours: number; planned: number | null }[]) {
    if (!(x.quantity > 0)) continue;
    const key = `${words(x.title).sort().join(" ")}|${x.unit}`;
    const g = groups.get(key) ?? { label: x.title, unit: x.unit, rates: [], planned: [] };
    g.rates.push(x.hours / x.quantity);
    if (x.planned) g.planned.push(x.planned / x.quantity);
    groups.set(key, g);
  }
  return [...groups.values()].map((g) => ({ label: g.label, unit: g.unit, n: g.rates.length, hoursPerUnit: quantile(g.rates, 0.5)!, plannedPerUnit: quantile(g.planned, 0.5) })).sort((a, b) => b.n - a.n || a.label.localeCompare(b.label)).slice(0, 40);
}

const hideMoney = (s: PastSite): PastSite => ({ ...s, plannedCostCents: null, actualCostCents: null, laborCents: 0, plannedLaborCents: null, saleCents: null, extraCents: 0 });

/** Bilan des chantiers terminés, dans le périmètre de la personne ; les montants seulement si elle voit toutes les finances. */
export async function companyRecord(ctx: Ctx, workType?: string | null) {
  if (!canSeeRecord(ctx)) throw forbidden("Le bilan des chantiers est réservé à l'encadrement");
  const money = canSeeMoney(ctx);
  return read(ctx, async (tx) => {
    const ids = await accessibleSiteIds(tx, ctx, "sites.write");
    const all = await pastSites(tx, ctx.companyId, ids);
    const list = workType ? all.filter((s) => s.workType && alike(s.workType, workType) >= 0.6) : all;
    const types = [...new Set(all.map((s) => s.workType).filter((t): t is string => !!t))].sort();
    const ratios = ratiosFor(list);
    return {
      types, sites: money ? list : list.map(hideMoney), money,
      ratios: { ...ratios, cost: money ? ratios.cost : null, purchases: money ? ratios.purchases : null },
      overruns: money ? overrunCauses(list) : null,
      suppliers: can(ctx, "stock.read") ? (await supplierRecord(tx, ctx.companyId)).map((s) => (money ? s : { ...s, cents: 0 })) : [],
      yields: ids === null ? await yields(tx, ctx.companyId) : [],
    };
  });
}

// ---------- Leçons ----------

export const lessonInput = z.object({
  siteId: zId.nullish().transform((v) => v ?? null),
  kind: z.enum(["problem", "method", "supplier", "material", "client"]).default("problem"),
  title: zText(200), problem: zOptText(4000), solution: zText(4000), workType: zOptText(120),
});
export async function saveLesson(ctx: Ctx, input: z.input<typeof lessonInput>) {
  staff(ctx);
  if (!can(ctx, "sites.write")) throw forbidden("Seul un responsable peut enrichir la mémoire de l'entreprise");
  const d = parse(lessonInput, input);
  return mutate(ctx, async (tx) => {
    let workType = d.workType;
    if (d.siteId) {
      await assertSiteAccess(tx, ctx, "sites.write", d.siteId);
      workType ??= (await tx.select({ t: sites.workType }).from(sites).where(eq(sites.id, d.siteId)))[0]?.t ?? null;
    }
    const [row] = await tx.insert(lessons).values({ ...d, workType, companyId: ctx.companyId, source: { type: "manual" }, createdBy: ctx.userId }).returning();
    await record(tx, ctx, { type: "lesson.saved", entityType: "lesson", entityId: row.id, payload: { title: row.title, siteId: row.siteId } });
    return row;
  });
}
export async function removeLesson(ctx: Ctx, id: string) {
  staff(ctx);
  const lid = parse(zId, id);
  return mutate(ctx, async (tx) => {
    const [l] = await tx.select().from(lessons).where(eq(lessons.id, lid));
    // Son auteur ou la direction ; un collègue ne peut pas effacer ce qu'un autre a appris.
    if (!l?.active) throw notFound("Leçon");
    if (l.createdBy !== ctx.userId && !["owner", "admin"].includes(ctx.role)) throw forbidden("Seuls l'auteur et la direction peuvent retirer cette leçon");
    await tx.update(lessons).set({ active: false }).where(eq(lessons.id, lid));
    await record(tx, ctx, { type: "lesson.removed", entityType: "lesson", entityId: lid, payload: { title: l.title } });
  });
}

/** « Comment avait-on réglé ça ? » : leçons, incidents résolus et points réglés, du plus proche au moins proche. */
export async function searchMemory(ctx: Ctx, query?: string | null, limit = 30) {
  staff(ctx);
  const q = query?.trim().slice(0, 300) ?? "";
  return read(ctx, async (tx) => {
    const ids = await accessibleSiteIds(tx, ctx, "sites.read");
    const known = await tx.select({ l: lessons, site: sites.name, author: users.name }).from(lessons).leftJoin(sites, eq(sites.id, lessons.siteId)).leftJoin(users, eq(users.id, lessons.createdBy)).where(eq(lessons.active, true)).orderBy(desc(lessons.createdAt)).limit(2000);
    const rows: { id: string; type: "lesson" | "event" | "finding"; kind: string; title: string; problem: string | null; solution: string | null; site: string | null; siteId: string | null; workType: string | null; at: Date; author: string | null; mine: boolean }[] = known.map(({ l, site, author }) => {
      const here = !l.siteId || ids === null || ids.includes(l.siteId); // la leçon sert à tous, le nom d'un chantier hors périmètre reste masqué
      return { id: l.id, type: "lesson", kind: LESSON_KIND[l.kind], title: l.title, problem: l.problem, solution: l.solution, site: here ? site : null, siteId: here ? l.siteId : null, workType: l.workType, at: l.createdAt, author, mine: l.createdBy === ctx.userId || ["owner", "admin"].includes(ctx.role) };
    });
    const linked = new Set(known.map((k) => k.l.source.id));
    if (q) {
      const past = await tx.select({ e: siteEvents, site: sites.name, workType: sites.workType }).from(siteEvents).innerJoin(sites, eq(sites.id, siteEvents.siteId)).where(and(isNull(sites.deletedAt), siteFilter(siteEvents.siteId, ids), inArray(siteEvents.kind, ["incident", "blocker"]))).orderBy(desc(siteEvents.createdAt)).limit(2000);
      for (const { e, site, workType } of past) if (!linked.has(e.id)) rows.push({ id: e.id, type: "event", kind: e.kind === "incident" ? "Incident" : "Blocage", title: e.title, problem: e.body, solution: null, site, siteId: e.siteId, workType, at: e.createdAt, author: null, mine: false });
      if (canSeeRecord(ctx)) {
        const done = await tx.select({ f: siteFindings, site: sites.name, workType: sites.workType }).from(siteFindings).innerJoin(sites, eq(sites.id, siteFindings.siteId)).where(and(isNull(sites.deletedAt), siteFilter(siteFindings.siteId, ids), eq(siteFindings.status, "resolved"), sql`${siteFindings.decidedBy} is not null and ${siteFindings.decisionNote} is not null`)).limit(1000);
        for (const { f, site, workType } of done) if (!linked.has(f.id) && (!f.need || can(ctx, f.need))) rows.push({ id: f.id, type: "finding", kind: "Point réglé", title: f.title, problem: f.explanation, solution: f.decisionNote, site, siteId: f.siteId, workType, at: f.createdAt, author: null, mine: false });
      }
    }
    if (!q) return rows.slice(0, limit);
    const wanted = words(q);
    if (!wanted.length) return [];
    return rows
      .map((r) => {
        const title = words(`${r.title} ${r.workType ?? ""}`), all = words(`${r.title} ${r.problem ?? ""} ${r.solution ?? ""} ${r.workType ?? ""} ${r.site ?? ""}`);
        const hit = (l: string[]) => wanted.filter((w) => l.some((x) => x === w || (w.length > 4 && x.startsWith(w.slice(0, 5))))).length / wanted.length;
        return { r, s: hit(all) + hit(title) * 0.5 + (r.solution ? 0.2 : 0) };
      })
      .filter((x) => x.s >= 0.45)
      .sort((a, b) => b.s - a.s)
      .slice(0, limit)
      .map((x) => x.r);
  });
}
export type MemoryRow = Awaited<ReturnType<typeof searchMemory>>[number];
