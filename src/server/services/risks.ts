import "server-only";
import { companyOpen } from "../lib/trial";
import { eachCompany } from "../jobs/each-company";
import { z } from "zod";
import { and, asc, desc, eq, inArray, isNull, ne, notInArray, or, sql } from "drizzle-orm";
import { withSystem, withTenant, type Tx } from "../db";
import { absences, companies, domainEvents, invoiceDueNow, invoiceDueSince, invoices, clients, purchaseOrders, quotes, risks, scheduledJobs, siteAssignments, siteFindings, sites, stockItems, suppliers, taskAssignees, taskDependencies, tasks, users, workers } from "../db/schema";
import { accessibleSiteIds, assertSiteAccess, can, grantOf, requirePerm, siteFilter, type Ctx } from "../permissions";
import { record } from "../events/record";
import { resolveAlerts, upsertAlert } from "../events/processor";
import { AppError, notFound } from "../lib/errors";
import { alike } from "@/lib/findings";
import { RISK_RULES, type RiskDraft, type RiskRule } from "@/lib/risks";
import { dateFr, euros, periodFr } from "@/lib/format";
import { addDays, workdays } from "@/lib/workdays";
import { mutate, parse, read, today, zDate, zId, zOptText } from "./_base";
import { forecastSites } from "./forecast";
import { supplierRecord } from "./memory-bank";
import { createTask } from "./tasks";

/*
 * Règles écrites, sans IA : chaque risque cite les données qui le fondent.
 * « Constaté » : l'événement est déjà dans les données. « Probable » : projection, l'événement n'a pas eu lieu.
 */
const pct = (x: number) => `${Math.round(x * 100)} %`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;
const median = (l: number[]) => (l.length ? [...l].sort((a, b) => a - b)[Math.floor((l.length - 1) / 2)] : null);

