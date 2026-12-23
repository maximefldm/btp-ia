import "server-only";
import { and, count, desc, eq } from "drizzle-orm";
import { withSystem } from "../db";
import { assistantDevices } from "../db/schema";
import { loadCtx, requirePerm, type Ctx } from "../permissions";
import { record } from "../events/record";
import { AppError, notFound } from "../lib/errors";
import { randomToken, sha256 } from "../lib/crypto";
import { mutate, parse, read, zText } from "./_base";

const MAX_DEVICES = 10;
/** Au-delà de ce silence, une nouvelle phrase ouvre une nouvelle conversation. */
const TALK_MS = 5 * 60_000;

export const listDevices = (ctx: Ctx) =>
  read(ctx, (tx) => tx.select({ id: assistantDevices.id, name: assistantDevices.name, lastUsedAt: assistantDevices.lastUsedAt, createdAt: assistantDevices.createdAt }).from(assistantDevices).where(eq(assistantDevices.userId, ctx.userId)).orderBy(desc(assistantDevices.createdAt)));

/** Renvoie le jeton en clair, une seule fois. */
export async function addDevice(ctx: Ctx, name: string | null) {
  requirePerm(ctx, "ai.use");
  if (!ctx.trust) throw new AppError("Choisissez d'abord ce que l'assistant peut faire seul", "invalid");
  const label = parse(zText(80), name ?? "");
  const token = `btpia_${randomToken()}`;
  await mutate(ctx, async (tx) => {
    const [n] = await tx.select({ n: count() }).from(assistantDevices).where(eq(assistantDevices.userId, ctx.userId));
    if (n.n >= MAX_DEVICES) throw new AppError(`${MAX_DEVICES} appareils au maximum : retirez-en un`, "limit");
    const [d] = await tx.insert(assistantDevices).values({ companyId: ctx.companyId, userId: ctx.userId, name: label, tokenHash: sha256(token) }).returning();
    await record(tx, ctx, { type: "ai.device_added", entityType: "assistant_device", entityId: d.id, payload: { name: label } });
  });
  return token;
}

export async function removeDevice(ctx: Ctx, id: string) {
  await mutate(ctx, async (tx) => {
    const [d] = await tx.delete(assistantDevices).where(and(eq(assistantDevices.id, id), eq(assistantDevices.userId, ctx.userId))).returning();
    if (!d) throw notFound("Appareil");
    await record(tx, ctx, { type: "ai.device_removed", entityType: "assistant_device", entityId: id, payload: { name: d.name } });
  });
}

/** Personne reliée à un jeton, avec ses droits du moment. null = jeton inconnu, compte désactivé ou entreprise suspendue. */
export async function deviceContext(token: string) {
  const [d] = await withSystem((tx) => tx.select().from(assistantDevices).where(eq(assistantDevices.tokenHash, sha256(token))));
  if (!d) return null;
  const ctx = await loadCtx(d.userId, d.companyId).catch(() => null);
  if (!ctx) return null;
  const talking = d.lastUsedAt && Date.now() - d.lastUsedAt.getTime() < TALK_MS;
  return { ctx, deviceId: d.id, conversationId: talking ? d.conversationId : null };
}

export const touchDevice = (ctx: Ctx, id: string, conversationId: string) => read(ctx, (tx) => tx.update(assistantDevices).set({ lastUsedAt: new Date(), conversationId }).where(eq(assistantDevices.id, id)));
