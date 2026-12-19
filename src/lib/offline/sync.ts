import { kvGet, kvSet, queueAll, queueRemove, rejectedAdd, type QueuedOp } from "./store";

export interface Snapshot {
  at: string;
  owner: string;
  day: string;
  user: { name: string; company: string; canClock: boolean; canMessage: boolean; canPhoto: boolean };
  sites: { id: string; name: string; address: string | null }[];
  documents?: { id: string; siteId: string; name: string; kind: string; mimeType: string; sizeBytes: number }[];
  tasks: { id: string; title: string; siteId: string; status: string; startDate: string | null; dueDate: string | null }[];
  openEntry: { siteId: string; siteName: string | null; startedAt: string } | null;
}

export type SyncOutcome = { ok: true; sent: number } | { ok: false; reason: "offline" | "auth" | "error" };

export const loadSnapshot = () => kvGet<Snapshot>("snapshot");

export async function refreshSnapshot(): Promise<Snapshot | null> {
  const res = await fetch("/api/sync", { cache: "no-store", credentials: "same-origin" });
  if (!res.ok) return null;
  const snap = (await res.json()) as Snapshot;
  await kvSet("snapshot", snap);
  return snap;
}

let running: Promise<SyncOutcome> | null = null;

/** Envoie la file du compte courant : opérations groupées puis photos une à une. Un seul envoi à la fois. */
export function flush(owner: string): Promise<SyncOutcome> {
  running ??= doFlush(owner).finally(() => (running = null));
  return running;
}

async function settle(op: QueuedOp, r: { status: string; message?: string }) {
  if (r.status === "retry") return false;
  if (r.status === "rejected") await rejectedAdd({ id: op.id, label: op.label, message: r.message ?? "Refusé", at: op.at });
  await queueRemove(op.id);
  return true;
}

async function doFlush(owner: string): Promise<SyncOutcome> {
  if (typeof navigator !== "undefined" && !navigator.onLine) return { ok: false, reason: "offline" };
  const mine = (await queueAll()).filter((o) => o.owner === owner);
  let sent = 0;
  try {
    const ops = mine.filter((o) => o.kind !== "photo");
    if (ops.length) {
      const res = await fetch("/api/sync", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ops: ops.slice(0, 50).map(({ id, kind, at, payload }) => ({ id, kind, at, payload })) }),
      });
      if (res.status === 401) return { ok: false, reason: "auth" };
      if (!res.ok) return { ok: false, reason: "error" };
      const { results } = (await res.json()) as { results: { id: string; status: string; message?: string }[] };
      for (const r of results) {
        const op = ops.find((o) => o.id === r.id);
        if (op && (await settle(op, r))) sent++;
      }
    }
    for (const op of mine) {
      if (op.kind !== "photo") continue;
      const fd = new FormData();
      fd.set("id", op.id);
      fd.set("siteId", op.payload.siteId);
      if (op.payload.description) fd.set("description", op.payload.description);
      fd.set("file", op.payload.file, op.payload.name);
      const res = await fetch("/api/sync/photo", { method: "POST", credentials: "same-origin", body: fd });
      if (res.status === 401) return { ok: false, reason: "auth" };
      if (!res.ok) return { ok: false, reason: "error" };
      if (await settle(op, await res.json())) sent++;
    }
    return { ok: true, sent };
  } catch {
    return { ok: false, reason: "offline" };
  }
}
