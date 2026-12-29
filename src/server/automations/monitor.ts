import "server-only";
import { companyOpen } from "../lib/trial";
import { eachCompany } from "../jobs/each-company";
import { dateFr, euros, periodFr } from "@/lib/format";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { withSystem, type Tx } from "../db";
import { absences, alerts, companies, connectDevices, domainEvents, expenses, scheduledJobs, invoiceDueNow, invoiceDueSince, invoiceOverdue, invoices, purchaseOrders, quotes, siteAssignments, siteDefects, sites, stockItems, tasks, timeEntries, workerCertifications, workers, clients, opportunities, buildings, buildingEvents, installedEquipment } from "../db/schema";
import { cashPlanTx } from "../services/cash";
import { REMINDER_DEFAULTS, timeLimit } from "@/lib/recovery";
import { addDays } from "@/lib/workdays";
import { today } from "../services/_base";
import { planTasks } from "../services/tasks";
import { weatherRisks } from "../services/planning";
import { forecastSites } from "../services/forecast";
import { resolveAlerts, upsertAlert } from "../events/processor";
import { DEFAULT_SILENT_H } from "@/lib/connect";
import { SOON_DAYS } from "@/lib/passport";
import { MAX_SHIFT_HOURS, closeForgotten } from "../services/time";

const eur = (cents: number) => `${Math.round(cents / 100).toLocaleString("fr-FR")} €`;

/**
 * Agent de surveillance et d'anticipation : parcourt les données de chaque entreprise,
 * ouvre/actualise des alertes dédupliquées et ferme celles dont la cause a disparu.
 * Émet aussi les événements temporels (invoice.overdue, stock.low, delivery.delayed) pour les automatisations.
 */
export async function runMonitor() {
  const list = await withSystem((tx) => tx.select({ id: companies.id }).from(companies).where(companyOpen()));
  // Surveillance suspendue par l'entreprise (Agents → Tâches programmées).
  const off = new Set((await withSystem((tx) => tx.select({ c: scheduledJobs.companyId }).from(scheduledJobs).where(and(eq(scheduledJobs.kind, "monitor"), eq(scheduledJobs.enabled, false))))).map((r) => r.c));
  await eachCompany("monitor", list.filter((c) => !off.has(c.id)), async (c) => {
    await monitorCompany(c.id);
    await withSystem((tx) => tx.insert(scheduledJobs).values({ companyId: c.id, kind: "monitor", lastRunAt: new Date() }).onConflictDoUpdate({ target: [scheduledJobs.companyId, scheduledJobs.kind], set: { lastRunAt: new Date() } }));
  });
}

async function emitOnce(tx: Tx, companyId: string, type: string, entityType: string, entityId: string, payload: Record<string, unknown>, dedupeKey: string) {
  const exists = await tx
    .select({ id: domainEvents.id })
    .from(domainEvents)
    .where(and(eq(domainEvents.companyId, companyId), eq(domainEvents.type, type), eq(domainEvents.entityId, entityId), sql`${domainEvents.payload}->>'dedupeKey' = ${dedupeKey}`))
    .limit(1);
  if (!exists.length) await tx.insert(domainEvents).values({ companyId, type, entityType, entityId, payload: { ...payload, dedupeKey }, actorKind: "system" });
}

