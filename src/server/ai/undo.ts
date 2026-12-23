import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { aiConversations, aiMessages } from "../db/schema";
import type { Ctx } from "../permissions";
import { AppError, notFound } from "../lib/errors";
import { mutate } from "../services/_base";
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
