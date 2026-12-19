/**
 * Worker d'arrière-plan : événements, automatisations (reprise des délais), surveillance proactive, briefs.
 * Lancer : npm run worker  (fonctionne même quand personne n'utilise l'application).
 */
import "dotenv/config";
import { processPendingEvents } from "../src/server/events/processor";
import { runMonitor } from "../src/server/automations/monitor";
import { runDueBriefs } from "../src/server/services/brief";

const EVERY = { events: 5_000, monitor: 15 * 60_000, briefs: 10 * 60_000 };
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
