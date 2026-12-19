import "server-only";
import { sql } from "drizzle-orm";
import { Client } from "pg";
import type { Tx } from "../db";

/**
 * Temps réel par LISTEN/NOTIFY PostgreSQL : fonctionne avec plusieurs instances, sans service en plus.
 * Les événements ne portent que des identifiants : chaque client recharge ensuite par les routes habituelles,
 * qui appliquent les permissions.
 */
export type LiveEvent = { c: string; k: "notification"; u: string[] } | { c: string; k: "message"; ch: string };

const CHANNEL = "btp_live";

/** À appeler dans la transaction : l'événement part au COMMIT, jamais si la transaction échoue. */
export async function publish(tx: Tx, e: LiveEvent) {
  const payload = JSON.stringify(e);
  if (payload.length > 7000) return; // limite de NOTIFY : on n'envoie pas de listes géantes
  await tx.execute(sql`select pg_notify(${CHANNEL}, ${payload})`);
}

type Listener = (e: LiveEvent) => void;
const g = globalThis as unknown as { btpLive?: { listeners: Set<Listener>; client: Client | null; connecting: Promise<void> | null } };
const state = (g.btpLive ??= { listeners: new Set(), client: null, connecting: null });

async function connect() {
  if (state.client || state.connecting) return state.connecting ?? undefined;
  state.connecting = (async () => {
    const client = new Client({ connectionString: process.env.DATABASE_URL });
    client.on("notification", (m) => {
      if (m.channel !== CHANNEL || !m.payload) return;
      let e: LiveEvent;
      try {
        e = JSON.parse(m.payload);
      } catch {
        return;
      }
      for (const l of state.listeners) l(e);
    });
    const reset = () => {
      if (state.client !== client) return;
      state.client = null;
      client.end().catch(() => {});
      // Reconnexion différée tant que des clients écoutent.
      if (state.listeners.size) setTimeout(() => void connect().catch(() => {}), 3000);
    };
    client.on("error", reset);
    client.on("end", reset);
    await client.connect();
    await client.query(`LISTEN ${CHANNEL}`);
    state.client = client;
  })().finally(() => {
    state.connecting = null;
  });
  return state.connecting;
}

export async function subscribe(l: Listener) {
  state.listeners.add(l);
  await connect().catch((e) => console.error("[realtime]", (e as Error).message));
  return () => {
    state.listeners.delete(l);
    if (!state.listeners.size && state.client) {
      const c = state.client;
      state.client = null;
      c.end().catch(() => {});
    }
  };
}
