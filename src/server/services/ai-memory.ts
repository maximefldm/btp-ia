import "server-only";
import { and, desc, eq, isNull, or, sql, type SQL } from "drizzle-orm";
import { aiMemories } from "../db/schema";
import { accessibleSiteIds, assertSiteAccess, can, isLeader, requirePerm, siteFilter, type Ctx } from "../permissions";
import type { Tx } from "../db";
import { record } from "../events/record";
import { notFound } from "../lib/errors";
import { mutate, read } from "./_base";

/**
 * Mémoire de l'assistant. Une ligne avec user_id est personnelle : elle n'existe que pour son auteur, patron compris.
 * Sans user_id, elle vaut pour l'entreprise ou pour un chantier, et guide l'assistant de tous ceux qui y ont accès.
 */
async function visible(tx: Tx, ctx: Ctx): Promise<SQL | undefined> {
  const ids = can(ctx, "sites.read") ? await accessibleSiteIds(tx, ctx, "sites.read") : [];
  return or(eq(aiMemories.userId, ctx.userId), and(isNull(aiMemories.userId), or(isNull(aiMemories.siteId), siteFilter(aiMemories.siteId, ids) ?? sql`true`)));
}

export async function listMemories(ctx: Ctx) {
  requirePerm(ctx, "ai.use");
  return read(ctx, async (tx) => (await tx.select().from(aiMemories).where(await visible(tx, ctx)).orderBy(desc(aiMemories.updatedAt)).limit(100)).map((m) => ({ ...m, editable: mayEdit(ctx, m) })));
}

/** Ce que l'assistant de cette personne doit savoir. */
export const memoriesFor = (ctx: Ctx) =>
  read(ctx, async (tx) =>
    tx
      .select({ scope: aiMemories.scope, key: aiMemories.key, content: aiMemories.content, siteId: aiMemories.siteId })
      .from(aiMemories)
      .where(and(eq(aiMemories.active, true), await visible(tx, ctx)))
      .orderBy(desc(aiMemories.confidence))
      .limit(60),
  );

const mayEdit = (ctx: Ctx, m: { userId: string | null; createdBy: string | null }) => (m.userId ? m.userId === ctx.userId : isLeader(ctx) || m.createdBy === ctx.userId);

/** active absent : suppression. */
export async function changeMemory(ctx: Ctx, id: string, active?: boolean) {
  requirePerm(ctx, "ai.use");
  await mutate(ctx, async (tx) => {
    const [m] = await tx.select().from(aiMemories).where(and(eq(aiMemories.id, id), await visible(tx, ctx)));
    if (!m || !mayEdit(ctx, m)) throw notFound("Information mémorisée");
    if (active === undefined) await tx.delete(aiMemories).where(eq(aiMemories.id, id));
    else await tx.update(aiMemories).set({ active }).where(eq(aiMemories.id, id));
    await record(tx, ctx, { type: active === undefined ? "ai.memory_deleted" : "ai.memory_toggled", entityType: "ai_memory", entityId: id });
  });
}

/**
 * Une règle partagée entre dans les consignes de l'assistant du patron : seule la direction en écrit.
 * Les autres mémorisent pour eux, sauf sur un chantier qu'ils dirigent.
 */
export async function remember(ctx: Ctx, i: { scope: string; key: string; content: string; siteId?: string | null; confidence?: number }) {
  requirePerm(ctx, "ai.use");
  return mutate(ctx, async (tx) => {
    const siteId = i.siteId ?? null;
    if (siteId) await assertSiteAccess(tx, ctx, "sites.read", siteId);
    const shared = i.scope !== "owner_preference" && (isLeader(ctx) || (!!siteId && can(ctx, "sites.write") && (await assertSiteAccess(tx, ctx, "sites.write", siteId).then(() => true, () => false))));
    const [m] = await tx
      .insert(aiMemories)
      .values({ companyId: ctx.companyId, scope: shared || i.scope === "site" ? i.scope : "owner_preference", key: i.key.slice(0, 120), content: i.content.slice(0, 2000), siteId, userId: shared ? null : ctx.userId, confidence: i.confidence ?? 70, createdBy: ctx.userId, source: { type: "chat" } })
      .returning();
    await record(tx, ctx, { type: "ai.memory_saved", entityType: "ai_memory", entityId: m.id, payload: { key: m.key, scope: m.scope } });
    return { ...m, note: shared ? "Partagé avec l'entreprise" : "Mémorisé pour cette personne seulement" };
  });
}
