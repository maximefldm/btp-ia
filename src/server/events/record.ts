import "server-only";
import { auditLogs, domainEvents } from "../db/schema";
import type { Tx } from "../db";
import type { Ctx } from "../permissions";

export interface RecordInput {
  type: string; // ex. site.created
  entityType?: string;
  entityId?: string;
  payload?: Record<string, unknown>;
  /** false pour les événements purement techniques sans trace d'audit */
  audit?: boolean;
}

/**
 * Écrit l'événement métier (outbox) et la trace d'audit dans la transaction courante.
 * Les modules réagissent ensuite via le processeur d'événements (automatisations, alertes, notifications).
 */
export async function record(tx: Tx, ctx: Ctx, e: RecordInput) {
  await tx.insert(domainEvents).values({
    companyId: ctx.companyId,
    type: e.type,
    entityType: e.entityType,
    entityId: e.entityId,
    payload: e.payload ?? {},
    actorUserId: ctx.userId,
    actorKind: ctx.actor,
    automationChain: ctx.automationChain ?? [],
  });
  if (e.audit !== false) {
    await tx.insert(auditLogs).values({
      companyId: ctx.companyId,
      userId: ctx.userId,
      actor: ctx.actor,
      agent: ctx.agent,
      action: e.type,
      entityType: e.entityType,
      entityId: e.entityId,
      data: e.payload,
    });
  }
}