async function detect(tx: Tx, companyId: string): Promise<RiskDraft[]> {
  const now = today();
  const out: RiskDraft[] = [];
  const active = await tx.select().from(sites).where(and(eq(sites.companyId, companyId), isNull(sites.deletedAt), inArray(sites.status, ["planned", "in_progress", "delayed"])));
  const site = new Map(active.map((s) => [s.id, s]));
  const link = (id: string) => `/sites/${id}`;
  const open = await tx.select().from(tasks).where(and(eq(tasks.companyId, companyId), isNull(tasks.deletedAt), sql`${tasks.status} not in ('done','validated','cancelled')`));
  const people = await tx.select({ taskId: taskAssignees.taskId, workerId: workers.id, first: workers.firstName, last: workers.lastName }).from(taskAssignees).innerJoin(workers, eq(workers.id, taskAssignees.workerId)).where(and(eq(workers.companyId, companyId), isNull(workers.deletedAt)));
  const nameOf = (p: { first: string; last: string }) => `${p.first} ${p.last}`.trim();
  const start = (t: (typeof open)[number]) => t.startDate ?? t.dueDate, end = (t: (typeof open)[number]) => t.dueDate ?? t.startDate;

  // ----- Retard, budget, rentabilité -----
  for (const s of active) if (s.endDate && s.endDate < now && s.progress < 100) {
    const days = workdays(addDays(s.endDate, 1), now).length;
    out.push({ key: `delay:${s.id}`, rule: "delay", siteId: s.id, certainty: "confirmed", level: 1, title: `« ${s.name} » a dépassé sa date de fin`, explanation: `La fin prévue est passée depuis ${plural(days, "jour ouvré", "jours ouvrés")} et le chantier est à ${s.progress} %.`, data: [{ label: "Fin prévue", value: dateFr(s.endDate), href: link(s.id) }, { label: "Avancement", value: `${s.progress} %` }], proposal: "Fixez une nouvelle date avec le client, puis recalculez le planning.", expectedOn: s.endDate });
  }
  const accepted = await tx.select({ siteId: quotes.siteId, ht: sql<number>`sum(${quotes.totalHtCents})::float`, cost: sql<number>`sum(${quotes.estimatedCostCents})::float`, bare: sql<number>`count(*) filter (where ${quotes.estimatedCostCents} = 0)::int` }).from(quotes).where(and(eq(quotes.companyId, companyId), eq(quotes.status, "accepted"), isNull(quotes.deletedAt), sql`${quotes.siteId} is not null`)).groupBy(quotes.siteId);
  for (const f of await forecastSites(tx, companyId)) {
    if ((f.risk === "late" || f.risk === "both") && f.projectedEnd) out.push({ key: `delay:${f.siteId}`, rule: "delay", siteId: f.siteId, certainty: "probable", level: f.lateDays >= 10 ? 1 : 2, title: `« ${f.name} » risque de finir en retard`, explanation: `Au rythme actuel, la fin serait vers le ${dateFr(f.projectedEnd)}, soit ${plural(f.lateDays, "jour ouvré", "jours ouvrés")} après la date prévue.`, data: [{ label: "Avancement", value: `${f.progress} %`, href: link(f.siteId) }, { label: "Attendu aujourd'hui", value: `${f.expectedProgress} %, d'après ${f.basis === "tasks" ? "les tâches datées" : "le temps écoulé"}` }, { label: "Fin prévue", value: dateFr(f.endDate) }], proposal: "Renforcez l'équipe ou avancez une tâche qui bloque les autres.", expectedOn: f.projectedEnd });
    if (f.budgetCents && f.spentCents > f.budgetCents) out.push({ key: `budget:${f.siteId}`, rule: "budget", siteId: f.siteId, certainty: "confirmed", level: 1, title: `« ${f.name} » a dépassé son budget`, explanation: `${euros(f.spentCents - f.budgetCents)} de plus que prévu, à ${f.progress} % d'avancement.`, data: [{ label: "Dépensé", value: euros(f.spentCents), href: link(f.siteId) }, { label: "Prévu", value: euros(f.budgetCents) }], proposal: "Regardez les plus grosses dépenses, et si des travaux en plus sont à facturer." });
    else if (f.budgetCents && f.projectedCostCents && f.projectedCostCents > f.budgetCents * 1.1) out.push({ key: `budget:${f.siteId}`, rule: "budget", siteId: f.siteId, certainty: "probable", level: f.projectedCostCents > f.budgetCents * 1.25 ? 1 : 2, title: `« ${f.name} » risque de dépasser son budget`, explanation: `À ce rythme, le chantier coûterait environ ${euros(f.projectedCostCents)} pour ${euros(f.budgetCents)} prévus.`, data: [{ label: "Dépensé", value: euros(f.spentCents), href: link(f.siteId) }, { label: "Avancement", value: `${f.progress} %` }, { label: "Prévu", value: euros(f.budgetCents) }], proposal: "Comparez les achats restants au devis avant de commander." });
    const q = accepted.find((x) => x.siteId === f.siteId);
    if (q && q.ht > 0 && q.cost > 0 && !q.bare && f.projectedCostCents) {
      const planned = (q.ht - q.cost) / q.ht, likely = (q.ht - f.projectedCostCents) / q.ht;
      if (planned - likely >= 0.05) out.push({ key: `margin:${f.siteId}`, rule: "margin", siteId: f.siteId, certainty: "probable", level: likely < 0 ? 1 : 2, title: likely < 0 ? `« ${f.name} » pourrait finir à perte` : `La marge de « ${f.name} » baisse`, explanation: `Marge attendue à la fin : ${pct(likely)}, contre ${pct(planned)} au devis.`, data: [{ label: "Vendu", value: `${euros(q.ht)} HT`, href: link(f.siteId) }, { label: "Coût prévu au devis", value: euros(q.cost) }, { label: "Coût probable à la fin", value: euros(f.projectedCostCents) }], proposal: "Vérifiez les heures et les travaux supplémentaires pas encore facturés." });
    }
  }

  // ----- Livraisons qui gênent le planning -----
  const orders = await tx.select({ o: purchaseOrders, supplier: suppliers.name }).from(purchaseOrders).innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId)).where(and(eq(purchaseOrders.companyId, companyId), inArray(purchaseOrders.status, ["ordered", "partially_delivered"]), sql`${purchaseOrders.expectedDate} is not null and ${purchaseOrders.siteId} is not null`));
  const history = orders.length ? await supplierRecord(tx, companyId) : [];
  for (const { o, supplier } of orders) {
    const s = site.get(o.siteId!), expected = o.expectedDate!;
    if (!s) continue;
    const h = history.find((x) => x.id === o.supplierId);
    const next = open.filter((t) => t.siteId === s.id && t.status === "todo" && start(t)).sort((a, b) => start(a)!.localeCompare(start(b)!));
    if (expected < now) {
      const hit = next.find((t) => start(t)! <= addDays(now, 7));
      out.push({ key: `delivery:${o.id}`, rule: "delivery", siteId: s.id, certainty: "confirmed", level: hit ? 1 : 2, title: `Livraison ${o.number} en retard sur « ${s.name} »`, explanation: `Attendue le ${dateFr(expected)}, pas encore reçue.${hit ? ` « ${hit.title} » est prévue le ${dateFr(start(hit))}.` : ""}`, data: [{ label: "Commande", value: `${o.number}, ${supplier}`, href: `/purchases/${o.id}` }, ...(hit ? [{ label: "Prochaine tâche", value: hit.title, href: `/planning/tasks/${hit.id}` }] : [])], proposal: "Appelez le fournisseur pour une date ferme, puis ajustez le planning.", expectedOn: expected });
    } else if (h && h.dated >= 3 && (h.onTimeRate ?? 1) < 0.7 && h.lateDays) {
      const likely = addDays(expected, Math.ceil(h.lateDays / Math.max(1 - (h.onTimeRate ?? 0), 0.2)));
      const hit = next.find((t) => start(t)! >= expected && start(t)! <= likely);
      if (hit) out.push({ key: `delivery:${o.id}`, rule: "delivery", siteId: s.id, certainty: "probable", level: 2, title: `La livraison ${o.number} pourrait gêner « ${s.name} »`, explanation: `${supplier} livre souvent en retard, et « ${hit.title} » commence le ${dateFr(start(hit))}.`, data: [{ label: "Commande", value: `${o.number}, attendue le ${dateFr(expected)}`, href: `/purchases/${o.id}` }, { label: "Livraisons à l'heure", value: `${pct(h.onTimeRate ?? 0)} sur ${h.dated}` }, { label: "Tâche exposée", value: hit.title, href: `/planning/tasks/${hit.id}` }], proposal: "Faites confirmer la date, ou décalez la tâche de quelques jours.", expectedOn: expected });
    }
  }

  // ----- Personnel -----
  const horizon = addDays(now, 21);
  const crews = await tx.select({ siteId: siteAssignments.siteId, workerId: siteAssignments.workerId, first: workers.firstName, last: workers.lastName, from: sql<string | null>`coalesce(${siteAssignments.startDate}, ${sites.startDate})::text`, to: sql<string | null>`coalesce(${siteAssignments.endDate}, ${sites.endDate})::text` }).from(siteAssignments).innerJoin(workers, eq(workers.id, siteAssignments.workerId)).innerJoin(sites, eq(sites.id, siteAssignments.siteId)).where(and(eq(sites.companyId, companyId), isNull(sites.deletedAt), isNull(workers.deletedAt), inArray(sites.status, ["planned", "in_progress", "delayed"])));
  for (const s of active) {
    if (s.startDate && s.startDate >= now && s.startDate <= horizon && !crews.some((c) => c.siteId === s.id)) out.push({ key: `staff:start:${s.id}`, rule: "staff", siteId: s.id, certainty: "probable", level: s.startDate <= addDays(now, 7) ? 1 : 2, title: `« ${s.name} » démarre sans équipe`, explanation: `Début le ${dateFr(s.startDate)}, et personne n'est affecté.`, data: [{ label: "Début", value: dateFr(s.startDate), href: link(s.id) }, { label: "Personnes affectées", value: "0" }], proposal: "Affectez une équipe, ou cherchez un sous-traitant.", expectedOn: s.startDate });
    const alone = open.filter((t) => t.siteId === s.id && t.status === "todo" && start(t) && start(t)! >= now && start(t)! <= addDays(now, 10) && !people.some((p) => p.taskId === t.id));
    if (alone.length && crews.some((c) => c.siteId === s.id)) out.push({ key: `staff:tasks:${s.id}`, rule: "staff", siteId: s.id, certainty: "probable", level: 3, title: `${plural(alone.length, "tâche")} sans personne sur « ${s.name} »`, explanation: "Elles commencent dans les 10 jours.", data: alone.slice(0, 5).map((t) => ({ label: dateFr(start(t)), value: t.title, href: `/planning/tasks/${t.id}` })), proposal: "Affectez quelqu'un à chaque tâche.", expectedOn: alone.map((t) => start(t)!).sort()[0] });
  }
  const away = await tx.select({ a: absences, first: workers.firstName, last: workers.lastName }).from(absences).innerJoin(workers, eq(workers.id, absences.workerId)).where(and(eq(absences.companyId, companyId), eq(absences.status, "approved"), sql`${absences.endDate} >= ${now} and ${absences.startDate} <= ${horizon}`));
  for (const { a, first, last } of away) {
    const mine = open.filter((t) => t.siteId && people.some((p) => p.taskId === t.id && p.workerId === a.workerId) && start(t) && start(t)! <= a.endDate && end(t)! >= a.startDate);
    for (const id of new Set(mine.map((t) => t.siteId!))) {
      const list = mine.filter((t) => t.siteId === id);
      // Ni le motif de l'absence, ni son type : seules les dates servent.
      out.push({ key: `staff:away:${a.id}:${id}`, rule: "staff", siteId: id, certainty: "confirmed", level: 2, title: `${nameOf({ first, last })} ne sera pas là pendant ${list.length > 1 ? "ses tâches" : "sa tâche"}`, explanation: `Absence ${periodFr(a.startDate, a.endDate)}. ${plural(list.length, "tâche")} aux mêmes dates sur « ${site.get(id)?.name ?? "un chantier"} ».`, data: list.slice(0, 5).map((t) => ({ label: periodFr(start(t), end(t)), value: t.title, href: `/planning/tasks/${t.id}` })), proposal: "Confiez ces tâches à quelqu'un du même métier, ou décalez-les.", expectedOn: a.startDate < now ? now : a.startDate });
    }
  }

  // ----- Matériel -----
  const tools = await tx.select().from(stockItems).where(and(eq(stockItems.companyId, companyId), eq(stockItems.kind, "equipment"), isNull(stockItems.deletedAt)));
  for (const t of tools) if (t.currentSiteId && site.has(t.currentSiteId) && /panne|cass|hors service|r[ée]par/i.test(t.condition ?? "")) out.push({ key: `equipment:broken:${t.id}`, rule: "equipment", siteId: t.currentSiteId, certainty: "confirmed", level: 2, title: `${t.name} est hors d'usage sur « ${site.get(t.currentSiteId)!.name} »`, explanation: `État noté : ${t.condition}.`, data: [{ label: "Matériel", value: t.name, href: `/stock/${t.id}` }], proposal: "Faites réparer, ou louez un équivalent." });
  const wanted = await tx.execute(sql`select l.label, q.site_id from quote_lines l join quotes q on q.id = l.quote_id join sites s on s.id = q.site_id where q.company_id = ${companyId} and q.status = 'accepted' and q.deleted_at is null and l.kind = 'equipment' and s.deleted_at is null and s.status = 'planned' and s.start_date between ${now}::date and ${horizon}::date`);
  for (const w of wanted.rows as { label: string; site_id: string }[]) {
    const s = site.get(w.site_id);
    const same = tools.filter((t) => alike(t.name, w.label) >= 0.6);
    if (!s || !same.length || same.some((t) => !t.currentSiteId || t.currentSiteId === s.id || !site.has(t.currentSiteId) || (site.get(t.currentSiteId)!.endDate ?? "9999") < s.startDate!)) continue;
    const t = same[0], other = site.get(t.currentSiteId!)!;
    out.push({ key: `equipment:busy:${s.id}:${t.id}`, rule: "equipment", siteId: s.id, certainty: "probable", level: 2, title: `${t.name} manquera au début de « ${s.name} »`, explanation: `Il est sur « ${other.name} », prévu jusqu'${other.endDate ? `au ${dateFr(other.endDate)}` : "à une date inconnue"}.`, data: [{ label: "Prévu au devis", value: w.label, href: link(s.id) }, { label: "Matériel", value: t.name, href: `/stock/${t.id}` }], proposal: "Prévoyez une location, ou libérez le matériel plus tôt.", expectedOn: s.startDate });
  }

  // ----- Devis probablement sans réponse : comparé au délai habituel des devis signés -----
  const answered = (await tx.select({ d: sql<number>`extract(epoch from (${quotes.acceptedAt} - ${quotes.sentAt})) / 86400` }).from(quotes).where(and(eq(quotes.companyId, companyId), eq(quotes.status, "accepted"), sql`${quotes.sentAt} is not null and ${quotes.acceptedAt} > ${quotes.sentAt}`))).map((r) => Number(r.d));
  const usual = answered.length >= 5 ? Math.max(median(answered)!, 1) : null;
  const waiting = await tx.select({ q: quotes, client: clients.name }).from(quotes).leftJoin(clients, eq(clients.id, quotes.clientId)).where(and(eq(quotes.companyId, companyId), eq(quotes.status, "sent"), isNull(quotes.deletedAt), sql`${quotes.sentAt} is not null`));
  for (const { q, client } of waiting) {
    const days = Math.floor((Date.now() - q.sentAt!.getTime()) / 86_400_000);
    const past = !!q.validUntil && q.validUntil < now;
    if (!past && days < Math.max((usual ?? 10) * 2, 10)) continue;
    out.push({ key: `quote:${q.id}`, rule: "quote", siteId: q.siteId, certainty: past ? "confirmed" : "probable", level: q.totalHtCents >= 1_000_000 ? 2 : 3, title: past ? `Le devis ${q.number} a expiré sans réponse` : `Le devis ${q.number} risque de rester sans réponse`, explanation: `Envoyé il y a ${plural(days, "jour")}.${usual ? ` Vos clients signent en ${plural(Math.round(usual), "jour")} d'habitude.` : ""}`, data: [{ label: "Devis", value: `${q.number}, ${client ?? "client"}`, href: `/quotes/${q.id}` }, { label: "Montant", value: `${euros(q.totalHtCents)} HT` }, ...(q.validUntil ? [{ label: "Valable jusqu'au", value: dateFr(q.validUntil) }] : [])], proposal: past ? "Appelez le client avant de le classer." : "Relancez par téléphone, puis proposez un rendez-vous.", expectedOn: q.validUntil });
  }

  // ----- Impayés -----
  const paid = await tx.execute(sql`select i.client_id, count(*)::int as n, percentile_cont(0.5) within group (order by d.late)::float as late from invoices i join lateral (select max(p.paid_on) - i.due_date as late from payments p where p.invoice_id = i.id) d on d.late is not null where i.company_id = ${companyId} and i.status = 'paid' and i.kind <> 'credit_note' and i.due_date is not null group by i.client_id`);
  const habit = new Map((paid.rows as { client_id: string; n: number; late: number }[]).map((r) => [r.client_id, r]));
  const owed = await tx.select({ id: invoices.id, number: invoices.number, siteId: invoices.siteId, clientId: invoices.clientId, client: clients.name, dueDate: invoices.dueDate, since: invoiceDueSince, remaining: invoiceDueNow, total: invoices.totalTtcCents }).from(invoices).innerJoin(clients, eq(clients.id, invoices.clientId)).where(and(eq(invoices.companyId, companyId), ne(invoices.kind, "credit_note"), inArray(invoices.status, ["issued", "partially_paid"]), sql`${invoices.dueDate} is not null`));
  const lateNow = (id: string) => owed.filter((x) => x.clientId === id && x.since && x.since < now && x.remaining > 0);
  for (const i of owed) {
    const h = habit.get(i.clientId);
    if (i.since && i.since < now && i.remaining > 0) {
      const days = Math.round((Date.parse(now) - Date.parse(i.since)) / 86_400_000);
      out.push({ key: `unpaid:${i.id}`, rule: "unpaid", siteId: i.siteId, certainty: "confirmed", level: days > 30 ? 1 : 2, title: `Facture ${i.number} impayée`, explanation: `${i.client} doit ${euros(i.remaining)} depuis ${plural(days, "jour")}.`, data: [{ label: "Facture", value: `${i.number}, échéance ${dateFr(i.since)}`, href: `/invoices/${i.id}` }, { label: "Reste dû", value: euros(i.remaining) }], proposal: days > 30 ? "Préparez une mise en demeure depuis la facture." : "Envoyez une relance.", expectedOn: i.since });
    } else if (i.dueDate && i.dueDate >= now && ((h && h.n >= 2 && h.late >= 10) || lateNow(i.clientId).length)) {
      const others = lateNow(i.clientId);
      out.push({ key: `unpaid:${i.id}`, rule: "unpaid", siteId: i.siteId, certainty: "probable", level: others.length ? 2 : 3, title: `Facture ${i.number} : risque de retard de paiement`, explanation: others.length ? `${i.client} a déjà ${plural(others.length, "facture")} en retard.` : `${i.client} paie d'habitude ${plural(Math.round(h!.late), "jour")} après l'échéance.`, data: [{ label: "Facture", value: `${i.number}, échéance ${dateFr(i.dueDate)}`, href: `/invoices/${i.id}` }, ...(h ? [{ label: "Factures déjà payées", value: `${h.n}, retard médian ${Math.round(h.late)} j` }] : []), ...others.slice(0, 2).map((x) => ({ label: "En retard", value: x.number ?? "", href: `/invoices/${x.id}` }))], proposal: "Appelez quelques jours avant l'échéance.", expectedOn: i.dueDate });
    }
  }

  // ----- Documents incohérents : repris du contrôle du chantier, sans refaire le calcul -----
  const found = await tx.select().from(siteFindings).where(and(eq(siteFindings.companyId, companyId), eq(siteFindings.kind, "incoherence"), inArray(siteFindings.status, ["open", "confirmed"]), sql`${siteFindings.severity} <= 2`));
  for (const f of found) if (site.has(f.siteId)) out.push({ key: `documents:${f.id}`, rule: "documents", siteId: f.siteId, certainty: f.certainty === "certain" ? "confirmed" : "probable", level: f.severity === 1 ? 1 : 2, title: f.title, explanation: f.explanation, data: [{ label: "Chantier", value: site.get(f.siteId)!.name, href: `/sites/${f.siteId}/controle` }], proposal: f.proposal ?? "Ouvrez le contrôle du chantier.", need: f.need });

  // ----- Conflits -----
  const byWorker = Map.groupBy(crews.filter((c) => c.from && c.to && c.to >= now && c.from <= horizon), (c) => c.workerId);
  for (const [id, list] of byWorker) for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
    const [x, y] = [list[a], list[b]].sort((m, n) => m.siteId.localeCompare(n.siteId));
    if (x.siteId === y.siteId || x.from! > y.to! || y.from! > x.to!) continue;
    const day = [x.from!, y.from!, now].sort().at(-1)!;
    out.push({ key: `conflict:${id}:${x.siteId}:${y.siteId}`, rule: "conflict", siteId: x.siteId, certainty: "confirmed", level: 2, need: "team.read", title: `${nameOf(x)} est sur deux chantiers aux mêmes dates`, explanation: `« ${site.get(x.siteId)?.name} » et « ${site.get(y.siteId)?.name} », à partir du ${dateFr(day)}.`, data: [x, y].map((c) => ({ label: site.get(c.siteId)?.name ?? "Chantier", value: periodFr(c.from, c.to), href: link(c.siteId) })), proposal: "Gardez cette personne sur un seul chantier, ou précisez ses jours.", expectedOn: day });
  }
  const deps = open.length ? await tx.select().from(taskDependencies).where(inArray(taskDependencies.taskId, open.map((t) => t.id))) : [];
  for (const d of deps) {
    const t = open.find((x) => x.id === d.taskId)!, before = open.find((x) => x.id === d.dependsOnId);
    if (!before || !t.siteId || !site.has(t.siteId) || !start(t) || !end(before) || start(t)! > end(before)! || end(t)! < now) continue;
    out.push({ key: `conflict:order:${t.id}:${before.id}`, rule: "conflict", siteId: t.siteId, certainty: "confirmed", level: 2, title: `« ${t.title} » commence trop tôt`, explanation: `Elle attend la fin de « ${before.title} », prévue le ${dateFr(end(before))}.`, data: [{ label: "Tâche", value: `${t.title}, début ${dateFr(start(t))}`, href: `/planning/tasks/${t.id}` }, { label: "À finir avant", value: `${before.title}, fin ${dateFr(end(before))}`, href: `/planning/tasks/${before.id}` }], proposal: "Recalculez le planning du chantier.", expectedOn: start(t) });
  }
  return out;
}

