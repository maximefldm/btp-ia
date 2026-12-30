import { vault } from "./vault";

/**
 * Stockage local du mode hors ligne (IndexedDB, sans dépendance) :
 * - kv : instantané terrain de la journée ;
 * - queue : opérations et photos en attente d'envoi ;
 * - rejected : opérations refusées par le serveur, affichées à l'utilisateur ;
 * - files : plans et documents gardés pour la consultation hors ligne (effacés à la déconnexion).
 * Tout est chiffré avec la clé du compte (vault.ts), sauf les originaux de photos et de vidéos en attente, trop lourds pour l'être.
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
  | { id: string; owner: string; kind: "clock_in"; at: string; payload: { siteId: string; latitude?: number | null; longitude?: number | null; note?: string | null }; label: string }
  | { id: string; owner: string; kind: "clock_out"; at: string; payload: { breakMinutes: number; note?: string | null }; label: string }
  | { id: string; owner: string; kind: "message"; at: string; payload: { siteId: string; body: string }; label: string }
  | { id: string; owner: string; kind: "task_status"; at: string; payload: { taskId: string; status: string }; label: string }
  | { id: string; owner: string; kind: "photo"; at: string; payload: { siteId: string; zoneId?: string | null; captureId?: string; description: string | null; file: Blob; name: string; original?: OriginalFile }; label: string }
  /** Original d'une photo ou d'une vidéo, après sa version légère. `refused` : gardé ici tant que la personne ne l'a pas enregistré ailleurs. */
  | { id: string; owner: string; kind: "original"; at: string; payload: { documentId: string; siteId: string; original: OriginalFile; upload?: Record<string, unknown>; partSize?: number; refused?: string }; label: string }
  /** Enregistrement d'un « Montrer et dire », gardé compressé et effacé dès qu'il est transcrit. */
  | { id: string; owner: string; kind: "audio"; at: string; payload: { captureId: string; file: Blob }; label: string }
  | { id: string; owner: string; kind: "form"; at: string; payload: { form: string; fields: Record<string, string> }; label: string; later?: boolean }
  | ActionOp;

export type FormValue = string | File;
/** Action des pages (`_actions/offline.ts`) faite sans réseau : un formulaire (`fields`) ou un geste (`args`). */
export interface ActionOp {
  id: string;
  owner: string;
  kind: "action";
  at: string;
  label: string;
  payload: {
    name: string;
    fields?: [string, FormValue][];
    args?: unknown[];
    /** Valeurs affichées avant la saisie, et heure du serveur à ce moment : de quoi repérer un changement fait par un collègue. */
    base?: [string, string][];
    seen?: string;
    /** La personne a choisi sa version après un conflit. */
    force?: boolean;
    /** Page où la saisie a été faite. */
    page: string;
  };
  /** Changé par quelqu'un d'autre entre-temps : attend le choix de la personne, ne part plus seul. */
  conflict?: Conflict;
}
export interface Conflict {
  who: string | null;
  at: string | null;
  message: string;
  fields: { name: string; label: string; mine: string; theirs: string }[];
}

export interface Rejected {
  id: string;
  /** Compte concerné : un refus ne s'affiche qu'à la personne qui a fait la saisie. */
  owner?: string;
  label: string;
  message: string;
  at: string;
  /** De quoi rouvrir la page avec la saisie déjà remplie, pour la corriger. Les fichiers joints sont à remettre. */
  redo?: Refill;
}
export interface Refill { page: string; name: string; fields: [string, string][] }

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

// ---------- Chiffrement ----------
/** Appareil verrouillé, ou compte sans clé : rien n'est lisible pour l'instant. */
export class Locked extends Error {}
const te = new TextEncoder();
const td = new TextDecoder();
/** Au-delà, un fichier reste tel quel : le chiffrer d'un bloc remplirait la mémoire du téléphone. */
const SEAL_MAX = 25_000_000;
type SealedFile = { data: Uint8Array | Blob; type: string; name: string | null };
interface Sealed {
  owner: string;
  box: Uint8Array;
  files: SealedFile[];
}

async function keyOf(owner: string) {
  const key = await vault.key(owner);
  if (!key) throw new Locked("Appareil verrouillé");
  return key;
}
async function seal(owner: string, value: unknown): Promise<Sealed> {
  const key = await keyOf(owner);
  const blobs: Blob[] = [];
  const json = JSON.stringify(value, (_, v) => (v instanceof Blob ? { $file: blobs.push(v) - 1 } : v));
  const files: SealedFile[] = [];
  for (const b of blobs) files.push({ type: b.type, name: b instanceof File ? b.name : null, data: b.size > SEAL_MAX ? b : await vault.encrypt(key, await b.arrayBuffer()) });
  return { owner, box: await vault.encrypt(key, te.encode(json)), files };
}
async function unseal<T>(s: Sealed): Promise<T> {
  const key = await keyOf(s.owner);
  const blobs: Blob[] = [];
  for (const f of s.files) {
    const data = f.data instanceof Blob ? f.data : await vault.decrypt(key, f.data);
    blobs.push(f.name === null ? new Blob([data], { type: f.type }) : new File([data], f.name, { type: f.type }));
  }
  return JSON.parse(td.decode(await vault.decrypt(key, s.box)), (_, v) => (v && typeof v === "object" && typeof v.$file === "number" ? blobs[v.$file] : v)) as T;
}
const isSealed = (v: unknown): v is Sealed => !!v && typeof v === "object" && "box" in v;

