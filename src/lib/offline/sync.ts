import { isStale } from "../fresh";
import { currentOwner, seenAt } from "./owner";
import { toWav } from "../wav";
import { LIGHT_MAX, lighten } from "../photo";
import { sendOriginals } from "./originals";
import { kvGet, kvSet, queueAdd, queueAll, queueHas, queueRemove, rejectedAdd, rejectedRemove, type ActionOp, type Conflict, type FormValue, type QueuedOp } from "./store";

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
let runningLater: Promise<void> | null = null;
let runningOriginals: Promise<void> | null = null;
/** Réponses du serveur aux envois de cette page, pour les afficher dans le formulaire d'origine. */
/**
 * Geste dont la réponse compte à l'écran (retour en arrière, avertissements) : serveur d'abord, file de l'appareil si le réseau manque.
 * Seulement pour ce qui peut être rejoué sans dommage : une réponse perdue ne dit pas si le serveur a agi.
 */
export async function orLater<T extends object | null | undefined>(now: () => Promise<T>, name: string, args: unknown[], label: string): Promise<T | { ok?: string; error?: string; kept?: boolean }> {
  if (navigator.onLine)
    try {
      return await now();
    } catch (e) {
      if (isStale(e)) throw e;
    }
  return act(name, { args }, label);
}

const answers = new Map<string, Answer>();
type Answer = { id?: string; status: string; message?: string; documentId?: string; go?: string; conflict?: Conflict };
/** Au-delà, le réseau est considéré comme trop faible : la saisie reste dans la file et sera renvoyée. */
const TIMEOUT = 15_000;
const BATCH_TIMEOUT = 45_000;

/** Envoie la file du compte courant : opérations groupées puis photos une à une. Un seul envoi à la fois. */
export function flush(owner: string): Promise<SyncOutcome> {
  running ??= doFlush(owner).finally(() => (running = null));
  return running.then((r) => {
    if (r.ok) {
      runningLater ??= doLater(owner).finally(() => (runningLater = null));
      runningOriginals ??= sendOriginals(owner).finally(() => (runningOriginals = null));
    }
    return r;
  });
}

const wire = ({ id, kind, at, payload }: QueuedOp) => ({ id, kind, at, payload: kind === "action" ? { ...payload, page: undefined } : payload });
/** Une action avec fichiers part seule, en plusieurs morceaux de formulaire. */
const hasFiles = (o: QueuedOp) => o.kind === "action" && !!o.payload.fields?.some(([, v]) => typeof v !== "string");
function postFiles(op: ActionOp) {
  const fd = new FormData();
  const { page: _page, fields = [], ...rest } = op.payload;
  void _page;
  fd.set("op", JSON.stringify({ id: op.id, at: op.at, payload: { ...rest, fields: fields.filter(([, v]) => typeof v === "string") } }));
  for (const [k, v] of fields) if (typeof v !== "string") fd.append(k, v, v.name);
  return fetch("/api/sync/files", { method: "POST", credentials: "same-origin", body: fd });
}
const post = (ops: QueuedOp[], signal?: AbortSignal) =>
  fetch("/api/sync", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ops: ops.map(wire) }), signal });

/** Analyses longues demandées sans réseau : une par une, après les saisies, sans bloquer la suite. */
async function doLater(owner: string) {
  for (const op of (await queueAll()).filter((o) => o.owner === owner && o.kind === "form" && o.later)) {
    // Une analyse attend que toutes les photos et tous les enregistrements de sa fiche soient partis.
    if (op.kind === "form" && (await queueAll()).some((o) => (o.kind === "photo" || o.kind === "audio") && o.payload.captureId === op.payload.fields.id)) continue;
    const res = await post([op]).catch(() => null);
    if (!res?.ok) return;
    const { results } = (await res.json()) as { results: { id: string; status: string; message?: string }[] };
    if (results[0]) await settle(op, results[0]);
  }
}

export type SubmitOutcome = { state: "sent" | "refused"; message: string } | { state: "kept"; auth: boolean };

/**
 * Enregistre une saisie : d'abord dans la file de l'appareil, puis au serveur si le réseau répond.
 * Le même identifiant sert à chaque essai, donc une coupure au mauvais moment ne crée jamais de doublon.
 */
