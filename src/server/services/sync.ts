import "server-only";
import { setPhotoZone } from "./quality";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { withTenant } from "../db";
import { syncMutations, TASK_STATUSES } from "../db/schema";
import { AppError } from "../lib/errors";
import { can, type Ctx } from "../permissions";
import { parse, today, zId } from "./_base";
import { listSites } from "./sites";
import { listTasks, setTaskStatus } from "./tasks";
import { clockIn, clockOut, currentEntry } from "./time";
import { ensureSiteChannel, postMessage } from "./messaging";
import { listDocuments, mediaInfo, uploadDocument } from "./documents";
import { applyForm } from "./offline-ops";
import { actionPayload, replayAction, type Conflict } from "./offline-replay";
import { addCaptureText, attachToCapture } from "./captures";
import { SpeechDown, SpeechSilent, transcribe } from "../ai/speech";

/**
 * Synchronisation du mobile hors ligne. Le téléphone garde un instantané de la journée et une file
 * d'opérations ; chaque opération est rejouée ici via les services métier (mêmes permissions, mêmes
 * validations) et n'est exécutée qu'une fois grâce à son identifiant client.
 */

const addDays = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

/** Données terrain mises en cache sur le téléphone : uniquement ce que l'utilisateur a le droit de voir. */
const OFFLINE_KINDS = new Set(["plan", "file", "contract", "report"]);
const OFFLINE_MAX_BYTES = 20_000_000;

export async function fieldSnapshot(ctx: Ctx) {
  const [sites, tasks, entry, docs] = await Promise.all([
    can(ctx, "sites.read") ? listSites(ctx) : [],
    can(ctx, "tasks.read") ? listTasks(ctx, { mine: !!ctx.workerId, from: addDays(-1), to: addDays(14) }) : [],
    currentEntry(ctx),
    can(ctx, "documents.read") ? listDocuments(ctx, { limit: 300 }) : [],
  ]);
  const activeSites = sites.filter((s) => ["planned", "in_progress", "paused", "delayed"].includes(s.status));
  const activeIds = new Set(activeSites.map((s) => s.id));
  return {
    at: new Date().toISOString(),
    owner: `${ctx.userId}:${ctx.companyId}`,
    day: today(),
    user: { name: ctx.userName, company: ctx.companyName, canClock: !!ctx.workerId && can(ctx, "time.write"), canMessage: can(ctx, "messaging.write"), canPhoto: can(ctx, "documents.write") },
    sites: activeSites.map((s) => ({ id: s.id, name: s.name, address: s.address ?? null })),
    // Plans et documents consultables hors ligne (téléchargés à la demande, jamais automatiquement).
    documents: docs
      .filter((d) => d.siteId && activeIds.has(d.siteId) && OFFLINE_KINDS.has(d.kind) && d.sizeBytes <= OFFLINE_MAX_BYTES)
      .slice(0, 60)
      .map((d) => ({ id: d.id, siteId: d.siteId!, name: d.name, kind: d.kind, mimeType: d.mimeType, sizeBytes: d.sizeBytes })),
    tasks: tasks
      .filter((t) => !["validated", "cancelled"].includes(t.status))
      .slice(0, 100)
      .map((t) => ({ id: t.id, title: t.title, siteId: t.siteId, status: t.status, startDate: t.startDate, dueDate: t.dueDate })),
    openEntry: entry ? { siteId: entry.entry.siteId, siteName: entry.siteName, startedAt: entry.entry.startedAt.toISOString() } : null,
  };
}

