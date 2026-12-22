import "server-only";
import { z } from "zod";
import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { landStudies, sites } from "../db/schema";
import { accessibleSiteIds, assertSiteAccess, requirePerm, type Ctx } from "../permissions";
import { record } from "../events/record";
import { AppError, notFound } from "../lib/errors";
import { geocode, unambiguous } from "../lib/geocode";
import { studyLand } from "../integrations/land";
import type { Tx } from "../db";
import { mutate, parse, read, zId, zOptText, zText } from "./_base";

/** Études préliminaires de terrain : mêmes droits que les devis, qu'elles préparent. */
export const landInput = z.object({
  address: zText(300),
  siteId: zId.nullish().transform((v) => v ?? null),
  section: z.string().trim().regex(/^[0-9A-Za-z]{1,2}$/, "section : 1 ou 2 caractères, ex. AB").nullish(),
  number: z.string().trim().regex(/^\d{1,4}$/, "numéro de parcelle : 4 chiffres maximum").nullish(),
  notes: zOptText(5000),
});

function guard(ctx: Ctx, perm: "quotes.read" | "quotes.write") {
  requirePerm(ctx, perm);
  if (ctx.role === "client") throw notFound("Étude");
}
async function scope(tx: Tx, ctx: Ctx, perm: "quotes.read" | "quotes.write") {
  const ids = await accessibleSiteIds(tx, ctx, perm);
  return ids === null ? undefined : or(ids.length ? inArray(landStudies.siteId, ids) : sql`false`, eq(landStudies.createdBy, ctx.userId));
}

export async function createLandStudy(ctx: Ctx, input: z.input<typeof landInput>) {
  guard(ctx, "quotes.write");
  const d = parse(landInput, input);
  if (!!d.section !== !!d.number) throw new AppError("Donnez la section ET le numéro de parcelle, ou aucun des deux", "invalid");
  if (d.siteId) await read(ctx, (tx) => assertSiteAccess(tx, ctx, "quotes.write", d.siteId!));
  const found = await geocode(d.address);
  const best = unambiguous(found);
  if (!best?.inseeCode) throw new AppError(found.length ? `Adresse à préciser. Voulez-vous dire : ${found.map((r) => r.label).join(" | ")} ?` : "Adresse introuvable, ou service d'adresses indisponible", "invalid");
  const { latitude, longitude, result } = await studyLand({ latitude: best.latitude, longitude: best.longitude, inseeCode: best.inseeCode, section: d.section, number: d.number });
  if (!result.parcel && !result.zones && !result.risks) throw new AppError("Les services publics ne répondent pas : réessayez dans quelques minutes", "invalid");
  return mutate(ctx, async (tx) => {
    const [s] = await tx.insert(landStudies).values({ companyId: ctx.companyId, siteId: d.siteId, address: best.label, latitude, longitude, inseeCode: best.inseeCode!, result, notes: d.notes, createdBy: ctx.userId }).returning();
    await record(tx, ctx, { type: "land.studied", entityType: "land_study", entityId: s.id, payload: { siteId: s.siteId, address: s.address, missing: result.missing } });
    return s;
  });
}

export async function listLandStudies(ctx: Ctx, siteId?: string) {
  guard(ctx, "quotes.read");
  return read(ctx, async (tx) =>
    tx
      .select({ s: landStudies, siteName: sites.name })
      .from(landStudies)
      .leftJoin(sites, eq(sites.id, landStudies.siteId))
      .where(and(isNull(landStudies.deletedAt), siteId ? eq(landStudies.siteId, siteId) : undefined, await scope(tx, ctx, "quotes.read")))
      .orderBy(desc(landStudies.createdAt))
      .limit(200),
  );
}

export async function getLandStudy(ctx: Ctx, id: string) {
  guard(ctx, "quotes.read");
  return read(ctx, async (tx) => {
    const [s] = await tx.select().from(landStudies).where(and(eq(landStudies.id, parse(zId, id)), isNull(landStudies.deletedAt), await scope(tx, ctx, "quotes.read")));
    if (!s) throw notFound("Étude");
    return s;
  });
}

export async function deleteLandStudy(ctx: Ctx, id: string) {
  guard(ctx, "quotes.write");
  return mutate(ctx, async (tx) => {
    const [s] = await tx.update(landStudies).set({ deletedAt: new Date() }).where(and(eq(landStudies.id, parse(zId, id)), isNull(landStudies.deletedAt), await scope(tx, ctx, "quotes.write"))).returning();
    if (!s) throw notFound("Étude");
    await record(tx, ctx, { type: "land.deleted", entityType: "land_study", entityId: id, payload: { address: s.address } });
  });
}
