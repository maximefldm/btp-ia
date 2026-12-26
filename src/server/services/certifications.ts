import "server-only";
import { z } from "zod";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { workerCertifications, workers } from "../db/schema";
import { can, requirePerm, type Ctx } from "../permissions";
import { record } from "../events/record";
import { AppError, notFound } from "../lib/errors";
import { storage } from "../lib/storage";
import { storePrivateFile, type FileInput } from "./documents";
import { mutate, parse, read, today, zDate, zId, zOptText, zText } from "./_base";

/** Habilitations d'une personne : elle voit les siennes, les responsables d'équipe voient celles de tous. */
const certInput = z.object({
  workerId: zId,
  name: zText(160),
  number: zOptText(80),
  issuer: zOptText(160),
  obtainedOn: zDate.nullish(),
  expiresOn: zDate.nullish(),
});

export type CertState = "expired" | "soon" | "valid";
/** Bientôt = 60 jours : le temps de réserver une session de recyclage. */
export function certState(expiresOn: string | null, day: string): CertState {
  if (!expiresOn) return "valid";
  if (expiresOn < day) return "expired";
  return Date.parse(expiresOn) - Date.parse(day) <= 60 * 86_400_000 ? "soon" : "valid";
}

const seesAll = (ctx: Ctx, workerId?: string) => workerId === ctx.workerId || can(ctx, "team.read");

export async function listCertifications(ctx: Ctx, workerId?: string) {
  if (!seesAll(ctx, workerId)) requirePerm(ctx, "team.read");
  const rows = await read(ctx, (tx) =>
    tx
      .select({ id: workerCertifications.id, workerId: workerCertifications.workerId, workerName: sql<string>`trim(${workers.firstName} || ' ' || ${workers.lastName})`, name: workerCertifications.name, number: workerCertifications.number, issuer: workerCertifications.issuer, obtainedOn: workerCertifications.obtainedOn, expiresOn: workerCertifications.expiresOn, hasFile: sql<boolean>`${workerCertifications.fileKey} is not null` })
      .from(workerCertifications)
      .innerJoin(workers, eq(workers.id, workerCertifications.workerId))
      .where(and(isNull(workers.deletedAt), workerId ? eq(workerCertifications.workerId, workerId) : eq(workers.active, true)))
      .orderBy(sql`${workerCertifications.expiresOn} nulls last`, asc(workerCertifications.name))
      .limit(1000),
  );
  const day = today();
  return rows.map((r) => ({ ...r, state: certState(r.expiresOn, day) }));
}

export async function saveCertification(ctx: Ctx, input: unknown, file: FileInput | null, id?: string | null) {
  requirePerm(ctx, "team.write");
  const d = parse(certInput, input);
  if (d.obtainedOn && d.expiresOn && d.expiresOn < d.obtainedOn) throw new AppError("L'échéance précède la date d'obtention", "invalid");
  const stored = file ? await storePrivateFile(ctx, file) : null;
  let old: string | null = null;
  try {
    await mutate(ctx, async (tx) => {
      const [w] = await tx.select().from(workers).where(and(eq(workers.id, d.workerId), isNull(workers.deletedAt)));
      if (!w) throw notFound("Intervenant");
      const files = stored ? { fileKey: stored.key, fileName: stored.name, fileMime: stored.mime } : {};
      let certId = id;
      if (id) {
        const [cur] = await tx.select().from(workerCertifications).where(and(eq(workerCertifications.id, parse(zId, id)), eq(workerCertifications.workerId, d.workerId))).for("update");
        if (!cur) throw notFound("Habilitation");
        if (stored) old = cur.fileKey;
        await tx.update(workerCertifications).set({ ...d, ...files }).where(eq(workerCertifications.id, id));
      } else {
        [{ id: certId }] = await tx.insert(workerCertifications).values({ ...d, ...files, companyId: ctx.companyId, createdBy: ctx.userId }).returning({ id: workerCertifications.id });
      }
      await record(tx, ctx, { type: id ? "certification.updated" : "certification.added", entityType: "worker", entityId: w.id, payload: { certificationId: certId, name: d.name, expiresOn: d.expiresOn } });
    });
  } catch (e) {
    if (stored) await storage().remove(stored.key).catch(() => undefined);
    throw e;
  }
  if (old) await storage().remove(old).catch(() => undefined);
}

export async function deleteCertification(ctx: Ctx, id: string) {
  requirePerm(ctx, "team.write");
  const c = await mutate(ctx, async (tx) => {
    const [c] = await tx.delete(workerCertifications).where(eq(workerCertifications.id, parse(zId, id))).returning();
    if (!c) throw notFound("Habilitation");
    await record(tx, ctx, { type: "certification.deleted", entityType: "worker", entityId: c.workerId, payload: { name: c.name } });
    return c;
  });
  if (c.fileKey) await storage().remove(c.fileKey).catch(() => undefined);
}

/** Justificatif : la personne concernée, ou quelqu'un qui gère les équipes. */
export async function readCertificationFile(ctx: Ctx, id: string) {
  const [c] = await read(ctx, (tx) => tx.select().from(workerCertifications).where(eq(workerCertifications.id, parse(zId, id))));
  if (!c?.fileKey || (c.workerId !== ctx.workerId && !can(ctx, "team.write"))) throw notFound("Justificatif");
  return { name: c.fileName ?? "justificatif", mime: c.fileMime ?? "application/octet-stream", bytes: await storage().get(c.fileKey) };
}

/** Habilitations expirées à une date, pour prévenir au moment d'affecter quelqu'un. */
export const expiredCertifications = (tx: Parameters<Parameters<typeof read>[1]>[0], workerIds: string[], on: string) =>
  workerIds.length
    ? tx.select({ workerId: workerCertifications.workerId, name: workerCertifications.name, expiresOn: workerCertifications.expiresOn }).from(workerCertifications).where(and(inArray(workerCertifications.workerId, workerIds), sql`${workerCertifications.expiresOn} < ${on}`))
    : Promise.resolve([]);
