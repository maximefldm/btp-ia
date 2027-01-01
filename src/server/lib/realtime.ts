import "server-only";
import { gt, lt, sql } from "drizzle-orm";
import { withSystem, type Tx } from "../db";
import { liveEvents } from "../db/schema";

/**
 * Temps réel par une petite table relue toutes les 2 secondes : LISTEN/NOTIFY ne traverse pas le pooler de la base en ligne.
 * Une seule lecture par instance, quel que soit le nombre de personnes connectées.
 * Les événements ne portent que des identifiants : chaque client recharge ensuite par les routes habituelles,
 * qui appliquent les permissions.
 */
export type LiveEvent = { c: string; k: "notification"; u: string[] } | { c: string; k: "message"; ch: string };

/** À appeler dans la transaction : l'événement n'existe qu'au COMMIT, jamais si la transaction échoue. */
export async function publish(tx: Tx, e: LiveEvent) {
  await tx.insert(liveEvents).values({ payload: e });
}

const LOOK_MS = 2000;
/** Relit un peu en arrière : une transaction longue rend son événement visible après de plus récents. */
const BACK = sql`now() - interval '20 seconds'`;

type Listener = (e: LiveEvent) => void;
type State = { listeners: Set<Listener>; timer: ReturnType<typeof setInterval> | null; busy: boolean; seen: Set<string> };
const g = globalThis as unknown as { btpLive?: State };
const state = (g.btpLive ??= { listeners: new Set(), timer: null, busy: false, seen: new Set() });

async function look(silent = false) {
  if (state.busy) return;
  state.busy = true;
  try {
    const rows = await withSystem((tx) => tx.select({ id: liveEvents.id, payload: liveEvents.payload }).from(liveEvents).where(gt(liveEvents.createdAt, BACK)));
    const fresh = rows.filter((r) => !state.seen.has(r.id));
    state.seen = new Set(rows.map((r) => r.id));
    if (!silent) for (const r of fresh) for (const l of state.listeners) l(r.payload);
  } catch (e) {
    console.error("[realtime]", (e as Error).message);
  } finally {
    state.busy = false;
  }
}

export async function subscribe(l: Listener) {
  if (!state.timer) {
    state.timer = setInterval(() => void look(), LOOK_MS);
    await look(true); // ce qui précède la connexion est déjà dans la page affichée
  }
  state.listeners.add(l);
  return () => {
    state.listeners.delete(l);
    if (!state.listeners.size && state.timer) {
      clearInterval(state.timer);
      state.timer = null;
    }
  };
}

export const purgeLiveEvents = () => withSystem((tx) => tx.delete(liveEvents).where(lt(liveEvents.createdAt, sql`now() - interval '10 minutes'`)));