/** Met la liste à jour. Une décision humaine reste : un risque écarté ne revient que s'il s'aggrave ou se réalise. */
export async function refreshRisks(tx: Tx, companyId: string) {
  const drafts = [...new Map((await detect(tx, companyId)).map((d) => [d.key, d])).values()];
  const known = new Map((await tx.select().from(risks).where(eq(risks.companyId, companyId))).map((r) => [r.key, r]));
  const fresh: RiskDraft[] = [];
  for (const d of drafts) {
    const cur = known.get(d.key);
    const row = { siteId: d.siteId, rule: d.rule, certainty: d.certainty, level: d.level, title: d.title.slice(0, 300), explanation: d.explanation, data: d.data, proposal: d.proposal, expectedOn: d.expectedOn ?? null, need: d.need !== undefined ? d.need : RISK_RULES[d.rule].need };
    if (!cur) {
      const [ins] = await tx.insert(risks).values({ ...row, companyId, key: d.key }).onConflictDoNothing().returning({ id: risks.id });
      if (ins) fresh.push(d);
      continue;
    }
    const worse = d.level < cur.level || (d.certainty === "confirmed" && cur.certainty === "probable");
    const back = cur.status === "gone" || (cur.status === "dismissed" && worse);
    if (back) fresh.push(d);
    await tx.update(risks).set({ ...row, ...(back ? { status: "open" as const, decidedBy: null, decidedAt: null, decisionNote: null, taskId: null } : {}) }).where(eq(risks.id, cur.id));
  }
  const gone = [...known.values()].filter((k) => ["open", "accepted"].includes(k.status) && !drafts.some((d) => d.key === k.key));
  if (gone.length) await tx.update(risks).set({ status: "gone" }).where(inArray(risks.id, gone.map((g) => g.id)));
  // Une seule alerte par chantier, sans détail privé. Retard, budget et impayés ont déjà la leur.
  const live = await tx.select({ siteId: risks.siteId, rule: risks.rule, name: sites.name }).from(risks).innerJoin(sites, eq(sites.id, risks.siteId)).where(and(eq(risks.companyId, companyId), eq(risks.status, "open"), eq(risks.level, 1), inArray(risks.rule, ["margin", "delivery", "staff", "equipment", "conflict"])));
  const groups = Map.groupBy(live, (r) => r.siteId!);
  for (const [id, list] of groups) await upsertAlert(tx, companyId, { key: `risks:${id}`, type: "risks", severity: 2, title: `${plural(list.length, "risque élevé", "risques élevés")} sur « ${list[0].name} »`, body: "Les données utilisées sont dans Risques à venir.", siteId: id, entityType: "site", entityId: id, suggestion: { text: `Quels risques pèsent sur le chantier « ${list[0].name} », et que faire ?` } });
  await resolveAlerts(tx, companyId, [...new Set([...known.values()].map((k) => k.siteId))].filter((id): id is string => !!id && !groups.has(id)).map((id) => `risks:${id}`));
  for (const [siteId, list] of Map.groupBy(fresh.filter((d) => d.level === 1 && d.siteId), (d) => d.siteId!)) await tx.insert(domainEvents).values({ companyId, type: "risk.detected", entityType: "site", entityId: siteId, actorKind: "system", payload: { siteId, count: list.length, rules: [...new Set(list.map((d) => RISK_RULES[d.rule].label))].join(", ") } });
  return { found: drafts.length, fresh: fresh.length };
}

