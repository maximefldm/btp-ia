/**
 * Worker d'arrière-plan : événements, automatisations (reprise des délais), surveillance proactive, briefs.
 * Lancer : npm run worker  (fonctionne même quand personne n'utilise l'application).
 */
import "dotenv/config";
import { processPendingEvents } from "../src/server/events/processor";
import { runMonitor } from "../src/server/automations/monitor";
import { runDueBriefs } from "../src/server/services/brief";
import { analyzeMessages, orchestrateAlerts } from "../src/server/ai/orchestrator";
import { inspectNewPhotos } from "../src/server/ai/inspect";
import { lt } from "drizzle-orm";
import { db } from "../src/server/db";
import { sessions } from "../src/server/db/schema";
import { purgeLiveEvents } from "../src/server/lib/realtime";
import { purgeRateLimits } from "../src/server/lib/rate-limit";
import { purgeStaleProspects } from "../src/server/services/prospects";
import { purgeDocuments } from "../src/server/services/documents";
import { applyRetention, eraseClosedCompanies } from "../src/server/services/privacy";
import { deliverPendingEmails } from "../src/server/services/notification-prefs";
import { closeStaleCalls } from "../src/server/services/calls";
import { finishNotes } from "../src/server/services/call-notes";
import { deliverPendingPush } from "../src/server/services/push";
import { syncAllMailboxes } from "../src/server/services/inbox";
import { refreshAds } from "../src/server/services/ads";
import { sendDueSocialPosts } from "../src/server/services/social";
import { refreshReviews } from "../src/server/services/reviews";
import { expireCompanies } from "../src/server/services/expiry";
import { sendNudges } from "../src/server/services/nudges";
import { remindTrials } from "../src/server/services/trials";
import { sweepPayments } from "../src/server/services/invoice-payments";
import { runPaymentPlans } from "../src/server/services/payment-plans";
import { askDeposits } from "../src/server/services/deposits";
import { runAutoSend } from "../src/server/services/auto-send";
import { tidyRenders } from "../src/server/services/renders";
import { refreshJobAds } from "../src/server/services/job-ads";
import { upgradeDefaultAutomations } from "../src/server/services/automations";
import { refreshAllSites } from "../src/server/services/findings";
import { refreshAllRisks } from "../src/server/services/risks";
import { runWatch } from "../src/server/services/watch";
import { reviewChangedSites } from "../src/server/ai/site-review";
import { refreshEInvoiceStatuses } from "../src/server/services/connections";

const EVERY = { events: 5_000, monitor: 15 * 60_000, briefs: 10 * 60_000, agents: 5 * 60_000, cleanup: 60 * 60_000, emails: 60_000, push: 10_000, documents: 24 * 60 * 60_000 };
let stopping = false;

async function loop(name: string, ms: number, fn: () => Promise<unknown>) {
  while (!stopping) {
    try {
      await fn();
    } catch (e) {
      console.error(`[worker:${name}]`, e);
    }
    await new Promise((r) => setTimeout(r, ms));
  }
}

process.on("SIGTERM", () => (stopping = true));
process.on("SIGINT", () => (stopping = true));
console.log("[worker] démarré");
void loop("events", EVERY.events, () => processPendingEvents());
void loop("monitor", EVERY.monitor, runMonitor);
void loop("briefs", EVERY.briefs, () => runDueBriefs());
// Agents spécialisés sur les alertes ouvertes (sans clé IA configurée : ne fait rien).
void loop("agents", EVERY.agents, orchestrateAlerts);
void loop("messages", 60_000, analyzeMessages);
// Contrôle des nouvelles photos de chantier (entreprises qui l'ont activé).
void loop("photos", 2 * 60_000, inspectNewPhotos);
// Copies email des notifications (préférences, plages horaires).
void loop("emails", EVERY.emails, () => deliverPendingEmails());
// Durées de conservation (RGPD) et effacement des entreprises fermées.
void loop("retention", EVERY.documents, async () => {
  await applyRetention();
  await expireCompanies();
  await eraseClosedCompanies();
});
// Incohérences, travaux hors devis et relevé quotidien ; lecture des pièces par l'IA si l'entreprise l'a activée.
void loop("site-checks", EVERY.cleanup, refreshAllSites);
// Risques à venir, calculés par des règles ; textes officiels et actualités de Service Public.
void loop("risks", EVERY.cleanup, refreshAllRisks);
void loop("watch", EVERY.documents, runWatch);
void loop("site-reviews", EVERY.cleanup, reviewChangedSites);
void loop("automations", EVERY.documents, upgradeDefaultAutomations);
void loop("push", EVERY.push, () => deliverPendingPush());
// Appels coupés sans raccrocher, et briefs des appels écrits.
void loop("calls", 60_000, async () => {
  await closeStaleCalls();
  await finishNotes();
});
// Boîtes mail connectées par les entreprises (Gmail, Outlook, IMAP) et suivi des factures électroniques.
void loop("mailboxes", 2 * 60_000, syncAllMailboxes);
void loop("einvoices", 10 * 60_000, refreshEInvoiceStatuses);
// Publicités Facebook, Instagram et Google : résultats, refus, demandes manquées.
void loop("ads", 30 * 60_000, refreshAds);
// Avis Google : nouveaux avis, réponses préparées ou publiées.
void loop("social", 60_000, sendDueSocialPosts);
void loop("reviews", 15 * 60_000, refreshReviews);
// Factures payées en ligne : paiements dont le message de Stripe ne serait pas arrivé.
void loop("payments", 10 * 60_000, sweepPayments);
// Échéances des factures payées en plusieurs fois, acomptes devenus payables après les 7 jours légaux.
void loop("payment-plans", 10 * 60_000, () => runPaymentPlans());
void loop("deposits", 15 * 60_000, () => askDeposits());
// Rappels de rendez-vous, points aux clients, relances de fournisseurs et d'attestations (entreprises qui les ont activés).
void loop("auto-send", 10 * 60_000, runAutoSend);
void loop("trials", 60 * 60_000, remindTrials);
// Conseils que l'assistant écrit de lui-même au patron.
void loop("nudges", 60 * 60_000, () => sendNudges());
void loop("renders", 4 * 60_000, tidyRenders);
// Annonces de travaux : appels d'offres publics (BOAMP), au plus toutes les 3 heures par entreprise.
void loop("job-ads", 30 * 60_000, refreshJobAds);
// Ménage : compteurs de débit et sessions expirés, prospects inactifs depuis 3 ans (RGPD).
void loop("cleanup", EVERY.cleanup, async () => {
  await purgeRateLimits();
  await purgeLiveEvents();
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
  await purgeStaleProspects();
});
// Corbeille des documents (30 jours) et fichiers orphelins, une fois par jour.
void loop("documents", EVERY.documents, async () => {
  const r = await purgeDocuments();
  if (r.expired || r.orphans) console.log(`[documents] ${r.expired} document(s) purgé(s), ${r.orphans} fichier(s) orphelin(s) supprimé(s)`);
});