const at = z.iso.datetime({ offset: true });
const opSchema = z.discriminatedUnion("kind", [
  z.object({ id: z.string().min(8).max(80), kind: z.literal("clock_in"), at, payload: z.object({ siteId: zId, latitude: z.number().nullish(), longitude: z.number().nullish(), note: z.string().max(500).nullish() }) }),
  z.object({ id: z.string().min(8).max(80), kind: z.literal("clock_out"), at, payload: z.object({ breakMinutes: z.number().int().min(0).max(600).default(0), note: z.string().max(500).nullish() }) }),
  z.object({ id: z.string().min(8).max(80), kind: z.literal("message"), at, payload: z.object({ siteId: zId, body: z.string().trim().min(1).max(4000) }) }),
  z.object({ id: z.string().min(8).max(80), kind: z.literal("task_status"), at, payload: z.object({ taskId: zId, status: z.enum(TASK_STATUSES), blockedReason: z.string().max(1000).nullish() }) }),
  // Formulaires des autres pages : les champs sont contrôlés par le service appelé (offline-ops.ts).
  z.object({ id: z.string().min(8).max(80), kind: z.literal("form"), at, payload: z.object({ form: z.string().max(60), fields: z.record(z.string().max(60), z.string().max(100_000)) }) }),
  z.object({ id: z.string().min(8).max(80), kind: z.literal("action"), at, payload: actionPayload }),
]);
export const syncBatch = z.object({ ops: z.array(opSchema).min(1).max(50) });
export type SyncOp = z.infer<typeof opSchema>;
export interface OpResult {
  id: string;
  /** `conflict` : rien n'est enregistré, la personne choisit entre sa version et celle d'un collègue. */
  status: "applied" | "rejected" | "retry" | "conflict";
  message?: string;
  conflict?: Conflict;
  /** Page de la fiche créée. */
  go?: string;
  /** Fiche créée par une photo : son original suit. */
  documentId?: string;
}

/** Plus long que la durée maximale d'une requête. */
const STUCK_MS = 10 * 60_000;

/**
 * Exécution idempotente : la ligne « processing » est posée d'abord (index unique), de sorte qu'un envoi
 * en double, même simultané, ne passe jamais deux fois. Une erreur technique libère la ligne pour un nouvel essai.
 */
type Done = string | { message: string; documentId?: string; go?: string } | { conflict: Conflict };
async function once(ctx: Ctx, id: string, kind: string, fn: () => Promise<Done>): Promise<OpResult> {
  const inserted = await withTenant(ctx.companyId, (tx) =>
    tx.insert(syncMutations).values({ companyId: ctx.companyId, userId: ctx.userId, clientMutationId: id, kind, status: "processing" }).onConflictDoNothing().returning({ id: syncMutations.id }),
  );
  if (!inserted.length) {
    const [prev] = await withTenant(ctx.companyId, (tx) => tx.select().from(syncMutations).where(and(eq(syncMutations.companyId, ctx.companyId), eq(syncMutations.clientMutationId, id))));
    if (!prev || prev.userId !== ctx.userId) return { id, status: "retry" };
    // Arrêt du serveur en plein travail : on ne sait pas si l'action est passée, donc on ne la refait pas en silence.
    if (prev.status === "processing") return Date.now() - prev.createdAt.getTime() > STUCK_MS ? { id, status: "rejected", message: "Envoi interrompu. Vérifiez si c'est enregistré avant de recommencer" } : { id, status: "retry" };
    return { id, status: prev.status as "applied" | "rejected", message: (prev.result.message as string) ?? undefined, documentId: (prev.result.documentId as string) ?? undefined, go: (prev.result.go as string) ?? undefined };
  }
  const rowId = inserted[0].id;
  try {
    const r = await fn();
    if (typeof r !== "string" && "conflict" in r) {
      // Rien n'a été fait : le même envoi pourra repasser avec le choix de la personne.
      await withTenant(ctx.companyId, (tx) => tx.delete(syncMutations).where(eq(syncMutations.id, rowId)));
      return { id, status: "conflict", message: r.conflict.message, conflict: r.conflict };
    }
    const result = typeof r === "string" ? { message: r } : r;
    await withTenant(ctx.companyId, (tx) => tx.update(syncMutations).set({ status: "applied", result }).where(eq(syncMutations.id, rowId)));
    return { id, status: "applied", ...result };
  } catch (e) {
    if (e instanceof AppError) {
      await withTenant(ctx.companyId, (tx) => tx.update(syncMutations).set({ status: "rejected", result: { message: e.message } }).where(eq(syncMutations.id, rowId)));
      return { id, status: "rejected", message: e.message };
    }
    await withTenant(ctx.companyId, (tx) => tx.delete(syncMutations).where(eq(syncMutations.id, rowId)));
    console.error(e);
    return { id, status: "retry" };
  }
}