export async function submitForm(o: { owner: string; form: string; fields: Record<string, string>; label: string; later?: boolean }): Promise<SubmitOutcome> {
  const id = crypto.randomUUID();
  await queueAdd({ id, owner: o.owner, kind: "form", at: new Date().toISOString(), payload: { form: o.form, fields: o.fields }, label: o.label, ...(o.later ? { later: true } : {}) });
  void navigator.storage?.persist?.().catch(() => {});
  if (!navigator.onLine || o.later) return { state: "kept", auth: false };
  let r = await flush(o.owner);
  // Un envoi déjà en cours a pu partir sans cette saisie.
  if (r.ok && (await queueHas(id))) r = await flush(o.owner);
  const a = answers.get(id);
  answers.delete(id);
  if (!a) return { state: "kept", auth: !r.ok && r.reason === "auth" };
  if (a.status === "rejected") {
    await rejectedRemove(id); // le motif s'affiche dans le formulaire, avec la saisie encore à l'écran
    return { state: "refused", message: a.message ?? "Refusé" };
  }
  return { state: "sent", message: a.message ?? "Enregistré" };
}

/** Fichier joint à un formulaire : au-delà, l'hébergeur refuse l'envoi. */
export const FILES_MAX = 4_200_000;
/** Dernier essai : le même numéro ne crée jamais deux fois la même chose, même si une réponse s'est perdue. */
async function sendNow(op: QueuedOp): Promise<Answer | null> {
  const res = await (op.kind === "action" && hasFiles(op) ? postFiles(op) : post([op], AbortSignal.timeout(TIMEOUT))).catch(() => null);
  if (res?.status === 401) return { status: "auth" };
  if (!res?.ok) return null;
  const body = await res.json();
  return hasFiles(op) ? body : (body.results[0] ?? null);
}

export type ActOutcome = { state: "sent"; message: string; go?: string } | { state: "refused"; message: string } | { state: "conflict"; op: ActionOp } | { state: "kept"; auth: boolean };
/**
 * Enregistre une action de l'application : dans la file de l'appareil, puis au serveur si le réseau répond.
 * Elle part tout de suite, sans attendre les photos en cours d'envoi, sauf si d'autres saisies doivent passer avant elle.
 */
export async function submitAction(o: Omit<ActionOp, "id" | "kind" | "at"> & { id?: string }): Promise<ActOutcome> {
  const op: ActionOp = { ...o, id: o.id ?? crypto.randomUUID(), kind: "action", at: new Date().toISOString() };
  const files = o.payload.fields?.reduce((n, [, v]) => n + (typeof v === "string" ? 0 : v.size), 0) ?? 0;
  if (files > FILES_MAX) return { state: "refused", message: "Fichiers trop lourds (4 Mo au plus). Ajoutez-les plutôt dans Documents, avec du réseau." };
  return submit(op);
}
/** Début ou fin de pointage : l'heure de l'appui compte, pas celle de l'envoi. */
export function submitClock(owner: string, way: "clock_in" | "clock_out", fd: FormData) {
  const text = (k: string) => String(fd.get(k) ?? "").trim() || null;
  const n = (k: string) => (text(k) === null ? null : Number(text(k)));
  const base = { id: crypto.randomUUID(), owner, at: new Date().toISOString() };
  return submit(way === "clock_in"
    ? { ...base, kind: way, label: "Début de pointage", payload: { siteId: text("siteId") ?? "", latitude: n("latitude"), longitude: n("longitude"), note: text("note") } }
    : { ...base, kind: way, label: "Fin de pointage", payload: { breakMinutes: n("breakMinutes") ?? 0, note: text("note") } });
}

async function submit(op: ActionOp | Extract<QueuedOp, { kind: "clock_in" | "clock_out" }>): Promise<ActOutcome> {
  const before = (await queueAll()).some((q) => q.owner === op.owner && !["photo", "audio", "original"].includes(q.kind) && !("later" in q && q.later) && !("conflict" in q && q.conflict));
  await queueAdd(op);
  void navigator.storage?.persist?.().catch(() => {});
  if (!navigator.onLine) return { state: "kept", auth: false };
  if (before) {
    const r = await flush(op.owner);
    if (r.ok && (await queueHas(op.id))) await flush(op.owner);
  } else {
    const a = await sendNow(op);
    if (a?.status === "auth") return { state: "kept", auth: true };
    if (a) await settle(op, a);
  }
  const a = answers.get(op.id);
  answers.delete(op.id);
  if (a?.status === "applied") return { state: "sent", message: a.message ?? "Enregistré", go: a.go };
  if (a?.status === "conflict" && op.kind === "action") return { state: "conflict", op: { ...op, conflict: a.conflict } };
  if (a?.status === "rejected") {
    await rejectedRemove(op.id); // le motif s'affiche sur place, avec la saisie encore à l'écran
    return { state: "refused", message: a.message ?? "Refusé" };
  }
  return { state: "kept", auth: false };
}

