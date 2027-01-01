import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { aiConversations, aiMessages, automationRuns } from "../db/schema";
import { requirePerm, type Ctx } from "../permissions";
import { AppError, notFound } from "../lib/errors";
import { record } from "../events/record";
import { mutate, parse, zId } from "../services/_base";
import { deleteDraftInvoice } from "../services/billing";
import { fileDocument } from "../services/event-tools";
import { restoreDates } from "../services/planning";
import { deleteSite } from "../services/sites";
import { setPurchaseOrderStatus } from "../services/stock";
import { deleteMessage } from "../services/messaging";
import { deleteTask, setTaskStatus } from "../services/tasks";
import { deleteTimeEntry } from "../services/time";

/** Délai pendant lequel une action faite par l'assistant se défait en un geste. Ensuite, on corrige dans le module. */
const WINDOW_MS = 10 * 60_000;

type Undo = (ctx: Ctx, result: Record<string, unknown>) => Promise<unknown>;
const removeMessage: Undo = (ctx, r) => deleteMessage(ctx, String(r.messageId));
/** Seules les actions réellement réversibles ont un bouton Annuler. Chaque retour passe par les services, donc par les droits. */
const UNDO: Record<string, Undo> = {
  send_direct_message: removeMessage,
  send_site_message: removeMessage,
  create_task: (ctx, r) => deleteTask(ctx, String(r.id)),
  set_task_status: (ctx, r) => setTaskStatus(ctx, String(r.id), { status: r.previousStatus as "todo", blockedReason: r.previousReason as string | null }),
  record_time: (ctx, r) => deleteTimeEntry(ctx, String(r.id)),
  create_purchase_order: (ctx, r) => setPurchaseOrderStatus(ctx, String(r.id), "cancelled"),
  prepare_restock: (ctx, r) => setPurchaseOrderStatus(ctx, String(r.id), "cancelled"),
  create_invoice_from_quote: (ctx, r) => deleteDraftInvoice(ctx, String(r.id)),
  create_site_from_quote: (ctx, r) => {
    if (r.created !== true) throw new AppError("Ce chantier existait déjà : rien à défaire", "conflict");
    return deleteSite(ctx, String((r.site as { id: string }).id));
  },
  file_document: (ctx, r) => fileDocument(ctx, { documentId: String(r.documentId), ...(r.previous as { siteId: string | null; folderId: string | null }) }),
  apply_replan: (ctx, r) => restoreDates(ctx, (r.changes as { id: string; from: { startDate: string | null; dueDate: string | null }; startDate: string; dueDate: string }[]).map((c) => ({ id: c.id, startDate: c.from.startDate, dueDate: c.from.dueDate, skippedDays: [], placed: { startDate: c.startDate, dueDate: c.dueDate } }))),
};
export const canUndo = (tool: string) => tool in UNDO;

/** Annule une action à partir de ce que le serveur a enregistré, jamais à partir de données envoyées par le navigateur. */
export async function undoAction(ctx: Ctx, conversationId: string, callId: string) {
  // Sous verrou : un double appui ne défait qu'une fois.
  const setStatus = (from: string, to: string) =>
    mutate(ctx, async (tx) => {
      const rows = await tx
        .select({ m: aiMessages })
        .from(aiMessages)
        .innerJoin(aiConversations, eq(aiConversations.id, aiMessages.conversationId))
        .where(and(eq(aiConversations.id, conversationId), eq(aiConversations.userId, ctx.userId), eq(aiMessages.role, "assistant")))
        .orderBy(desc(aiMessages.createdAt))
        .limit(20)
        .for("update", { of: aiMessages });
      const msg = rows.find((r) => r.m.toolCalls?.some((c) => c.id === callId))?.m;
      const call = msg?.toolCalls?.find((c) => c.id === callId);
      if (!msg || !call || !canUndo(call.name)) throw notFound("Action");
      if (call.status !== from) throw new AppError("Action déjà annulée", "conflict");
      if (Date.now() - msg.createdAt.getTime() > WINDOW_MS) throw new AppError("Trop tard pour annuler ici : corrigez dans le module concerné", "conflict");
      await tx.update(aiMessages).set({ toolCalls: msg.toolCalls!.map((c) => (c.id === callId ? { ...c, status: to } : c)) }).where(eq(aiMessages.id, msg.id));
      return call;
    });
  const call = await setStatus("executed", "undone");
  try {
    await UNDO[call.name](ctx, call.result as Record<string, unknown>);
  } catch (e) {
    await setStatus("undone", "executed").catch(() => {});
    throw e;
  }
}

/** Une automatisation se défait pendant sept jours, tant que personne n'a retouché ce qu'elle a fait. */
const RUN_WINDOW_MS = 7 * 86_400_000;
export const runUndoable = (r: { createdAt: Date; actions: { tool: string; undoneAt?: string }[] }) => Date.now() - r.createdAt.getTime() < RUN_WINDOW_MS && r.actions.some((a) => canUndo(a.tool) && !a.undoneAt);

/** Défait les actions d'une exécution, de la dernière à la première, avec les droits de la personne qui le demande. */
export async function undoRun(ctx: Ctx, runId: string) {
  requirePerm(ctx, "automations.write");
  const id = parse(zId, runId);
  let undone = 0;
  for (;;) {
    // Réservée sous verrou avant d'agir : un double appui ne défait qu'une fois.
    const next = await mutate(ctx, async (tx) => {
      const [run] = await tx.select().from(automationRuns).where(eq(automationRuns.id, id)).for("update");
      if (!run) throw notFound("Exécution");
      if (["running", "waiting", "waiting_approval"].includes(run.status)) throw new AppError("Cette automatisation n'est pas terminée", "conflict");
      if (Date.now() - run.createdAt.getTime() > RUN_WINDOW_MS) throw new AppError("Trop tard pour défaire ici : corrigez dans le module concerné", "conflict");
      const k = run.actions.findLastIndex((a) => canUndo(a.tool) && !a.undoneAt);
      if (k < 0) return null;
      await tx.update(automationRuns).set({ actions: run.actions.map((a, i) => (i === k ? { ...a, undoneAt: new Date().toISOString(), undoneBy: ctx.userId } : a)) }).where(eq(automationRuns.id, id));
      return { k, action: run.actions[k], automationId: run.automationId };
    });
    if (!next) break;
    try {
      await UNDO[next.action.tool](ctx, next.action.result as Record<string, unknown>);
    } catch (e) {
      await mutate(ctx, async (tx) => {
        const [run] = await tx.select().from(automationRuns).where(eq(automationRuns.id, id)).for("update");
        await tx.update(automationRuns).set({ actions: run.actions.map((a, i) => (i === next.k ? { ...a, undoneAt: undefined, undoneBy: undefined } : a)) }).where(eq(automationRuns.id, id));
      });
      throw e;
    }
    undone++;
    await mutate(ctx, (tx) => record(tx, ctx, { type: "automation.run_undone", entityType: "automation", entityId: next.automationId, payload: { runId: id, tool: next.action.tool } }));
  }
  if (!undone) throw new AppError("Rien à défaire", "conflict");
  return undone;
}