export async function refreshAllRisks() {
  const list = await withSystem((tx) => tx.select({ id: companies.id }).from(companies).where(and(companyOpen(), sql`not exists (select 1 from ${scheduledJobs} j where j.company_id = ${companies.id} and j.kind = 'monitor' and not j.enabled)`)));
  await eachCompany("risks", list, (c) => withTenant(c.id, (tx) => refreshRisks(tx, c.id)));
}

// ---------- Lecture et décisions ----------

export const canRisks = (ctx: Ctx) => !["client", "subcontractor", "worker"].includes(ctx.role) && can(ctx, "sites.write");
function guard(ctx: Ctx) {
  if (["client", "subcontractor", "worker"].includes(ctx.role)) throw notFound("Risques");
  requirePerm(ctx, "sites.write");
}
const NEEDS = ["finance.read", "stock.read", "team.read", "quotes.read", "invoices.read", "expenses.read", "field.site.budget", "inbox.read"] as const;
/** Sans chantier (devis, facture), il faut voir toute l'entreprise. Un montant demande son propre droit. */
const visible = (ctx: Ctx) => {
  const hidden = NEEDS.filter((p) => !can(ctx, p));
  return and(hidden.length ? or(isNull(risks.need), notInArray(risks.need, hidden)) : undefined, can(ctx, "field.site.budget") ? undefined : notInArray(risks.rule, ["budget", "margin"]));
};
const scope = async (tx: Tx, ctx: Ctx) => {
  const ids = await accessibleSiteIds(tx, ctx, "sites.write");
  return ids === null ? undefined : siteFilter(risks.siteId, ids);
};