async function monitorCompany(companyId: string) {
  const seen = new Set<string>();
  const day0 = today();
  const track = (key: string, _type: string) => seen.add(key);

  // Météo d'abord, hors transaction. Service en panne : les alertes déjà ouvertes restent en l'état.
  const outside = await withSystem(async (tx) => {
    const list = await tx.select({ id: sites.id, name: sites.name, latitude: sites.latitude, longitude: sites.longitude }).from(sites).where(and(eq(sites.companyId, companyId), isNull(sites.deletedAt), sql`${sites.status} in ('planned','in_progress','delayed')`, sql`${sites.latitude} is not null`)).limit(40);
    return { list, all: list.length ? await planTasks(tx, and(eq(tasks.companyId, companyId), inArray(tasks.siteId, list.map((s) => s.id)))) : [] };
  });
  const storms = await weatherRisks(outside.list, outside.all).catch((e) => (console.error("[monitor:weather]", e), null));

  await withSystem(async (tx) => {
    const c = (col: { companyId: unknown }) => eq(col.companyId as never, companyId);

    // Factures en retard : alerte + événements J+7 / J+14 pour les relances.
    const overdue = await tx
      .select({ id: invoices.id, number: invoices.number, dueDate: invoiceDueSince, remaining: invoiceDueNow, days: sql<number>`(current_date - ${invoiceDueSince})::int`, siteId: invoices.siteId })
      .from(invoices)
      .where(and(c(invoices), invoiceOverdue));
    for (const i of overdue) {
      const key = `invoice_overdue:${i.id}`;
      track(key, "invoice_overdue");
      await upsertAlert(tx, companyId, {
        key,
        type: "invoice_overdue",
        severity: i.days > 30 ? 1 : 2,
        title: `Facture ${i.number} impayée depuis ${i.days} jour(s)`,
        body: `Reste dû : ${euros(i.remaining)}`,
        siteId: i.siteId,
        entityType: "invoice",
        entityId: i.id,
        suggestion: { text: "Préparer une relance", tool: "send_invoice_reminder", input: { invoiceId: i.id } },
      });
    }
    const [co] = await tx.select({ settings: companies.settings }).from(companies).where(eq(companies.id, companyId));
    const delay = { ...REMINDER_DEFAULTS, ...co?.settings.reminders };
    for (const i of overdue.filter((x) => x.days >= delay.first)) {
      const stage = i.days >= delay.notice ? 3 : i.days >= delay.second ? 2 : 1;
      await emitOnce(tx, companyId, "invoice.overdue", "invoice", i.id, { number: i.number, days: i.days, stage }, `stage${stage}`);
    }

    // Devis envoyés sans réponse depuis 7 jours.
    const stale = await tx
      .select({ id: quotes.id, number: quotes.number, title: quotes.title, days: sql<number>`extract(day from now() - ${quotes.sentAt})::int`, siteId: quotes.siteId })
      .from(quotes)
      .where(and(c(quotes), eq(quotes.status, "sent"), isNull(quotes.deletedAt), sql`${quotes.sentAt} < now() - interval '7 days'`));
    for (const q of stale) {
      const key = `quote_followup:${q.id}`;
      track(key, "quote_followup");
      await upsertAlert(tx, companyId, { key, type: "quote_followup", severity: 3, title: `Devis ${q.number} sans réponse depuis ${q.days} jours`, body: q.title, siteId: q.siteId, entityType: "quote", entityId: q.id, suggestion: { text: "Relancer le client" } });
    }

    // Chantiers en retard (date de fin dépassée) ou qui démarrent sans équipe.
    const late = await tx
      .select({ id: sites.id, name: sites.name, endDate: sites.endDate, progress: sites.progress })
      .from(sites)
      .where(and(c(sites), isNull(sites.deletedAt), sql`${sites.status} in ('planned','in_progress','delayed') and ${sites.endDate} < current_date`));
    for (const s of late) {
      const key = `site_late:${s.id}`;
      track(key, "site_late");
      await upsertAlert(tx, companyId, { key, type: "site_late", severity: 1, title: `Chantier « ${s.name} » en retard`, body: `Fin prévue le ${dateFr(s.endDate)}, avancement ${s.progress} %`, siteId: s.id, entityType: "site", entityId: s.id, suggestion: { text: `Analyse le retard du chantier « ${s.name} » et propose un nouveau planning.` } });
      await emitOnce(tx, companyId, "site.late", "site", s.id, { name: s.name, endDate: s.endDate, progress: s.progress }, String(s.endDate));
    }
    const noTeam = await tx
      .select({ id: sites.id, name: sites.name, startDate: sites.startDate })
      .from(sites)
      .where(and(c(sites), isNull(sites.deletedAt), eq(sites.status, "planned"), sql`${sites.startDate} between current_date and current_date + 7`, sql`not exists (select 1 from site_assignments sa where sa.site_id = ${sites.id})`));
    for (const s of noTeam) {
      const key = `site_no_team:${s.id}`;
      track(key, "site_no_team");
      await upsertAlert(tx, companyId, { key, type: "site_no_team", severity: 2, title: `« ${s.name} » démarre le ${dateFr(s.startDate)} sans équipe affectée`, siteId: s.id, entityType: "site", entityId: s.id, suggestion: { text: `Propose une équipe disponible pour le chantier « ${s.name} ».` } });
    }

    // Double affectation d'un salarié sur des chantiers qui se chevauchent aujourd'hui ou dans les 14 jours.
    const doubles = await tx.execute(sql`
      select a.worker_id, w.first_name, w.last_name, s1.id as site1, s1.name as name1, s2.id as site2, s2.name as name2
      from ${siteAssignments} a join ${siteAssignments} b on a.worker_id = b.worker_id and a.site_id < b.site_id
      join ${sites} s1 on s1.id = a.site_id join ${sites} s2 on s2.id = b.site_id join ${workers} w on w.id = a.worker_id
      where a.company_id = ${companyId} and s1.deleted_at is null and s2.deleted_at is null
        and s1.status in ('planned','in_progress','delayed') and s2.status in ('planned','in_progress','delayed')
        and coalesce(a.start_date, s1.start_date) <= coalesce(b.end_date, s2.end_date, b.start_date, s2.start_date)
        and coalesce(b.start_date, s2.start_date) <= coalesce(a.end_date, s1.end_date, a.start_date, s1.start_date)
        and coalesce(a.end_date, s1.end_date, a.start_date, s1.start_date) >= current_date
        and greatest(coalesce(a.start_date, s1.start_date), coalesce(b.start_date, s2.start_date)) <= current_date + 14`);
    for (const r of doubles.rows as { worker_id: string; first_name: string; last_name: string; site1: string; name1: string; site2: string; name2: string }[]) {
      const key = `double_booking:${r.worker_id}:${r.site1}:${r.site2}`;
      track(key, "double_booking");
      await upsertAlert(tx, companyId, { key, type: "double_booking", severity: 1, title: `${r.first_name} ${r.last_name} est prévu sur deux chantiers en même temps`, body: `« ${r.name1} » et « ${r.name2} »`, siteId: r.site1, entityType: "worker", entityId: r.worker_id, suggestion: { text: `Résous le conflit d'affectation de ${r.first_name} entre « ${r.name1} » et « ${r.name2} ».` } });
    }

    // Stock sous le seuil.
    const low = await tx
      .select({ id: stockItems.id, name: stockItems.name, quantity: stockItems.quantity, min: stockItems.minQuantity, unit: stockItems.unit })
      .from(stockItems)
      .where(and(c(stockItems), isNull(stockItems.deletedAt), sql`${stockItems.minQuantity} is not null and ${stockItems.quantity} < ${stockItems.minQuantity}`));
    for (const s of low) {
      const key = `stock_low:${s.id}`;
      track(key, "stock_low");
      await upsertAlert(tx, companyId, { key, type: "stock_low", severity: 2, title: `Stock bas : ${s.name}`, body: `${s.quantity} ${s.unit} (seuil ${s.min})`, entityType: "stock_item", entityId: s.id, suggestion: { text: `Prépare une commande de réapprovisionnement pour ${s.name}.` } });
      await emitOnce(tx, companyId, "stock.low", "stock_item", s.id, { name: s.name, quantity: s.quantity }, new Date().toISOString().slice(0, 10));
    }

    // Livraisons en retard.
    const lateOrders = await tx
      .select({ id: purchaseOrders.id, number: purchaseOrders.number, expected: purchaseOrders.expectedDate, siteId: purchaseOrders.siteId, asked: sql<string | null>`(select max(m.created_at) from auto_messages m where m.entity_id = ${purchaseOrders.id} and m.kind = 'supplier' and m.status = 'sent')::text` })
      .from(purchaseOrders)
      .where(and(c(purchaseOrders), sql`${purchaseOrders.status} in ('ordered','partially_delivered') and ${purchaseOrders.expectedDate} < current_date`));
    for (const o of lateOrders) {
      const key = `delivery_late:${o.id}`;
      track(key, "delivery_late");
      await upsertAlert(tx, companyId, { key, type: "delivery_late", severity: 1, title: `Livraison ${o.number} en retard`, body: `Attendue le ${dateFr(o.expected)}${o.asked ? `. Fournisseur relancé le ${dateFr(new Date(o.asked))}` : ""}`, siteId: o.siteId, entityType: "purchase_order", entityId: o.id, suggestion: { text: "Évaluer l'impact sur le planning du chantier et relancer le fournisseur." } });
      await emitOnce(tx, companyId, "delivery.delayed", "purchase_order", o.id, { number: o.number, siteId: o.siteId }, String(o.expected));
    }

    // Chantiers qui dépassent leur budget (dépenses + main-d'œuvre).
    const budget = await tx.execute(sql`
      select s.id, s.name, s.budget_cents,
        coalesce((select sum(amount_ht_cents) from ${expenses} e where e.site_id = s.id), 0)
        + coalesce((select sum(greatest(extract(epoch from (t.ended_at - t.started_at))/3600 - t.break_minutes/60.0, 0) * coalesce(t.hourly_cost_cents,0)) from ${timeEntries} t where t.site_id = s.id and t.status <> 'rejected'), 0) as spent
      from ${sites} s where s.company_id = ${companyId} and s.deleted_at is null and s.budget_cents > 0 and s.status in ('in_progress','delayed','planned')`);
    for (const r of budget.rows as { id: string; name: string; budget_cents: number; spent: string }[]) {
      const spent = Number(r.spent);
      if (spent < r.budget_cents * 0.9) continue;
      const key = `budget:${r.id}`;
      track(key, "budget");
      await upsertAlert(tx, companyId, { key, type: "budget", severity: spent > r.budget_cents ? 1 : 2, title: `« ${r.name} » a consommé ${Math.round((spent / r.budget_cents) * 100)} % de son budget`, siteId: r.id, entityType: "site", entityId: r.id, suggestion: { text: `Analyse la rentabilité du chantier « ${r.name} ».` } });
    }

    // Retards et dépassements prévisibles, avant qu'ils soient là (chantiers dans les temps et dans le budget aujourd'hui).
    for (const f of await forecastSites(tx, companyId)) {
      const day = (d: string) => d.split("-").reverse().join("/");
      if (f.risk === "late" || f.risk === "both") {
        const key = `late_risk:${f.siteId}`;
        track(key, "late_risk");
        await upsertAlert(tx, companyId, { key, type: "late_risk", severity: 2, title: `« ${f.name} » risque de finir en retard`, body: `Avancement ${f.progress} % pour ${f.expectedProgress} % attendus. Au rythme actuel : fin vers le ${day(f.projectedEnd!)} au lieu du ${day(f.endDate)}.`, siteId: f.siteId, entityType: "site", entityId: f.siteId, suggestion: { text: `Le chantier « ${f.name} » prend du retard : propose une réorganisation pour tenir la date.` } });
        await emitOnce(tx, companyId, "site.late_risk", "site", f.siteId, { name: f.name, progress: f.progress, endDate: f.endDate, projectedEnd: f.projectedEnd, lateDays: f.lateDays }, f.endDate);
      }
      // Budget déjà presque consommé : l'alerte « budget » ci-dessus suffit.
      if ((f.risk === "cost" || f.risk === "both") && !seen.has(`budget:${f.siteId}`)) {
        const key = `cost_risk:${f.siteId}`;
        track(key, "cost_risk");
        await upsertAlert(tx, companyId, { key, type: "cost_risk", severity: 2, title: `« ${f.name} » risque de dépasser son budget`, body: `${eur(f.spentCents)} dépensés à ${f.progress} % d'avancement : environ ${eur(f.projectedCostCents!)} à la fin pour ${eur(f.budgetCents!)} prévus.`, siteId: f.siteId, entityType: "site", entityId: f.siteId, suggestion: { text: `Analyse les coûts du chantier « ${f.name} » et propose des économies.` } });
      }
    }

    // Mise en demeure restée sans effet, et délai pour agir en justice qui se termine.
    const claims = await tx
      .select({ id: invoices.id, number: invoices.number, siteId: invoices.siteId, client: clients.name, kind: clients.kind, since: invoiceDueSince, remaining: invoiceDueNow, deadline: sql<string | null>`(select max(r.deadline_on) from invoice_reminders r where r.invoice_id = invoices.id and r.level = 3)::text` })
      .from(invoices)
      .innerJoin(clients, eq(clients.id, invoices.clientId))
      .where(and(c(invoices), invoiceOverdue));
    for (const i of claims) {
      const link = { siteId: i.siteId, entityType: "invoice", entityId: i.id };
      if (i.deadline && i.deadline < day0) {
        const key = `notice_expired:${i.id}`;
        track(key, "notice_expired");
        await upsertAlert(tx, companyId, { key, type: "notice_expired", severity: 1, title: `Mise en demeure sans effet : ${i.client}`, body: `Facture ${i.number}, ${euros(i.remaining)}. Délai dépassé depuis le ${dateFr(i.deadline)} : le dossier est prêt sur la page de la facture.`, ...link });
      }
      const limit = timeLimit(i.since, i.kind === "company");
      if (addDays(day0, 90) >= limit && limit >= day0) {
        const key = `claim_limit:${i.id}`;
        track(key, "claim_limit");
        await upsertAlert(tx, companyId, { key, type: "claim_limit", severity: 1, title: `Facture ${i.number} : agir avant le ${dateFr(limit)}`, body: `Après cette date, ${i.client} pourra refuser de payer ${euros(i.remaining)}. Une relance ou une mise en demeure n'arrête pas ce délai.`, ...link });
      }
    }

    for (const r of storms?.risks ?? []) {
      const key = `weather:${r.site.id}`;
      track(key, "weather");
      await upsertAlert(tx, companyId, { key, type: "weather", severity: 2, title: `Météo : ${r.tasks.length > 1 ? `${r.tasks.length} tâches à revoir` : "une tâche à revoir"} sur « ${r.site.name} »`, body: `${r.days.map((d) => `${dateFr(d.day, { weekday: "long", day: "numeric", month: "long" })} : ${d.why}`).join(" ; ")}. Concerné : ${r.tasks.slice(0, 5).join(", ")}.`, siteId: r.site.id, entityType: "site", entityId: r.site.id, suggestion: { text: `La météo gêne le chantier « ${r.site.name} » : propose un planning recalculé.` } });
    }

    // Compte bientôt à découvert : prévenu tant qu'il reste du temps pour relancer ou décaler.
    const [company] = await tx.select({ settings: companies.settings }).from(companies).where(eq(companies.id, companyId));
    if (company?.settings.cash) {
      const p = await cashPlanTx(tx, company.settings, companyId);
      if (p.likely.firstNegative) {
        const key = "cash_low";
        track(key, "cash_low");
        const get = [...p.chase, ...p.toBill].reduce((s, x) => s + x.cents, 0);
        await upsertAlert(tx, companyId, { key, type: "cash_low", severity: 1, title: `Trésorerie sous zéro prévue le ${dateFr(p.likely.firstNegative)}`, body: `Au plus bas : ${eur(p.likely.low.balance)} le ${dateFr(p.likely.low.date)}.${get ? ` ${eur(get)} à relancer ou à facturer dès maintenant.` : ""}`, entityType: "company", entityId: companyId, suggestion: { text: "Ma trésorerie va passer sous zéro : que puis-je faire dès maintenant ?" } });
      }
    }

    // Défauts graves ou dont la reprise a dépassé sa date.
    const defects = await tx
      .select({ id: siteDefects.id, title: siteDefects.title, severity: siteDefects.severity, dueDate: siteDefects.dueDate, siteId: siteDefects.siteId, siteName: sites.name })
      .from(siteDefects)
      .innerJoin(sites, eq(sites.id, siteDefects.siteId))
      .where(and(eq(siteDefects.companyId, companyId), isNull(sites.deletedAt), eq(siteDefects.status, "open"), sql`(${siteDefects.dueDate} < current_date or ${siteDefects.severity} = 1)`));
    for (const d of defects) {
      const key = `defect:${d.id}`;
      track(key, "defect");
      await upsertAlert(tx, companyId, { key, type: "defect", severity: d.severity === 1 ? 1 : 2, title: `Défaut ${d.severity === 1 ? "grave" : "non repris à temps"} : ${d.title}`, body: `Chantier « ${d.siteName} »`, siteId: d.siteId, entityType: "site", entityId: d.siteId, suggestion: { text: `Organise la reprise du défaut « ${d.title} » sur le chantier « ${d.siteName} ».` } });
    }

    // Pointages oubliés : arrêtés à l'heure habituelle de la personne, puis signalés tant que l'heure réelle manque.
    const forgotten = await tx
      .select()
      .from(timeEntries)
      .where(and(eq(timeEntries.companyId, companyId), isNull(timeEntries.endedAt), sql`${timeEntries.startedAt} < now() - make_interval(hours => ${MAX_SHIFT_HOURS})`))
      .for("update", { skipLocked: true });
    for (const t of forgotten) {
      const e = await closeForgotten(tx, t);
      if (e) await tx.insert(domainEvents).values({ companyId, type: "time.auto_closed", entityType: "time_entry", entityId: e.id, payload: { workerId: e.workerId, siteId: e.siteId, startedAt: e.startedAt.toISOString() }, actorKind: "system" });
    }
    const unconfirmed = await tx
      .select({ id: timeEntries.id, siteId: timeEntries.siteId, startedAt: timeEntries.startedAt, first: workers.firstName, last: workers.lastName })
      .from(timeEntries)
      .innerJoin(workers, eq(workers.id, timeEntries.workerId))
      .where(and(eq(timeEntries.companyId, companyId), eq(timeEntries.status, "to_confirm")));
    for (const t of unconfirmed) {
      const key = `time_open:${t.id}`;
      track(key, "time_open");
      await upsertAlert(tx, companyId, { key, type: "time_open", severity: 3, title: `Heure de fin à confirmer : ${t.first} ${t.last}, le ${dateFr(t.startedAt)}`, body: "Pointage oublié, arrêté automatiquement à une heure estimée. Confirmez l'heure réelle dans Pointage.", siteId: t.siteId, entityType: "time_entry", entityId: t.id });
    }

    // Arrêt maladie : justificatif attendu sous 48 h.
    const noProof = await tx
      .select({ id: absences.id, startDate: absences.startDate, endDate: absences.endDate, first: workers.firstName, last: workers.lastName })
      .from(absences)
      .innerJoin(workers, eq(workers.id, absences.workerId))
      .where(and(eq(absences.companyId, companyId), eq(absences.type, "sick"), isNull(absences.proofAt), sql`greatest(${absences.createdAt}, ${absences.startDate}::timestamptz) < now() - interval '48 hours'`, sql`${absences.endDate} >= current_date - 30`));
    for (const a of noProof) {
      const key = `absence_proof:${a.id}`;
      track(key, "absence_proof");
      await upsertAlert(tx, companyId, { key, type: "absence_proof", severity: 2, title: `Justificatif manquant : ${a.first} ${a.last}`, body: `Absence ${periodFr(a.startDate, a.endDate)}, déclarée il y a plus de 48 h.`, entityType: "absence", entityId: a.id });
    }

    // Dépenses inhabituelles (7 derniers jours) : plus de 3 fois la médiane de leur catégorie sur 6 mois (au moins 5 dépenses comparables).
    const unusual = await tx.execute(sql`
      with ref as (
        select category, percentile_cont(0.5) within group (order by amount_ht_cents) as median, count(*) as n
        from expenses where company_id = ${companyId} and spent_on >= current_date - 180 and spent_on < current_date - 7
        group by category
      )
      select e.id, e.label, e.amount_ht_cents, e.site_id, e.category, ref.median
      from expenses e join ref on ref.category = e.category
      where e.company_id = ${companyId} and e.spent_on >= current_date - 7 and ref.n >= 5 and e.amount_ht_cents > 3 * ref.median and e.amount_ht_cents >= 20000`);
    for (const e of unusual.rows as { id: string; label: string; amount_ht_cents: number; site_id: string | null; category: string; median: number }[]) {
      // Alerte ponctuelle : créée une fois, jamais rouverte après traitement.
      const [fresh] = await tx
        .insert(alerts)
        .values({ companyId, key: `expense_unusual:${e.id}`, type: "expense_unusual", severity: 2, title: `Dépense inhabituelle : ${e.label}`, body: `${(e.amount_ht_cents / 100).toFixed(2)} € HT, soit plus de 3 fois la dépense habituelle de cette catégorie (${(Number(e.median) / 100).toFixed(2)} €). Vérifiez le montant et le chantier.`, siteId: e.site_id, entityType: "expense", entityId: e.id })
        .onConflictDoNothing()
        .returning({ id: alerts.id });
      if (fresh) await emitOnce(tx, companyId, "expense.unusual", "expense", e.id, { label: e.label, siteId: e.site_id, amountEuros: `${Math.round(e.amount_ht_cents / 100).toLocaleString("fr-FR")} €`, usualEuros: `${Math.round(Number(e.median) / 100).toLocaleString("fr-FR")} €` }, "once");
    }

    // Habilitations expirées ou qui expirent dans les 30 jours (personnes actives).
    const certs = await tx
      .select({ id: workerCertifications.id, name: workerCertifications.name, expiresOn: workerCertifications.expiresOn, workerId: workers.id, firstName: workers.firstName, lastName: workers.lastName, kind: workers.kind, company: workers.companyName, busy: sql<string | null>`(select string_agg(s.name, ', ' order by s.name) from site_assignments sa join sites s on s.id = sa.site_id where sa.worker_id = ${workers.id} and s.deleted_at is null and s.status in ('planned','in_progress','delayed'))`, expired: sql<boolean>`${workerCertifications.expiresOn} < current_date` })
      .from(workerCertifications)
      .innerJoin(workers, eq(workers.id, workerCertifications.workerId))
      .where(and(c(workerCertifications), isNull(workers.deletedAt), eq(workers.active, true), sql`${workerCertifications.expiresOn} <= current_date + 30`,
        // Renouvelée : une habilitation du même nom, plus récente, remplace l'ancienne.
        sql`not exists (select 1 from worker_certifications n where n.worker_id = ${workerCertifications.workerId} and lower(n.name) = lower(${workerCertifications.name}) and (n.expires_on is null or n.expires_on > ${workerCertifications.expiresOn}))`));
    for (const x of certs) {
      const key = `certification:${x.id}`;
      const sub = x.kind === "subcontractor";
      const who = (sub && x.company) || `${x.firstName} ${x.lastName}`.trim();
      track(key, "certification");
      if (sub) {
        const when = `${x.expired ? "expiré depuis" : "fin"} le ${dateFr(x.expiresOn)}`;
        const advice = `${x.expired ? "Demandez le document à jour avant de le laisser travailler sur vos chantiers." : "Demandez dès maintenant le document à jour."}${x.busy ? ` Chantiers concernés : ${x.busy}.` : ""}`;
        await upsertAlert(tx, companyId, { key, type: "certification", severity: x.expired ? 1 : 2, title: `${x.name} de ${who} : ${when}`, body: advice, entityType: "worker", entityId: x.workerId });
        await emitOnce(tx, companyId, "subcontractor.document_expiring", "worker", x.workerId, { name: x.name, who, when, advice, expiresOn: x.expiresOn }, `${x.id}:${x.expiresOn}:${x.expired ? "expired" : "soon"}`);
        continue;
      }
      await upsertAlert(tx, companyId, { key, type: "certification", severity: x.expired ? 1 : 2, title: `${x.name} de ${who} : ${x.expired ? "expirée" : "expire"} le ${dateFr(x.expiresOn)}`, body: x.expired ? "Ne l'affectez pas à un travail qui l'exige tant qu'elle n'est pas renouvelée." : "Réservez la session de recyclage.", entityType: "worker", entityId: x.workerId });
    }

    // Passeports de bâtiments : entretien d'un équipement ou échéance notée, dans les 30 jours ou dépassé.
    const due = sql<string>`(coalesce(${installedEquipment.lastCareOn}, ${installedEquipment.installedOn}) + make_interval(months => ${installedEquipment.careMonths}))::date::text`;
    const home = sql<string>`coalesce(${sites.buildingId}, ${installedEquipment.buildingId})`;
    const cares = await tx
      .select({ id: installedEquipment.id, name: installedEquipment.name, siteId: installedEquipment.siteId, building: buildings.name, buildingId: buildings.id, due })
      .from(installedEquipment)
      .leftJoin(sites, eq(sites.id, installedEquipment.siteId))
      .innerJoin(buildings, eq(buildings.id, home))
      .where(and(c(installedEquipment), isNull(buildings.deletedAt), sql`${installedEquipment.careMonths} is not null`, sql`${due}::date <= current_date + ${SOON_DAYS}::int`))
      .limit(300);
    const planned = await tx
      .select({ id: buildingEvents.id, name: buildingEvents.title, siteId: sql<string | null>`null`, building: buildings.name, buildingId: buildings.id, due: buildingEvents.nextOn })
      .from(buildingEvents)
      .innerJoin(buildings, eq(buildings.id, buildingEvents.buildingId))
      // Une ligne plus récente du même titre veut dire que c'est fait.
      .where(and(c(buildingEvents), isNull(buildings.deletedAt), sql`${buildingEvents.nextOn} <= current_date + ${SOON_DAYS}::int`, sql`not exists (select 1 from building_events n where n.building_id = ${buildingEvents.buildingId} and lower(n.title) = lower(${buildingEvents.title}) and n.happened_on > ${buildingEvents.happenedOn})`))
      .limit(300);
    // Rattachée à un chantier du bâtiment : l'alerte suit les mêmes droits que lui.
    const places = new Map((await tx.select({ id: sites.id, b: sites.buildingId }).from(sites).where(and(c(sites), isNull(sites.deletedAt), sql`${sites.buildingId} is not null`)).orderBy(sites.createdAt)).map((s) => [s.b!, s.id]));
    for (const x of [...cares, ...planned]) {
      const key = `building_care:${x.id}`, late = x.due! < today();
      track(key, "building_care");
      await upsertAlert(tx, companyId, { key, type: "building_care", severity: late ? 2 : 3, title: `${x.name}, ${x.building} : ${late ? "échéance dépassée depuis le" : "à prévoir avant le"} ${dateFr(x.due)}`, body: "Proposez une intervention au client, puis notez-la dans le passeport du bâtiment.", entityType: "building", entityId: x.buildingId, siteId: x.siteId ?? places.get(x.buildingId) ?? null });
    }

    // Opportunités dont la prochaine action est arrivée à échéance.
    const followups = await tx
      .select({ id: opportunities.id, title: opportunities.title, action: opportunities.nextAction, on: opportunities.nextActionOn, client: clients.name, clientId: clients.id })
      .from(opportunities)
      .innerJoin(clients, eq(clients.id, opportunities.clientId))
      .where(and(c(opportunities), isNull(opportunities.deletedAt), isNull(clients.deletedAt), sql`${opportunities.stage} not in ('won','lost') and ${opportunities.nextActionOn} <= current_date`));
    for (const o of followups) {
      const key = `opportunity_followup:${o.id}`;
      track(key, "opportunity_followup");
      await upsertAlert(tx, companyId, { key, type: "opportunity_followup", severity: 3, title: `À faire pour ${o.client} : ${o.action ?? "relancer"}`, body: `${o.title}, prévu le ${dateFr(o.on)}`, entityType: "client", entityId: o.clientId });
    }

    // Appareils connectés muets ou bientôt sans batterie. Un appareil jamais relié n'est pas « silencieux ».
    const devices = await tx.select().from(connectDevices).where(and(c(connectDevices), isNull(connectDevices.deletedAt), eq(connectDevices.status, "active"), sql`${connectDevices.lastSeenAt} is not null`, sql`(${connectDevices.tokenHash} is not null or ${connectDevices.hubId} is not null)`));
    for (const d of devices) {
      const at = { siteId: d.siteId, entityType: "connect_device", entityId: d.id };
      const limit = d.options.silentAfterH ?? DEFAULT_SILENT_H;
      const hours = Math.floor((Date.now() - d.lastSeenAt!.getTime()) / 3_600_000);
      if (limit > 0 && hours >= limit) {
        const key = `device_silent:${d.id}`;
        track(key, "device_silent");
        await upsertAlert(tx, companyId, { key, type: "device_silent", severity: d.category === "safety" ? 1 : 2, title: `${d.name} ne répond plus`, body: `Aucun message depuis ${hours < 48 ? `${hours} h` : `${Math.floor(hours / 24)} jours`}. Vérifiez sa batterie et son réseau.${d.category === "safety" ? " Tant qu'il est muet, il ne protège personne." : ""}`, ...at });
        await emitOnce(tx, companyId, "device.silent", "connect_device", d.id, { name: d.name, siteId: d.siteId, hours }, d.lastSeenAt!.toISOString());
      }
      if (d.battery != null && d.battery < 15) {
        const key = `device_battery:${d.id}`;
        track(key, "device_battery");
        await upsertAlert(tx, companyId, { key, type: "device_battery", severity: 3, title: `${d.name} : batterie à ${d.battery} %`, body: "À recharger, ou pile à changer.", ...at });
      }
    }

    // Fermeture automatique des alertes surveillées dont la cause a disparu.
    const open = await tx.select({ key: alerts.key, type: alerts.type }).from(alerts).where(and(eq(alerts.companyId, companyId), eq(alerts.status, "open")));
    const monitored = ["invoice_overdue", "notice_expired", "claim_limit", "quote_followup", "site_late", "site_no_team", "double_booking", "stock_low", "delivery_late", "budget", "time_open", "absence_proof", "late_risk", "cost_risk", "defect", "cash_low", "certification", "opportunity_followup", "device_silent", "device_battery", "building_care", ...(storms?.complete ? ["weather"] : [])];
    const gone = open.filter((a) => monitored.includes(a.type) && !seen.has(a.key)).map((a) => a.key);
    await resolveAlerts(tx, companyId, gone);
  });
}
