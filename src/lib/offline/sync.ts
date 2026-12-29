import { toWav } from "../wav";
import { LIGHT_MAX, lighten } from "../photo";
import { sendOriginals } from "./originals";
import { kvGet, kvSet, queueAdd, queueAll, queueHas, queueRemove, rejectedAdd, rejectedRemove, type QueuedOp } from "./store";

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
const answers = new Map<string, { status: string; message?: string }>();
/** Au-delà, le réseau est considéré comme trop faible : la saisie reste dans la file et sera renvoyée. */
const TIMEOUT = 15_000;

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

const wire = ({ id, kind, at, payload }: QueuedOp) => ({ id, kind, at, payload });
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

async function settle(op: QueuedOp, r: { status: string; message?: string; documentId?: string }) {
  if (r.status === "retry") return false;
  // La version légère est arrivée : l'original prend sa place dans la file, sous un numéro fixe.
  if (op.kind === "photo" && op.payload.original && r.documentId) await queueAdd({ id: `${op.id}-o`, owner: op.owner, kind: "original", at: op.at, payload: { documentId: r.documentId, siteId: op.payload.siteId, original: op.payload.original }, label: op.label });
  if (op.kind === "form") answers.set(op.id, r);
  if (r.status === "rejected") await rejectedAdd({ id: op.id, owner: op.owner, label: op.label, message: r.message ?? "Refusé", at: op.at });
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
    const ops = mine.filter((o) => o.kind !== "photo" && o.kind !== "audio" && o.kind !== "original" && !(o.kind === "form" && o.later)).slice(0, 50);
    if (ops.length) {
      const res = await post(ops, AbortSignal.timeout(TIMEOUT));
      if (res.status === 401) return { ok: false, reason: "auth" };
      if (!res.ok) return { ok: false, reason: "error" };
      const { results } = (await res.json()) as { results: { id: string; status: string; message?: string }[] };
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