export async function listRisks(ctx: Ctx, f: { siteId?: string; rule?: string; done?: boolean } = {}) {
  guard(ctx);
  return read(ctx, async (tx) => {
    if (f.siteId) await assertSiteAccess(tx, ctx, "sites.write", f.siteId);
    const rows = await tx.select({ r: risks, siteName: sites.name, decidedByName: users.name }).from(risks).leftJoin(sites, eq(sites.id, risks.siteId)).leftJoin(users, eq(users.id, risks.decidedBy))
      .where(and(await scope(tx, ctx), visible(ctx), f.siteId ? eq(risks.siteId, f.siteId) : undefined, f.rule ? eq(risks.rule, f.rule) : undefined, inArray(risks.status, f.done ? ["dismissed", "gone"] : ["open", "accepted"])))
      .orderBy(...(f.done ? [desc(risks.updatedAt)] : [asc(risks.level), asc(risks.certainty), asc(risks.expectedOn)])).limit(f.done ? 50 : 300);
    return rows.map(({ r, ...x }) => ({ ...r, ...x, rule: r.rule as RiskRule }));
  });
}
/** Risques élevés encore ouverts, pour la pastille du menu. */
export async function highRiskCount(ctx: Ctx) {
  if (!canRisks(ctx)) return 0;
  return read(ctx, async (tx) => (await tx.select({ n: sql<number>`count(*)::int` }).from(risks).where(and(await scope(tx, ctx), visible(ctx), eq(risks.status, "open"), eq(risks.level, 1))))[0].n);
}
export type RiskRow = Awaited<ReturnType<typeof listRisks>>[number];