/** Choix de la personne après un conflit : sa version s'impose, sauf pour les champs où elle garde celle du collègue. */
export async function resolveConflict(op: ActionOp, theirs: string[] = []) {
  const { fields, base } = op.payload;
  const swap = new Set(theirs);
  // Un champ remis à sa valeur de départ ne compte plus comme changé : le serveur garde alors la valeur actuelle.
  const next = swap.size ? [...(fields ?? []).filter(([k]) => !swap.has(k)), ...(base ?? []).filter(([k, v]) => swap.has(k) && v)] : fields;
  await queueAdd({ ...op, conflict: undefined, payload: { ...op.payload, fields: next, force: true } });
  await flush(op.owner);
}

/** Geste (glisser une tâche, ranger des photos) ou formulaire fait à la main : même garantie, sans réseau aussi. */
export async function act(name: string, what: { args: unknown[] } | { fields: FormData }, label: string, id?: string): Promise<{ ok?: string; error?: string; kept?: boolean }> {
  const owner = currentOwner();
  if (!owner) return { error: "Page à recharger avant de continuer." };
  try {
    const r = await submitAction({ id, owner, label, payload: { name, ...("args" in what ? what : { fields: [...what.fields] }), seen: seenAt() ?? undefined, page: location.pathname } });
    if (r.state === "sent") return { ok: r.message };
    if (r.state === "kept") return { ok: r.auth ? "Gardé sur cet appareil. Reconnectez-vous pour l'envoyer." : KEPT, kept: true };
    return { error: r.state === "refused" ? r.message : (r.op.conflict?.message ?? "Modifié entre-temps") };
  } catch {
    return { error: "Cet appareil ne peut pas garder la saisie. Réessayez avec du réseau." };
  }
}
/** Une saisie vient d'être enregistrée par le serveur : la page gardée sur l'appareil n'est plus à jour. */
export const SENT_EVENT = "btp:sent";
export const KEPT = "Gardé sur cet appareil. Envoi au retour du réseau.";
export type { FormValue };

async function settle(op: QueuedOp, r: Answer) {
  if (r.status === "retry") return false;
  if (r.status === "conflict" && op.kind === "action") {
    answers.set(op.id, r);
    await queueAdd({ ...op, conflict: r.conflict ?? { who: null, at: null, message: r.message ?? "Modifié entre-temps", fields: [] } });
    return false;
  }
  // La version légère est arrivée : l'original prend sa place dans la file, sous un numéro fixe.
  if (op.kind === "photo" && op.payload.original && r.documentId) await queueAdd({ id: `${op.id}-o`, owner: op.owner, kind: "original", at: op.at, payload: { documentId: r.documentId, siteId: op.payload.siteId, original: op.payload.original }, label: op.label });
  if (["form", "action", "clock_in", "clock_out"].includes(op.kind)) answers.set(op.id, r);
  if (r.status === "applied" && typeof window !== "undefined") window.dispatchEvent(new Event(SENT_EVENT));
  if (r.status === "rejected") await rejectedAdd({ id: op.id, owner: op.owner, label: op.label, message: r.message ?? "Refusé", at: op.at, ...(op.kind === "action" && op.payload.fields ? { redo: { page: op.payload.page, name: op.payload.name, fields: op.payload.fields.filter((f): f is [string, string] => typeof f[1] === "string") } } : {}) });
  await queueRemove(op.id);
  return true;
}

