/**
 * Stockage local du mode hors ligne (IndexedDB, sans dépendance) :
 * - kv : instantané terrain de la journée ;
 * - queue : opérations et photos en attente d'envoi ;
 * - rejected : opérations refusées par le serveur, affichées à l'utilisateur ;
 * - files : plans et documents gardés pour la consultation hors ligne (effacés à la déconnexion).
 */
const DB = "btp-pro-offline";
const VERSION = 2;

export type QueuedOp =
  | { id: string; owner: string; kind: "clock_in"; at: string; payload: { siteId: string; latitude?: number | null; longitude?: number | null } ; label: string }
  | { id: string; owner: string; kind: "clock_out"; at: string; payload: { breakMinutes: number }; label: string }
  | { id: string; owner: string; kind: "message"; at: string; payload: { siteId: string; body: string }; label: string }
  | { id: string; owner: string; kind: "task_status"; at: string; payload: { taskId: string; status: string }; label: string }
  | { id: string; owner: string; kind: "photo"; at: string; payload: { siteId: string; description: string | null; file: Blob; name: string }; label: string };

export interface Rejected {
  id: string;
  label: string;
  message: string;
  at: string;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("kv")) db.createObjectStore("kv");
      if (!db.objectStoreNames.contains("queue")) db.createObjectStore("queue", { keyPath: "id" });
      if (!db.objectStoreNames.contains("rejected")) db.createObjectStore("rejected", { keyPath: "id" });
      if (!db.objectStoreNames.contains("files")) db.createObjectStore("files", { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const r = fn(t.objectStore(store));
    t.oncomplete = () => {
      db.close();
      resolve(r ? r.result : undefined);
    };
    t.onerror = () => reject(t.error);
  });
}

export const kvGet = <T>(key: string) => tx<T>("kv", "readonly", (s) => s.get(key) as IDBRequest<T>);
export const kvSet = (key: string, value: unknown) => tx("kv", "readwrite", (s) => void s.put(value, key));
export const queueAll = async () => ((await tx<QueuedOp[]>("queue", "readonly", (s) => s.getAll() as IDBRequest<QueuedOp[]>)) ?? []).sort((a, b) => a.at.localeCompare(b.at));
export const queueAdd = (op: QueuedOp) => tx("queue", "readwrite", (s) => void s.put(op));
export const queueRemove = (id: string) => tx("queue", "readwrite", (s) => void s.delete(id));
export const rejectedAll = async () => (await tx<Rejected[]>("rejected", "readonly", (s) => s.getAll() as IDBRequest<Rejected[]>)) ?? [];
export const rejectedAdd = (r: Rejected) => tx("rejected", "readwrite", (s) => void s.put(r));
export const rejectedRemove = (id: string) => tx("rejected", "readwrite", (s) => void s.delete(id));

export interface OfflineFile {
  id: string;
  owner: string;
  name: string;
  mimeType: string;
  blob: Blob;
  savedAt: string;
}
/** Métadonnées seules (sans le contenu) pour l'affichage. */
export const filesAll = async () => ((await tx<OfflineFile[]>("files", "readonly", (s) => s.getAll() as IDBRequest<OfflineFile[]>)) ?? []).map(({ blob, ...m }) => ({ ...m, size: blob.size }));
export const fileGet = (id: string) => tx<OfflineFile>("files", "readonly", (s) => s.get(id) as IDBRequest<OfflineFile>);
export const filePut = (f: OfflineFile) => tx("files", "readwrite", (s) => void s.put(f));
export const fileRemove = (id: string) => tx("files", "readwrite", (s) => void s.delete(id));

/** À la déconnexion : on efface l'instantané, les refus et les documents gardés, pas la file (elle reste rattachée à son compte). */
export async function clearPersonalData() {
  await tx("kv", "readwrite", (s) => void s.clear());
  await tx("rejected", "readwrite", (s) => void s.clear());
  await tx("files", "readwrite", (s) => void s.clear());
}