const load = async (tx: Tx, ctx: Ctx, id: string) => {
  const [r] = await tx.select().from(risks).where(and(eq(risks.id, parse(zId, id)), await scope(tx, ctx), visible(ctx))).for("update");
  if (!r) throw notFound("Risque");
  return r;
};

export async function checkRisksNow(ctx: Ctx) {
  guard(ctx);
  if (grantOf(ctx, "sites.write")?.scope !== "all") throw new AppError("Le calcul complet est réservé à la direction. Il se refait seul toutes les heures.", "forbidden");
  return mutate(ctx, (tx) => refreshRisks(tx, ctx.companyId));
}

export async function decideRisk(ctx: Ctx, input: { id: string; action: "accept" | "dismiss" | "reopen"; note?: string | null; seen?: string | null }) {
  guard(ctx);
  const d = parse(z.object({ id: zId, action: z.enum(["accept", "dismiss", "reopen"]), note: zOptText(1000), seen: z.string().max(20).nullish() }), input);
  if (d.action === "dismiss" && !d.note) throw new AppError("Dites en quelques mots pourquoi ce risque est écarté", "invalid");
  return mutate(ctx, async (tx) => {
    const r = await load(tx, ctx, d.id);
    // Un collègue a décidé entre-temps (saisie faite sans réseau) : sa décision n'est pas écrasée.
    if (d.seen && d.seen !== r.status) throw new AppError(r.status === "gone" ? "Ce risque a disparu" : "Un collègue a déjà décidé pour ce risque. Actualisez la page.", "conflict");
    if (r.status === "gone") throw new AppError("Ce risque a disparu", "conflict");
    await tx.update(risks).set({ status: d.action === "accept" ? "accepted" : d.action === "dismiss" ? "dismissed" : "open", decidedBy: d.action === "reopen" ? null : ctx.userId, decidedAt: d.action === "reopen" ? null : new Date(), decisionNote: d.note ?? null }).where(eq(risks.id, r.id));
    await record(tx, ctx, { type: `risk.${d.action === "accept" ? "accepted" : d.action === "dismiss" ? "dismissed" : "reopened"}`, entityType: r.siteId ? "site" : "risk", entityId: r.siteId ?? r.id, payload: { riskId: r.id, rule: r.rule, note: d.note } });
    return r;
  });
}