async function doFlush(owner: string): Promise<SyncOutcome> {
  if (typeof navigator !== "undefined" && !navigator.onLine) return { ok: false, reason: "offline" };
  const mine = (await queueAll()).filter((o) => o.owner === owner);
  let sent = 0;
  // Un envoi que le serveur ne peut pas prendre maintenant ne retient pas les suivants.
  let failed = false;
  try {
    const ready = mine.filter((o) => o.kind !== "photo" && o.kind !== "audio" && o.kind !== "original" && !(o.kind === "form" && o.later) && !(o.kind === "action" && o.conflict));
    // Dans l'ordre des saisies : un lot s'arrête devant une action avec fichiers, qui part seule.
    const refs = (o: QueuedOp) => (o.kind === "action" ? (o.payload.fields ?? []).flatMap(([, v]) => (typeof v === "string" && v.startsWith("local:") ? [v.slice(6)] : [])) : []);
    while (ready.length) {
      // Fiche créée sans réseau et pas encore enregistrée : ce qui en dépend attend son tour.
      if (refs(ready[0]).length) {
        const waiting = await Promise.all(refs(ready[0]).map(queueHas));
        if (waiting.some(Boolean)) {
          ready.shift();
          continue;
        }
      }
      if (hasFiles(ready[0])) {
        const op = ready.shift() as ActionOp;
        const res = await postFiles(op);
        if (res.status === 401) return { ok: false, reason: "auth" };
        if (res.status === 413) await settle(op, { status: "rejected", message: "Fichiers trop lourds pour être envoyés (4 Mo au plus)" });
        else if (!res.ok) failed = true;
        else if (await settle(op, await res.json())) sent++;
        continue;
      }
      const stop = ready.findIndex((o, i) => hasFiles(o) || (i > 0 && refs(o).length > 0));
      const ops = ready.splice(0, Math.min(stop < 0 ? ready.length : stop, 20));
      const res = await post(ops, AbortSignal.timeout(BATCH_TIMEOUT));
      if (res.status === 401) return { ok: false, reason: "auth" };
      if (!res.ok) return { ok: false, reason: "error" };
      const { results } = (await res.json()) as { results: (Answer & { id: string })[] };
      for (const r of results) {
        const op = ops.find((o) => o.id === r.id);
        if (op && (await settle(op, r))) sent++;
      }
    }
    for (let i = 0; ; i++) {
      // Une photo prise pendant cet envoi part à la suite, sans attendre le prochain essai.
      if (i === mine.length) mine.push(...(await queueAll()).filter((o) => o.owner === owner && (o.kind === "photo" || o.kind === "audio") && !mine.some((m) => m.id === o.id)));
      const op = mine[i];
      if (!op) break;
      if (op.kind !== "photo" && op.kind !== "audio") continue;
      const fd = new FormData();
      fd.set("id", op.id);
      if (op.kind === "audio") {
        fd.set("captureId", op.payload.captureId);
        // Un enregistrement illisible ne bloque pas les suivants.
        const wav = await toWav(op.payload.file).catch(() => null);
        if (!wav) { await settle(op, { status: "rejected", message: "Enregistrement illisible sur cet appareil" }); continue; }
        fd.set("file", wav);
        const res = await fetch("/api/sync/audio", { method: "POST", credentials: "same-origin", body: fd });
        if (res.status === 401) return { ok: false, reason: "auth" };
        if (!res.ok) { failed = true; continue; }
        if (await settle(op, await res.json())) sent++;
        continue;
      }
      let { file, name, original } = op.payload;
      // Photo gardée par une ancienne version, trop lourde pour l'hébergeur : elle part en deux temps comme les autres.
      if (!original && file.size > LIGHT_MAX) {
        const l = await lighten(new File([file], name, { type: file.type })).catch(() => null);
        if (l?.original) {
          ({ file, name, original } = l);
          await queueAdd({ ...op, payload: { ...op.payload, file, name, original } });
          op.payload = { ...op.payload, file, name, original };
        }
      }
      if (op.payload.captureId) fd.set("captureId", op.payload.captureId);
      fd.set("siteId", op.payload.siteId);
      if (op.payload.zoneId) fd.set("zoneId", op.payload.zoneId);
      if (op.payload.description) fd.set("description", op.payload.description);
      if (original) fd.set("original", JSON.stringify({ video: original.video, size: original.size, width: original.width, height: original.height, durationS: original.durationS, takenAt: original.takenAt }));
      fd.set("file", file, name);
      const res = await fetch("/api/sync/photo", { method: "POST", credentials: "same-origin", body: fd });
      if (res.status === 401) return { ok: false, reason: "auth" };
      if (res.status === 413) { await settle(op, { status: "rejected", message: "Fichier trop lourd pour être envoyé (4 Mo). Déposez-le dans Documents." }); continue; }
      if (!res.ok) { failed = true; continue; }
      if (await settle(op, await res.json())) sent++;
    }
    return failed ? { ok: false, reason: "error" } : { ok: true, sent };
  } catch {
    return { ok: false, reason: "offline" };
  }
}
