import "server-only";
import { lt } from "drizzle-orm";
import { db } from "../db";
import { sessions } from "../db/schema";
import { processPendingEvents } from "../events/processor";
import { runMonitor } from "../automations/monitor";
import { runDueBriefs } from "../services/brief";
import { analyzeMessages, orchestrateAlerts } from "../ai/orchestrator";
import { inspectNewPhotos } from "../ai/inspect";
import { purgeLiveEvents } from "../lib/realtime";
import { purgeRateLimits, rateLimit } from "../lib/rate-limit";
import { purgeStaleProspects } from "../services/prospects";
import { purgeDocuments } from "../services/documents";
import { applyRetention, eraseClosedCompanies } from "../services/privacy";
import { deliverPendingEmails } from "../services/notification-prefs";
import { deliverPendingPush } from "../services/push";
import { closeStaleCalls } from "../services/calls";
import { finishNotes } from "../services/call-notes";
import { syncAllMailboxes } from "../services/inbox";
import { advancePhones } from "../services/phone";
import { advanceWhatsappLinks } from "../services/whatsapp";
import { refreshAds } from "../services/ads";
import { refreshJobAds } from "../services/job-ads";
import { refreshReviews } from "../services/reviews";
import { sendDueSocialPosts } from "../services/social";
import { sweepPayments } from "../services/invoice-payments";
import { runPaymentPlans } from "../services/payment-plans";
import { askDeposits } from "../services/deposits";
import { runAutoSend } from "../services/auto-send";
import { expireCompanies } from "../services/expiry";
import { sendNudges } from "../services/nudges";
import { remindTrials } from "../services/trials";
import { tidyRenders } from "../services/renders";
import { upgradeDefaultAutomations } from "../services/automations";
import { refreshAllSites } from "../services/findings";
import { refreshAllRisks } from "../services/risks";
import { runWatch } from "../services/watch";
import { reviewChangedSites } from "../ai/site-review";
import { refreshEInvoiceStatuses } from "../services/connections";
import { prepareNextTester } from "../demo/testers";

/**
 * Travail d'arrière-plan en une passe, pour les hébergements sans processus permanent (Vercel) :
 * appelé à intervalle régulier par un planificateur (pg_cron de Supabase, Vercel Cron…) sur /api/cron/tick.
 * Chaque tâche a sa propre fréquence, garantie par un verrou en base (plusieurs appels simultanés ne la doublent pas).
 * Le worker (`npm run worker`) fait la même chose en continu sur un serveur classique.
 */

const MIN = 60_000;
const JOBS: { name: string; every: number; run: () => Promise<unknown> }[] = [
  { name: "events", every: 0, run: () => drainEvents(40_000) },
  { name: "calls", every: 0, run: closeStaleCalls },
  { name: "call-notes", every: 0, run: finishNotes },
  // Avant les notifications : « c'est l'heure de publier » part dans le même passage.
  { name: "social", every: 0, run: sendDueSocialPosts },
  { name: "push", every: 0, run: () => deliverPendingPush() },
  { name: "emails", every: 0, run: () => deliverPendingEmails() },
  { name: "mailboxes", every: 4 * MIN, run: syncAllMailboxes },
  { name: "whatsapp", every: 4 * MIN, run: advanceWhatsappLinks },
  { name: "phones", every: 4 * MIN, run: advancePhones },
  { name: "messages", every: 4 * MIN, run: analyzeMessages },
  { name: "photos", every: 4 * MIN, run: inspectNewPhotos },
  { name: "agents", every: 4 * MIN, run: orchestrateAlerts },
  { name: "renders", every: 4 * MIN, run: tidyRenders },
  { name: "briefs", every: 9 * MIN, run: () => runDueBriefs() },
  { name: "monitor", every: 14 * MIN, run: runMonitor },
  { name: "auto-send", every: 9 * MIN, run: runAutoSend },
  { name: "site-checks", every: 59 * MIN, run: refreshAllSites },
  // Après le contrôle des chantiers : les documents incohérents viennent de lui.
  { name: "risks", every: 59 * MIN, run: refreshAllRisks },
  { name: "site-reviews", every: 59 * MIN, run: reviewChangedSites },
  { name: "einvoices", every: 29 * MIN, run: refreshEInvoiceStatuses },
  { name: "job-ads", every: 29 * MIN, run: refreshJobAds },
  { name: "reviews", every: 14 * MIN, run: refreshReviews },
  { name: "payments", every: 9 * MIN, run: sweepPayments },
  { name: "payment-plans", every: 9 * MIN, run: () => runPaymentPlans() },
  { name: "deposits", every: 14 * MIN, run: () => askDeposits() },
  { name: "trials", every: 59 * MIN, run: remindTrials },
  { name: "nudges", every: 59 * MIN, run: () => sendNudges() },
  { name: "ads", every: 29 * MIN, run: refreshAds },
  {
    name: "cleanup",
    every: 59 * MIN,
    run: async () => {
      await purgeRateLimits();
      await purgeLiveEvents();
      await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
      await purgeStaleProspects();
    },
  },
  { name: "watch", every: 23 * 60 * MIN, run: runWatch },
  { name: "automations", every: 23 * 60 * MIN, run: upgradeDefaultAutomations },
  { name: "retention", every: 23 * 60 * MIN, run: applyRetention },
  { name: "expiry", every: 23 * 60 * MIN, run: expireCompanies },
  { name: "closures", every: 23 * 60 * MIN, run: eraseClosedCompanies },
  { name: "documents", every: 23 * 60 * MIN, run: purgeDocuments },
  // En dernier : un compte de testeur par passage, une fois TESTERS_PASSWORD saisi, puis plus rien à faire.
  { name: "testers", every: 4 * MIN, run: prepareNextTester },
];

/** Traite les événements en attente par lots, tant qu'il en reste et qu'il y a du temps. */
async function drainEvents(ms: number) {
  const end = Date.now() + ms;
  while ((await processPendingEvents(200)) === 200 && Date.now() < end);
}

export async function runTick() {
  // Un seul passage à la fois : un appel en double ou en boucle ne relance rien.
  if (!(await rateLimit("tick:run", 1, 4 * MIN))) return { ms: 0, report: { tick: "déjà passé il y a moins de 4 minutes" } };
  const report: Record<string, string> = {};
  const started = Date.now();
  for (const job of JOBS) {
    // Garde une marge sous la durée maximale d'une fonction : le reste passera au prochain appel.
    if (Date.now() - started > 100_000) {
      report[job.name] = "reporté";
      continue;
    }
    if (job.every && !(await rateLimit(`tick:${job.name}`, 1, job.every))) {
      report[job.name] = "pas encore";
      continue;
    }
    const at = Date.now();
    try {
      await job.run();
      report[job.name] = `ok ${Date.now() - at} ms`;
    } catch (e) {
      console.error(`[tick:${job.name}]`, e);
      report[job.name] = "erreur";
    }
  }
  // Les événements créés par les tâches ci-dessus (alertes, relances) sont traités dans la foulée.
  await drainEvents(60_000).catch((e) => console.error("[tick:events]", e));
  return { ms: Date.now() - started, report };
}
