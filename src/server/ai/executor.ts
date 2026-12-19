import "server-only";
import { and, eq } from "drizzle-orm";
import { aiPendingActions } from "../db/schema";
import { can, type Ctx } from "../permissions";
import { PERMISSIONS } from "../permissions/catalog";
import { AppError, forbidden, notFound } from "../lib/errors";
import { mutate, read } from "../services/_base";
import { record } from "../events/record";
import { TOOL_MAP } from "./tools";

export type ExecMode = "chat" | "background";
export type ExecResult =
  | { status: "executed"; tool: string; result: unknown }
  | { status: "pending_approval"; tool: string; pendingActionId: string; summary: string }
  | { status: "proposed"; tool: string; summary: string }
  | { status: "error"; tool: string; error: string };

/**
 * Niveau d'autonomie effectif pour une action d'écriture.
 * - chat : la demande explicite de l'utilisateur vaut validation (défaut 3), réglable via autonomy.chat.
 * - background (agents, automatisations) : réglage par module, défaut 2 (validation requise).
 * Les actions "sensitive" (suppression, émission de facture, paiement, envoi) exigent toujours une confirmation.
 */
export function autonomyFor(ctx: Ctx, toolName: string, mode: ExecMode): 1 | 2 | 3 {
  const t = TOOL_MAP.get(toolName);
  if (!t || t.kind === "read") return 3;
  if (t.kind === "sensitive") return 2;
  const a = ctx.settings.autonomy ?? {};
  if (mode === "chat") return a.chat ?? 3;
  const module = t.permission ? PERMISSIONS[t.permission].module : "ai";
  return a[module] ?? 2;
}

/** Exécution contrôlée d'un outil : validation, permissions identiques à l'utilisateur représenté, autonomie, audit. */
export async function executeTool(ctx: Ctx, name: string, rawInput: unknown, opts: { mode: ExecMode; conversationId?: string; force?: boolean; requireApproval?: boolean; meta?: Record<string, unknown> }): Promise<ExecResult> {
  const t = TOOL_MAP.get(name);
  if (!t) return { status: "error", tool: name, error: `Outil inconnu : ${name}` };
  if (t.permission && !can(ctx, t.permission)) return { status: "error", tool: name, error: `Permission manquante : ${PERMISSIONS[t.permission].label}` };
  const parsed = t.input.safeParse(rawInput ?? {});
  if (!parsed.success) return { status: "error", tool: name, error: "Paramètres invalides : " + parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join(" ; ") };
  const input = parsed.data as Record<string, unknown>;
  const aiCtx: Ctx = { ...ctx, actor: ctx.actor === "system" ? "system" : "ai", agent: t.agent };

  const level = opts.force ? 3 : opts.requireApproval && t.kind !== "read" ? 2 : autonomyFor(ctx, name, opts.mode);
  const summary = t.summarize ? t.summarize(input as never) : name;
  if (level === 1) return { status: "proposed", tool: name, summary };
  if (level === 2) {
    const pa = await mutate(ctx, async (tx) => {
      const [row] = await tx
        .insert(aiPendingActions)
        .values({ companyId: ctx.companyId, userId: ctx.userId, conversationId: opts.conversationId, agent: t.agent, tool: name, input: { ...input, ...(opts.meta ? { _meta: opts.meta } : {}) }, summary })
        .returning();
      await record(tx, aiCtx, { type: "ai.action_proposed", entityType: "ai_pending_action", entityId: row.id, payload: { tool: name, summary } });
      return row;
    });
    return { status: "pending_approval", tool: name, pendingActionId: pa.id, summary };
  }
  try {
    const result = await t.run(aiCtx, input);
    return { status: "executed", tool: name, result };
  } catch (e) {
    return { status: "error", tool: name, error: e instanceof AppError ? e.message : "Erreur technique lors de l'exécution" };
  }
}

export async function listPendingActions(ctx: Ctx) {
  return read(ctx, (tx) => tx.select().from(aiPendingActions).where(and(eq(aiPendingActions.userId, ctx.userId), eq(aiPendingActions.status, "pending"))));
}

/** Validation humaine d'une action préparée par l'IA. */
export async function decidePendingAction(ctx: Ctx, id: string, approve: boolean) {
  const [pa] = await read(ctx, (tx) => tx.select().from(aiPendingActions).where(eq(aiPendingActions.id, id)));
  if (!pa) throw notFound("Action");
  if (pa.userId !== ctx.userId) throw forbidden("Cette action attend la validation d'une autre personne");
  if (pa.status !== "pending") throw new AppError("Action déjà traitée", "conflict");
  // Verrou optimiste : une seule décision possible (double clic, deux onglets).
  const claimed = await mutate(ctx, (tx) =>
    tx
      .update(aiPendingActions)
      .set({ status: approve ? "approved" : "rejected", decidedAt: new Date() })
      .where(and(eq(aiPendingActions.id, id), eq(aiPendingActions.status, "pending")))
      .returning(),
  );
  if (!claimed.length) throw new AppError("Action déjà traitée", "conflict");
  if (!approve) {
    await mutate(ctx, (tx) => record(tx, ctx, { type: "ai.action_rejected", entityType: "ai_pending_action", entityId: id, payload: { tool: pa.tool } }));
    return { status: "rejected" as const };
  }
  const { _meta, ...input } = pa.input as Record<string, unknown> & { _meta?: { runId?: string } };
  const res = await executeTool(ctx, pa.tool, input, { mode: "chat", force: true });
  await mutate(ctx, (tx) =>
    tx
      .update(aiPendingActions)
      .set({ status: res.status === "executed" ? "executed" : "failed", result: res.status === "executed" ? (res.result as object) : { error: res.status === "error" ? res.error : res.status } })
      .where(eq(aiPendingActions.id, id)),
  );
  if (_meta?.runId) {
    const { resumeRunAfterApproval } = await import("../automations/engine");
    await resumeRunAfterApproval(_meta.runId, res.status === "executed");
  }
  return res;
}
