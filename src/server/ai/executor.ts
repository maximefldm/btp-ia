import "server-only";
import { and, eq } from "drizzle-orm";
import { aiPendingActions } from "../db/schema";
import { can, type Ctx } from "../permissions";
import { PERMISSIONS } from "../permissions/catalog";
import { AppError, forbidden, notFound } from "../lib/errors";
import { mutate, read } from "../services/_base";
import { record } from "../events/record";
import { TRUST_KEYS, type TrustKey } from "@/lib/assistant-trust";
import { cardOf } from "@/lib/assistant-cards";
import { TOOL_MAP, TOOLS } from "./tools";

export type ExecMode = "chat" | "background";
export type ExecResult =
  | { status: "executed"; tool: string; result: unknown; summary?: string }
  | { status: "pending_approval"; tool: string; pendingActionId: string; summary: string }
  | { status: "proposed"; tool: string; summary: string }
  | { status: "error"; tool: string; error: string };

/**
 * Niveau d'autonomie effectif pour une action d'écriture.
 * - chat : la demande explicite de l'utilisateur vaut validation (défaut 3), réglable via autonomy.chat, puis par chacun (ctx.trust).
 * - background (agents, automatisations) : réglage par module, défaut 2 (validation requise).
 * - par rôle (autonomyRoles) : plafond choisi par l'entreprise, il ne peut que réduire l'autonomie.
 * Les actions "sensitive" (suppression, émission de facture, paiement, envoi) exigent toujours une confirmation.
 */
export function autonomyFor(ctx: Ctx, toolName: string, mode: ExecMode): 1 | 2 | 3 {
  const t = TOOL_MAP.get(toolName);
  if (!t || t.kind === "read" || t.internal) return 3;
  const cap = ctx.settings.autonomyRoles?.[ctx.role] ?? 3;
  if (t.kind === "sensitive") return Math.min(2, cap) as 1 | 2;
  const a = ctx.settings.autonomy ?? {};
  // Demande directe : le réglage de l'entreprise, abaissé si la personne veut valider ce type d'action.
  if (mode === "chat") return Math.min(a.chat ?? 3, ctx.trust?.[trustGroup(toolName)] === "ask" ? 2 : 3, cap) as 1 | 2 | 3;
  const mod = t.permission ? PERMISSIONS[t.permission].module : "ai";
  return Math.min(a[mod] ?? 2, cap) as 1 | 2 | 3;
}

/** Famille d'un outil dans le réglage de confiance de chacun. */
export function trustGroup(toolName: string): TrustKey {
  const t = TOOL_MAP.get(toolName);
  if (toolName === "report_site_event" || !t?.permission) return "field";
  const mod = PERMISSIONS[t.permission].module;
  if (mod === "messaging") return "messages";
  if (["billing", "finance", "sales"].includes(mod)) return "money";
  return ["planning", "time", "documents", "stock"].includes(mod) ? "field" : "company";
}

/** Familles où la personne a au moins une action possible : on ne lui parle pas du reste. */
export const trustGroups = (ctx: Ctx) => TRUST_KEYS.filter((k) => TOOLS.some((t) => t.kind === "write" && t.name !== "remember" && t.permission && can(ctx, t.permission) && trustGroup(t.name) === k));

/** Exécution contrôlée d'un outil : validation, permissions identiques à l'utilisateur représenté, autonomie, audit. */
export async function executeTool(ctx: Ctx, name: string, rawInput: unknown, opts: { mode: ExecMode; conversationId?: string; force?: boolean; requireApproval?: boolean; meta?: Record<string, unknown>; /** Tirée d'une conversation privée : le journal de l'entreprise n'en garde pas le contenu. */ discreet?: boolean }): Promise<ExecResult> {
  const t = TOOL_MAP.get(name);
  if (!t) return { status: "error", tool: name, error: `Outil inconnu : ${name}` };
  if (t.permission && !can(ctx, t.permission)) return { status: "error", tool: name, error: `Permission manquante : ${PERMISSIONS[t.permission].label}` };
  const parsed = t.input.safeParse(rawInput ?? {});
  if (!parsed.success) return { status: "error", tool: name, error: "Paramètres invalides : " + parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join(" ; ") };
  const input = parsed.data as Record<string, unknown>;
  const requireApproval = opts.requireApproval || ctx.requireApproval;
  const aiCtx: Ctx = { ...ctx, actor: ctx.actor === "system" ? "system" : "ai", agent: t.agent, requireApproval };

  const level = opts.force ? 3 : requireApproval && t.kind !== "read" ? Math.min(2, autonomyFor(ctx, name, opts.mode)) : autonomyFor(ctx, name, opts.mode);
  const summary = t.summarize ? t.summarize(input as never) : name;
  if (level === 1) return { status: "proposed", tool: name, summary };
  if (level === 2) {
    const pa = await mutate(ctx, async (tx) => {
      const [row] = await tx
        .insert(aiPendingActions)
        .values({ companyId: ctx.companyId, userId: ctx.userId, conversationId: opts.conversationId, agent: t.agent, tool: name, input: { ...input, ...(opts.meta ? { _meta: opts.meta } : {}) }, summary })
        .returning();
      await record(tx, aiCtx, { type: "ai.action_proposed", entityType: "ai_pending_action", entityId: row.id, payload: { tool: name, ...(opts.discreet ? {} : { summary }) } });
      return row;
    });
    return { status: "pending_approval", tool: name, pendingActionId: pa.id, summary };
  }
  try {
    const result = await t.run(aiCtx, input);
    return { status: "executed", tool: name, result, summary };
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
    const runId = (pa.input as { _meta?: { runId?: string } })._meta?.runId;
    if (runId) await (await import("../automations/engine")).resumeRunAfterApproval(runId, false);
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
    await resumeRunAfterApproval(_meta.runId, res.status === "executed", res.status === "executed" ? res : undefined);
  }
  return res.status === "executed" ? { ...res, card: cardOf(pa.tool, input, res.result) } : res;
}