/** Crée la tâche qui répond au risque. Un titre qui cite de l'argent ou une absence n'est pas recopié : la tâche est lue par l'équipe. */
export async function planRisk(ctx: Ctx, input: { id: string; workerId?: string | null; dueDate?: string | null }) {
  guard(ctx);
  requirePerm(ctx, "tasks.write");
  const d = parse(z.object({ id: zId, workerId: zId.nullish(), dueDate: zDate.nullish() }), input);
  const r = await read(ctx, async (tx) => (await tx.select().from(risks).where(and(eq(risks.id, d.id), await scope(tx, ctx), visible(ctx))))[0]);
  if (!r) throw notFound("Risque");
  if (r.taskId) throw new AppError("Une tâche existe déjà pour ce risque", "conflict");
  if (!["open", "accepted"].includes(r.status)) throw new AppError("Ce risque est déjà réglé", "conflict");
  const hide = !!r.need;
  const task = await createTask(ctx, { siteId: r.siteId, title: hide ? `${RISK_RULES[r.rule as RiskRule].label} : point à traiter` : r.title, description: hide ? "Le détail est dans Risques à venir." : [r.explanation, r.proposal].filter(Boolean).join("\n"), priority: r.level, dueDate: d.dueDate ?? null, assigneeIds: d.workerId ? [d.workerId] : [] });
  return mutate(ctx, async (tx) => {
    await tx.update(risks).set({ taskId: task.id, status: "accepted", decidedBy: ctx.userId, decidedAt: new Date() }).where(eq(risks.id, r.id));
    await record(tx, ctx, { type: "risk.planned", entityType: r.siteId ? "site" : "risk", entityId: r.siteId ?? r.id, payload: { riskId: r.id, taskId: task.id } });
    return task;
  });
}
