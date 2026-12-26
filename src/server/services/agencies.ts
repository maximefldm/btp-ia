import "server-only";
import { z } from "zod";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { Tx } from "../db";
import { agencies, invoiceDue, invoiceOpen, invoices, sites, workers } from "../db/schema";
import { can, grantOf, requirePerm, type Ctx } from "../permissions";
import { record } from "../events/record";
import { notFound } from "../lib/errors";
import { mutate, parse, read, today, zEmail, zId, zOptText, zText } from "./_base";

/**
 * Établissements (agences, filiales, dépôts). Un chantier et une personne sont rattachés à un établissement au plus.
 * Le responsable d'un établissement voit tous ses chantiers, avec les droits de son rôle (voir accessibleSiteIds).
 */
const agencyInput = z.object({
  name: zText(160),
  address: zOptText(300),
  city: zOptText(120),
  postalCode: zOptText(12),
  phone: zOptText(40),
  email: zEmail,
  siret: z.string().trim().transform((s) => s.replace(/\s/g, "")).pipe(z.string().regex(/^\d{14}$/, "SIRET : 14 chiffres")).nullish().or(z.literal("").transform(() => null)),
  managerWorkerId: zId.nullish(),
});

/** Une clé étrangère seule accepterait l'établissement d'une autre entreprise. */
export async function assertAgency(tx: Tx, id: string | null | undefined) {
  if (!id) return;
  const [a] = await tx.select({ id: agencies.id }).from(agencies).where(and(eq(agencies.id, id), isNull(agencies.deletedAt)));
  if (!a) throw notFound("Établissement");
}

/** Pour les listes de choix et les filtres. */
export const agencyChoices = (ctx: Ctx) =>
  read(ctx, (tx) => tx.select({ id: agencies.id, name: agencies.name }).from(agencies).where(isNull(agencies.deletedAt)).orderBy(asc(agencies.name)));

/** Vue du groupe : chaque établissement avec son activité. Les montants suivent le droit de voir les finances. */
export async function listAgencies(ctx: Ctx) {
  requirePerm(ctx, "team.read");
  const all = grantOf(ctx, "sites.read")?.scope === "all";
  const money = all && grantOf(ctx, "finance.read")?.scope === "all";
  const year = `${today().slice(0, 4)}-01-01`;
  return read(ctx, async (tx) => {
    const rows = await tx
      .select({ a: agencies, managerFirst: workers.firstName, managerLast: workers.lastName })
      .from(agencies)
      .leftJoin(workers, eq(workers.id, agencies.managerWorkerId))
      .where(isNull(agencies.deletedAt))
      .orderBy(asc(agencies.name));
    const [bySite, byWorker, byInvoice] = await Promise.all([
      all
        ? tx
            .select({ id: sites.agencyId, open: sql<number>`count(*) filter (where ${sites.status} in ('planned','in_progress','delayed','paused'))::int`, late: sql<number>`count(*) filter (where ${sites.status} = 'delayed' or (${sites.status} in ('planned','in_progress') and ${sites.endDate} < current_date))::int` })
            .from(sites)
            .where(isNull(sites.deletedAt))
            .groupBy(sites.agencyId)
        : [],
      tx.select({ id: workers.agencyId, n: sql<number>`count(*)::int` }).from(workers).where(and(isNull(workers.deletedAt), eq(workers.active, true))).groupBy(workers.agencyId),
      money
        ? tx
            .select({ id: sites.agencyId, billed: sql<number>`coalesce(sum(${invoices.totalHtCents}) filter (where ${invoices.status} not in ('draft','cancelled') and ${invoices.issueDate} >= ${year}), 0)::float8`, due: sql<number>`coalesce(sum(${invoiceDue}) filter (where ${invoiceOpen}), 0)::float8` })
            .from(invoices)
            .innerJoin(sites, eq(sites.id, invoices.siteId))
            .groupBy(sites.agencyId)
        : [],
    ]);
    const stats = (id: string | null) => ({
      sites: all ? (bySite.find((x) => x.id === id)?.open ?? 0) : null,
      late: all ? (bySite.find((x) => x.id === id)?.late ?? 0) : null,
      people: byWorker.find((x) => x.id === id)?.n ?? 0,
      billedCents: money ? (byInvoice.find((x) => x.id === id)?.billed ?? 0) : null,
      dueCents: money ? (byInvoice.find((x) => x.id === id)?.due ?? 0) : null,
    });
    return { agencies: rows.map((r) => ({ ...r.a, manager: r.managerFirst ? `${r.managerFirst} ${r.managerLast ?? ""}`.trim() : null, ...stats(r.a.id) })), unassigned: stats(null) };
  });
}

export async function saveAgency(ctx: Ctx, input: unknown, id?: string | null) {
  requirePerm(ctx, "admin.settings");
  const d = parse(agencyInput, input);
  return mutate(ctx, async (tx) => {
    if (d.managerWorkerId) {
      const [w] = await tx.select({ id: workers.id }).from(workers).where(and(eq(workers.id, d.managerWorkerId), isNull(workers.deletedAt)));
      if (!w) throw notFound("Responsable");
    }
    const [a] = id
      ? await tx.update(agencies).set(d).where(and(eq(agencies.id, parse(zId, id)), isNull(agencies.deletedAt))).returning()
      : await tx.insert(agencies).values({ ...d, companyId: ctx.companyId }).returning();
    if (!a) throw notFound("Établissement");
    await record(tx, ctx, { type: id ? "agency.updated" : "agency.created", entityType: "agency", entityId: a.id, payload: { name: a.name } });
    return a;
  });
}

/** Fermé, l'établissement disparaît ; ses chantiers et son équipe restent dans l'entreprise, sans rattachement. */
export async function removeAgency(ctx: Ctx, id: string) {
  requirePerm(ctx, "admin.settings");
  return mutate(ctx, async (tx) => {
    const [a] = await tx.update(agencies).set({ deletedAt: new Date() }).where(and(eq(agencies.id, parse(zId, id)), isNull(agencies.deletedAt))).returning();
    if (!a) throw notFound("Établissement");
    await tx.update(sites).set({ agencyId: null }).where(eq(sites.agencyId, a.id));
    await tx.update(workers).set({ agencyId: null }).where(eq(workers.agencyId, a.id));
    await record(tx, ctx, { type: "agency.deleted", entityType: "agency", entityId: a.id, payload: { name: a.name } });
  });
}

export const canManageAgencies = (ctx: Ctx) => can(ctx, "admin.settings");
