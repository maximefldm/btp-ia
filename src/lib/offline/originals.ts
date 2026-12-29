import { Directory, Filesystem } from "@capacitor/filesystem";
import { queueAdd, queueAll, queueRemove, type OriginalFile, type QueuedOp } from "./store";

/**
 * Envoi des originaux, en arrière-plan et après tout le reste. Chaque morceau reçu est acquis :
 * réseau coupé, application fermée ou téléphone éteint, l'envoi reprend au morceau suivant.
 */

type Original = Extract<QueuedOp, { kind: "original" }>;
const PARALLEL = 3;
const BATCH = 6;

/** Avancement par photo, pour l'afficher. L'évènement prévient les pages ouvertes. */
export const UPLOAD_EVENT = "btp:upload";
const progress = new Map<string, number>();
let snapshot: ReadonlyMap<string, number> = new Map();
export const uploadProgress = () => snapshot;
function tell(documentId: string, share: number | null, done = false) {
  if (share === null) progress.delete(documentId);
  else progress.set(documentId, share);
  snapshot = new Map(progress);
  window.dispatchEvent(new CustomEvent(UPLOAD_EVENT, { detail: { documentId, done } }));
}

async function piece(o: OriginalFile, from: number, length: number): Promise<Blob> {
  if (o.source instanceof Blob) return o.source.slice(from, from + length);
  const { data } = await Filesystem.readFile({ path: o.source.path, directory: Directory.Data, offset: from, length });
  if (typeof data !== "string") return data;
  const bin = atob(data), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return new Blob([out]);
}

/** Fichier entier, pour le rendre à la personne ou l'envoyer d'un bloc. */
export async function wholeFile(o: OriginalFile): Promise<Blob> {
  if (o.source instanceof Blob) return o.source;
  const parts: Blob[] = [];
  for (let at = 0; at < o.size; at += 8_000_000) parts.push(await piece(o, at, Math.min(8_000_000, o.size - at)));
  return new Blob(parts, { type: o.mime });
}

/** L'original est arrivé, ou n'est plus voulu : il ne reste pas sur le téléphone. */
export async function dropOriginal(op: Original) {
  const { source } = op.payload.original;
  await queueRemove(op.id);
  if (!(source instanceof Blob)) await Filesystem.deleteFile({ path: source.path, directory: Directory.Data }).catch(() => {});
}

class Refused extends Error {}
async function call(body: unknown) {
  const res = await fetch("/api/media", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(60_000) });
  if (res.status === 422) throw new Refused(((await res.json()) as { error: string }).error);
  if (!res.ok) throw new Error(`Envoi interrompu (${res.status})`);
  return (await res.json()) as { state: string; upload?: Record<string, unknown>; partSize?: number; received?: number[]; urls?: { number: number; url: string }[] };
}

async function sendOne(op: Original) {
  const { original: o, documentId } = op.payload;
  for (let restarts = 0; restarts < 3; restarts++) {
    if (!op.payload.upload) {
      const s = await call({ op: "start", documentId, size: o.size });
      if (s.state === "done") return;
      if (s.state === "direct") {
        const res = await fetch(`/api/media/original?id=${documentId}`, { method: "PUT", credentials: "same-origin", body: await wholeFile(o) });
        if (res.status === 422) throw new Refused(((await res.json()) as { error: string }).error);
        if (!res.ok) throw new Error("Envoi interrompu");
        return;
      }
      op.payload = { ...op.payload, upload: s.upload, partSize: s.partSize };
      await queueAdd(op);
    }
    const upload = op.payload.upload!, size = op.payload.partSize!, count = Math.ceil(o.size / size);
    const again = async () => {
      op.payload = { ...op.payload, upload: undefined };
      await queueAdd(op);
    };
    let left = Array.from({ length: count }, (_, i) => i + 1), gone = false;
    while (left.length) {
      const r = await call({ op: "parts", upload, numbers: left.slice(0, BATCH) });
      if (r.state === "done") return;
      if (r.state === "gone") { gone = true; break; }
      const have = new Set(r.received);
      left = left.filter((n) => !have.has(n));
      tell(documentId, have.size / count);
      const todo = [...(r.urls ?? [])];
      await Promise.all(Array.from({ length: PARALLEL }, async () => {
        for (let u = todo.shift(); u; u = todo.shift()) {
          const at = (u.number - 1) * size;
          const put = await fetch(u.url, { method: "PUT", body: await piece(o, at, Math.min(size, o.size - at)), signal: AbortSignal.timeout(240_000) });
          if (!put.ok) throw new Error(`Morceau refusé (${put.status})`);
          const n = u.number;
          left = left.filter((x) => x !== n);
          tell(documentId, (count - left.length) / count);
        }
      }));
    }
    if (!gone) {
      const f = await call({ op: "finish", upload });
      if (f.state === "done") return;
      if (f.state === "missing") continue;
    }
    await again();
  }
  throw new Error("Envoi à reprendre");
}

/** Un seul envoi à la fois, même avec plusieurs onglets ouverts. */
export async function sendOriginals(owner: string) {
  const work = async () => {
    // Relu à chaque tour : une photo prise pendant l'envoi d'une vidéo passe à la suite.
    for (const tried = new Set<string>(); ;) {
      const op = (await queueAll()).find((q): q is Original => q.kind === "original" && q.owner === owner && !q.payload.refused && !tried.has(q.id));
      if (!op || !navigator.onLine) return;
      tried.add(op.id);
      const { documentId } = op.payload;
      try {
        await sendOne(op);
        await dropOriginal(op);
        tell(documentId, null, true);
      } catch (e) {
        tell(documentId, null);
        if (e instanceof Refused) await queueAdd({ ...op, payload: { ...op.payload, refused: e.message } });
        else if (e instanceof TypeError || (e as Error).name === "TimeoutError") return; // plus de réseau : la suite attendra
        else console.warn("[original]", e);
      }
    }
  };
  if (!navigator.locks) return work();
  await navigator.locks.request("btp-originaux", { ifAvailable: true }, (lock) => (lock ? work() : undefined));
}