export const kvGet = async <T>(key: string): Promise<T | undefined> => {
  const v = await tx<unknown>("kv", "readonly", (s) => s.get(key));
  return isSealed(v) ? unseal<T>(v).catch(() => undefined) : (v as T | undefined);
};
/** Gardé pour le compte ouvert sur cet appareil. */
export const kvSet = async (key: string, value: unknown) => {
  const owner = await vault.current();
  if (!owner) return;
  const v = await seal(owner, value);
  await tx("kv", "readwrite", (s) => void s.put(v, key));
};

type Row = QueuedOp | ({ id: string; at: string } & Sealed);
/** Déjà déchiffrées dans cette page : une photo en attente n'est pas relue à chaque affichage. */
const opened = new Map<string, { box: number; op: QueuedOp }>();
const tag = (s: Sealed) => s.box.slice(0, 6).reduce((n, b) => n * 256 + b, 0);
const rows = async () => (await tx<Row[]>("queue", "readonly", (s) => s.getAll() as IDBRequest<Row[]>)) ?? [];
/** Saisies lisibles : celles d'un compte verrouillé ou d'un autre compte sans clé n'y figurent pas (voir `queueCount`). */
export async function queueAll(): Promise<QueuedOp[]> {
  const out: QueuedOp[] = [];
  const all = await rows();
  for (const r of all) {
    if (!isSealed(r)) {
      out.push(r);
      continue;
    }
    const known = opened.get(r.id);
    if (known?.box === tag(r) && (await vault.key(r.owner))) {
      out.push(known.op);
      continue;
    }
    const op = await unseal<QueuedOp>(r).catch(() => null);
    if (op) {
      opened.set(r.id, { box: tag(r), op });
      out.push(op);
    }
  }
  const ids = new Set(all.map((r) => r.id));
  for (const id of opened.keys()) if (!ids.has(id)) opened.delete(id);
  return out.sort((a, b) => a.at.localeCompare(b.at));
}
export const queueCount = async (owner: string) => (await rows()).filter((r) => r.owner === owner).length;
export const queueHas = async (id: string) => !!(await tx("queue", "readonly", (s) => s.get(id)));
export const queueAdd = async (op: QueuedOp) => {
  const row = { id: op.id, at: op.at, ...(await seal(op.owner, op)) };
  await tx("queue", "readwrite", (s) => void s.put(row));
  changed();
};
export const queueRemove = (id: string) => tx("queue", "readwrite", (s) => void s.delete(id)).then(changed);
export const rejectedAll = async () => {
  const out: Rejected[] = [];
  for (const r of (await tx<(Rejected | (Sealed & { id: string }))[]>("rejected", "readonly", (s) => s.getAll())) ?? []) {
    const v = isSealed(r) ? await unseal<Rejected>(r).catch(() => null) : r;
    if (v) out.push(v);
  }
  return out;
};
export const rejectedAdd = async (r: Rejected) => {
  const owner = r.owner ?? (await vault.current());
  if (!owner) return;
  const row = { id: r.id, ...(await seal(owner, r)) };
  await tx("rejected", "readwrite", (s) => void s.put(row));
  changed();
};
export const rejectedRemove = (id: string) => tx("rejected", "readwrite", (s) => void s.delete(id)).then(changed);

/**
 * Pose, change ou retire le code de l'appareil : nouvelle clé, saisies en attente rechiffrées avec elle.
 * Les pages et fichiers gardés avec l'ancienne clé sont effacés, l'appareil les reprend au prochain passage.
 */
export async function changePin(owner: string, pin: string | null) {
  const mine = (await queueAll()).filter((o) => o.owner === owner);
  if (mine.length !== (await queueCount(owner))) throw new Locked("Appareil verrouillé");
  const next = await vault.prepare(pin);
  await vault.forget();
  await vault.replace(owner, next);
  opened.clear();
  for (const op of mine) await queueAdd(op);
  changed();
}

export interface OfflineFile {
  id: string;
  owner: string;
  name: string;
  mimeType: string;
  blob: Blob;
  savedAt: string;
}
/** Métadonnées seules (sans le contenu) pour l'affichage. */
type FileRow = OfflineFile | ({ id: string; size: number } & Sealed);
export const filesAll = async () => ((await tx<FileRow[]>("files", "readonly", (s) => s.getAll())) ?? []).map((f) => ({ id: f.id, owner: f.owner, size: isSealed(f) ? f.size : f.blob.size }));
export const fileGet = async (id: string) => {
  const f = await tx<FileRow>("files", "readonly", (s) => s.get(id));
  return isSealed(f) ? unseal<OfflineFile>(f).catch(() => undefined) : f;
};
export const filePut = async (f: OfflineFile) => {
  const row = { id: f.id, size: f.blob.size, ...(await seal(f.owner, f)) };
  await tx("files", "readwrite", (s) => void s.put(row));
};
export const fileRemove = (id: string) => tx("files", "readwrite", (s) => void s.delete(id));

/**
 * À la déconnexion : on efface les pages, l'instantané, les refus et les documents gardés, pas la file (elle reste rattachée à son compte).
 * La clé ne reste que s'il y a encore des saisies à envoyer.
 */
export async function clearPersonalData() {
  const owner = await vault.current();
  if (owner && !(await queueCount(owner))) await vault.wipe(owner);
  else await vault.forget();
}

/** Compte ouvert : la clé est prête, et ce qu'un autre compte avait gardé sur cet appareil disparaît. */
export async function openVault(owner: string, fresh: boolean) {
  const before = await vault.current();
  if (before && before !== owner) await clearPersonalData();
  return vault.use(owner, fresh);
}