/** Rejoue la file dans l'ordre où elle a été saisie sur le téléphone. */
export async function applyOps(ctx: Ctx, input: unknown): Promise<OpResult[]> {
  const { ops } = parse(syncBatch, input);
  const out: OpResult[] = [];
  for (const op of [...ops].sort((a, b) => a.at.localeCompare(b.at))) {
    out.push(
      await once(ctx, op.id, op.kind === "form" ? op.payload.form : op.kind === "action" ? op.payload.name : op.kind, async () => {
        switch (op.kind) {
          case "clock_in":
            await clockIn(ctx, { ...op.payload, at: op.at });
            return "Pointage démarré";
          case "clock_out":
            await clockOut(ctx, { ...op.payload, at: op.at });
            return "Pointage terminé";
          case "message": {
            const ch = await ensureSiteChannel(ctx, op.payload.siteId, "site");
            await postMessage(ctx, { channelId: ch.id, body: op.payload.body, clientMutationId: op.id });
            return "Message envoyé";
          }
          case "task_status":
            await setTaskStatus(ctx, op.payload.taskId, { status: op.payload.status, blockedReason: op.payload.blockedReason });
            return "Tâche mise à jour";
          case "form":
            return applyForm(ctx, op.payload.form, op.payload.fields);
          case "action":
            return replayAction(ctx, op.payload, op.at);
        }
      }),
    );
  }
  return out;
}

/** Action accompagnée de fichiers (justificatif, pièce jointe) : envoyée seule, même garantie d'exécution unique. */
export async function applyActionFiles(ctx: Ctx, op: unknown, files: [string, File][]): Promise<OpResult> {
  const o = parse(z.object({ id: z.string().min(8).max(80), at, payload: actionPayload }), op);
  return once(ctx, o.id, o.payload.name, () => replayAction(ctx, o.payload, o.at, files));
}

/**
 * Enregistrement fait sur le chantier : transcrit, ajouté au texte de la fiche, puis oublié. Le son n'est jamais gardé par le serveur.
 * Transcription en panne : l'enregistrement reste sur le téléphone et repart plus tard.
 */
export async function applyAudio(ctx: Ctx, id: string, captureId: string, audio: File) {
  const cmid = parse(z.string().min(8).max(80), id);
  return once(ctx, cmid, "audio", async () => {
    const text = await transcribe(ctx, audio).catch((e) => {
      if (e instanceof SpeechDown || (e instanceof AppError && e.code === "limit" && audio.size <= 4_000_000)) throw new Error(e.message);
      if (e instanceof SpeechSilent) return "";
      throw e;
    });
    if (text) await addCaptureText(ctx, captureId, text);
    return text ? "Voix transcrite" : "Rien d'audible dans cet enregistrement";
  });
}

/** Photo prise hors ligne : envoyée à part (multipart), même garantie d'exécution unique. */
export async function applyPhoto(ctx: Ctx, id: string, siteId: string, description: string | null, file: { name: string; bytes: Uint8Array }, zoneId: string | null = null, captureId: string | null = null, original: unknown = null) {
  const cmid = parse(z.string().min(8).max(80), id);
  // Version légère d'une photo ou d'une vidéo : la fiche existe tout de suite, l'original arrive ensuite (media.ts).
  const o = original ? parse(mediaInfo, original) : null;
  return once(ctx, cmid, "photo", async () => {
    const image = /^(jpe?g|png|webp|heic|heif)$/i.test(file.name.split(".").pop() ?? "") || !captureId;
    const doc = await uploadDocument(ctx, { siteId, ...(o?.video ? { kind: "video" } : image ? { kind: "photo" } : {}), description }, file, { media: o ? { ...o, pending: true } : undefined });
    // Fichier d'un « Montrer et dire » : si la fiche a disparu entre-temps, il reste dans le chantier.
    if (captureId) await attachToCapture(ctx, captureId, doc.id).catch((e) => { if (!(e instanceof AppError)) throw e; });
    const added = (message: string) => ({ message, documentId: doc.id });
    if (!zoneId || !["photo", "video"].includes(doc.kind)) return added(o?.video ? "Vidéo ajoutée" : image ? "Photo ajoutée" : "Fichier ajouté");
    // La photo compte plus que son rangement : un endroit supprimé entre-temps ne la fait pas perdre.
    return setPhotoZone(ctx, { siteId, photoIds: [doc.id], zoneId }).then(() => added(o?.video ? "Vidéo ajoutée" : "Photo ajoutée"), () => added("Ajoutée au chantier, l'endroit n'existe plus"));
  });
}
