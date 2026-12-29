import "server-only";
import { companyOpen } from "../lib/trial";
import { and, eq, gte, sql } from "drizzle-orm";
import { withSystem } from "../db";
import { auditLogs, companies, dailyBriefs, memberships, purchaseOrders, scheduledJobs } from "../db/schema";
import { listAppointments, parisParts } from "./appointments";
import { periodSummary } from "./finance";
import { loadCtx } from "../permissions";
import { notify } from "../events/processor";
import { overview } from "./dashboard";

/**
 * Brief quotidien du patron : construit à partir des données réelles (aucune invention).
 * Exécuté par le worker à l'heure choisie (settings.dailyBriefHour, défaut 7 h, heure de Paris).
 */
export async function generateBrief(companyId: string, day: string) {
  const [owner] = await withSystem((tx) => tx.select({ userId: memberships.userId }).from(memberships).where(and(eq(memberships.companyId, companyId), eq(memberships.role, "owner"), eq(memberships.status, "active"))).limit(1));
  if (!owner) return null;
  const ctx = await loadCtx(owner.userId, companyId);
  const o = await overview({ ...ctx, actor: "system", agent: "monitoring" });
  const yesterdayAi = await withSystem((tx) =>
    tx
      .select({ n: sql<number>`count(*)::int` })
      .from(auditLogs)
      .where(and(eq(auditLogs.companyId, companyId), sql`${auditLogs.actor} in ('ai','system')`, gte(auditLogs.createdAt, new Date(Date.now() - 86400000)))),
  );
  const appts = (await listAppointments({ ...ctx, actor: "system", agent: "monitoring" }, { from: day, to: day })).map(({ a, siteName }) => `${parisParts(a.startsAt).time} ${a.title}${siteName ? ` (${siteName})` : ""}`);
  const deliveries = await withSystem((tx) =>
    tx
      .select({ number: purchaseOrders.number })
      .from(purchaseOrders)
      .where(and(eq(purchaseOrders.companyId, companyId), sql`${purchaseOrders.status} in ('ordered','partially_delivered') and ${purchaseOrders.expectedDate} = ${day}::date`)),
  );
  // Rapports financiers : chaque lundi la semaine écoulée, chaque 1er du mois le mois écoulé (données réelles uniquement).
  const sys = { ...ctx, actor: "system" as const, agent: "monitoring" };
  const dayMs = Date.parse(`${day}T12:00:00Z`);
  const isoD = (t: number) => new Date(t).toISOString().slice(0, 10);
  const reports: string[] = [];
  const fmt = (n: number) => `${(n / 100).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
  const report = async (label: string, from: string, to: string) => {
    const r = await periodSummary(sys, from, to).catch(() => null);
    if (r) reports.push(`${label} : facturé ${fmt(r.invoicedHtCents)} HT, encaissé ${fmt(r.collectedCents)}, dépenses et main-d'œuvre ${fmt(r.expensesHtCents + r.laborCostCents)}, marge sur facturé ${fmt(r.grossMarginOnInvoicedCents)}${r.missing.length ? ` (données manquantes : ${r.missing.join(", ")})` : ""}.`);
  };
  if (new Date(dayMs).getUTCDay() === 1) await report("Semaine écoulée", isoD(dayMs - 7 * 86_400_000), isoD(dayMs - 86_400_000));
  if (day.endsWith("-01")) {
    const prev = new Date(dayMs - 86_400_000);
    await report("Mois écoulé", `${isoD(prev.getTime()).slice(0, 8)}01`, isoD(prev.getTime()));
  }
  const content = {
    financeReports: reports,
    appointments: appts,
    deliveriesToday: deliveries.map((d) => d.number),
    activeSites: o.activeSites.length,
    lateSites: o.lateSites.map((s) => s.name),
    todayTasks: o.todayTasks.length,
    blockedTasks: o.todayTasks.filter((t) => t.status === "blocked").map((t) => t.title),
    absentToday: o.absentToday.map((a) => `${a.firstName} ${a.lastName}`.trim()),
    unpaidInvoices: o.unpaidInvoices.length,
    unpaidTotalCents: o.unpaidInvoices.reduce((s, i) => s + i.remaining, 0),
    quotesToFollow: o.quotesToFollow.map((q) => q.number),
    urgentAlerts: o.alerts.filter((a) => a.severity === 1).map((a) => a.title),
    pendingDecisions: o.pendingActions.length,
    pendingOrders: o.pendingOrders.length,
    aiActionsLast24h: yesterdayAi[0]?.n ?? 0,
  };
  const lines = [
    `${content.activeSites} chantier(s) actif(s)${content.lateSites.length ? `, ${content.lateSites.length} en retard` : ""}.`,
    `${content.todayTasks} tâche(s) à traiter aujourd'hui${content.blockedTasks.length ? `, dont ${content.blockedTasks.length} bloquée(s)` : ""}.`,
    content.appointments.length ? `Rendez-vous : ${content.appointments.join(" ; ")}.` : "",
    content.deliveriesToday.length ? `Livraisons attendues : ${content.deliveriesToday.join(", ")}.` : "",
    content.absentToday.length ? `Absents : ${content.absentToday.join(", ")}.` : "",
    content.unpaidInvoices ? `${content.unpaidInvoices} facture(s) en retard de paiement (${(content.unpaidTotalCents / 100).toFixed(2)} €).` : "",
    content.urgentAlerts.length ? `Urgences : ${content.urgentAlerts.slice(0, 5).join(" ; ")}.` : "",
    content.pendingDecisions ? `${content.pendingDecisions} décision(s) attendent votre validation.` : "",
    ...content.financeReports,
  ].filter(Boolean);
  const summary = lines.join("\n");
  await withSystem(async (tx) => {
    await tx.insert(dailyBriefs).values({ companyId, day, content, summary }).onConflictDoUpdate({ target: [dailyBriefs.companyId, dailyBriefs.day], set: { content, summary } });
    await notify(tx, companyId, [owner.userId], { type: "daily_brief", title: "Votre brief du jour", body: summary, link: "/", priority: 2 });
  });
  return { content, summary };
}

/** Appelé chaque heure par le worker. Verrou par entreprise via scheduled_jobs (pas de doublon multi-worker). */
export async function runDueBriefs(now = new Date()) {
  const parisHour = Number(now.toLocaleString("fr-FR", { hour: "2-digit", hour12: false, timeZone: "Europe/Paris" }));
  const day = now.toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
  const list = await withSystem((tx) => tx.select({ id: companies.id, settings: companies.settings }).from(companies).where(companyOpen()));
  for (const c of list) {
    if ((c.settings.dailyBriefHour ?? 7) !== parisHour) continue;
    const [lock] = await withSystem((tx) =>
      tx
        .insert(scheduledJobs)
        .values({ companyId: c.id, kind: "daily_brief", lastRunAt: now })
        .onConflictDoUpdate({ target: [scheduledJobs.companyId, scheduledJobs.kind], set: { lastRunAt: now }, setWhere: sql`(${scheduledJobs.lastRunAt} is null or ${scheduledJobs.lastRunAt}::date < ${day}::date) and ${scheduledJobs.enabled}` })
        .returning(),
    );
    if (lock) await generateBrief(c.id, day).catch((e) => console.error("[brief]", c.id, e));
  }
}
