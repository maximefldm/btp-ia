/**
 * Stockage local du mode hors ligne (IndexedDB, sans dépendance) :
 * - kv : instantané terrain de la journée ;
 * - queue : opérations et photos en attente d'envoi ;
 * - rejected : opérations refusées par le serveur, affichées à l'utilisateur ;
 * - files : plans et documents gardés pour la consultation hors ligne (effacés à la déconnexion).
 */
const DB = "btp-pro-offline";
const VERSION = 2;

/** Fichier tel que l'appareil photo l'a donné : gardé par le navigateur, ou dans le dossier de l'application (`path` relatif à Directory.Data, l'adresse complète change à chaque mise à jour sur iPhone). */
export interface OriginalFile {
  source: Blob | { path: string };
  name: string;
  mime: string;
  size: number;
  video: boolean;
  width: number | null;
  height: number | null;
  durationS: number | null;
  takenAt: string | null;
}

export type QueuedOp =
  | { id: string; owner: string; kind: "clock_in"; at: string; payload: { siteId: string; latitude?: number | null; longitude?: number | null } ; label: string }
  | { id: string; owner: string; kind: "clock_out"; at: string; payload: { breakMinutes: number }; label: string }
  | { id: string; owner: string; kind: "message"; at: string; payload: { siteId: string; body: string }; label: string }
  | { id: string; owner: string; kind: "task_status"; at: string; payload: { taskId: string; status: string }; label: string }
  | { id: string; owner: string; kind: "photo"; at: string; payload: { siteId: string; zoneId?: string | null; captureId?: string; description: string | null; file: Blob; name: string; original?: OriginalFile }; label: string }
  /** Original d'une photo ou d'une vidéo, après sa version légère. `refused` : gardé ici tant que la personne ne l'a pas enregistré ailleurs. */
  | { id: string; owner: string; kind: "original"; at: string; payload: { documentId: string; siteId: string; original: OriginalFile; upload?: Record<string, unknown>; partSize?: number; refused?: string }; label: string }
  /** Enregistrement d'un « Montrer et dire », gardé compressé et effacé dès qu'il est transcrit. */
  | { id: string; owner: string; kind: "audio"; at: string; payload: { captureId: string; file: Blob }; label: string }
  | { id: string; owner: string; kind: "form"; at: string; payload: { form: string; fields: Record<string, string> }; label: string; later?: boolean };

export interface Rejected {
  id: string;
  /** Compte concerné : un refus ne s'affiche qu'à la personne qui a fait la saisie. */
  owner?: string;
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

/** Prévient la page ouverte : bandeau et formulaires affichent aussitôt ce qui attend. */
export const QUEUE_EVENT = "btp:queue";
const changed = () => void window.dispatchEvent(new Event(QUEUE_EVENT));

export const kvGet = <T>(key: string) => tx<T>("kv", "readonly", (s) => s.get(key) as IDBRequest<T>);
export const kvSet = (key: string, value: unknown) => tx("kv", "readwrite", (s) => void s.put(value, key));
export const queueAll = async () => ((await tx<QueuedOp[]>("queue", "readonly", (s) => s.getAll() as IDBRequest<QueuedOp[]>)) ?? []).sort((a, b) => a.at.localeCompare(b.at));
export const queueHas = async (id: string) => !!(await tx("queue", "readonly", (s) => s.get(id)));
export const queueAdd = (op: QueuedOp) => tx("queue", "readwrite", (s) => void s.put(op)).then(changed);
export const queueRemove = (id: string) => tx("queue", "readwrite", (s) => void s.delete(id)).then(changed);
export const rejectedAll = async () => (await tx<Rejected[]>("rejected", "readonly", (s) => s.getAll() as IDBRequest<Rejected[]>)) ?? [];
export const rejectedAdd = (r: Rejected) => tx("rejected", "readwrite", (s) => void s.put(r)).then(changed);
export const rejectedRemove = (id: string) => tx("rejected", "readwrite", (s) => void s.delete(id)).then(changed);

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
