import "server-only";
import { z } from "zod";
import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { priceItems, sites, takeoffs } from "../db/schema";
import { TAKEOFF_KINDS, computeItem, sameUnit, type TakeoffItem } from "@/lib/takeoff";
import { accessibleSiteIds, assertSiteAccess, can, requirePerm, type Ctx } from "../permissions";
import type { Permission } from "../permissions/catalog";
import { record } from "../events/record";
import { AppError, notFound } from "../lib/errors";
import type { Tx } from "../db";
import { createQuote, getQuote, updateQuote, type lineInput } from "./billing";
import { mutate, parse, read, zId, zOptText, zText } from "./_base";

/** Métrés : mêmes droits que les devis, dont ils préparent les quantités. */
export const takeoffItemInput = z.object({
  id: z.string().trim().min(1).max(60),
  kind: z.enum(Object.keys(TAKEOFF_KINDS) as [string, ...string[]]),
  label: zText(200),
  values: z.record(z.string().max(30), z.number().min(-10_000).max(1_000_000)),
  unit: zOptText(20),
  prices: z.record(z.string().max(30), zId).optional(),
  skip: z.array(z.string().max(30)).max(10).optional(),
  check: zOptText(300),
});
export const takeoffInput = z.object({
  name: zText(200),
  siteId: zId.nullish().transform((v) => v ?? null),
  notes: zOptText(5000),
  items: z.array(takeoffItemInput).max(200).default([]),
});

async function scope(tx: Tx, ctx: Ctx, perm: Permission) {
  const ids = await accessibleSiteIds(tx, ctx, perm);
  if (ids === null) return undefined;
  return or(ids.length ? inArray(takeoffs.siteId, ids) : sql`false`, eq(takeoffs.createdBy, ctx.userId));
}
/** Un client a accès à ses devis, pas aux métrés qui servent à les préparer. */
function guard(ctx: Ctx, perm: Permission) {
  requirePerm(ctx, perm);
  if (ctx.role === "client") throw notFound("Métré");
}

export async function listTakeoffs(ctx: Ctx) {
  guard(ctx, "quotes.read");
  return read(ctx, async (tx) =>
    tx
      .select({ t: takeoffs, siteName: sites.name })
      .from(takeoffs)
      .leftJoin(sites, eq(sites.id, takeoffs.siteId))
      .where(and(isNull(takeoffs.deletedAt), await scope(tx, ctx, "quotes.read")))
      .orderBy(desc(takeoffs.createdAt))
      .limit(300),
  );
}

export async function getTakeoff(ctx: Ctx, id: string) {
  guard(ctx, "quotes.read");
  return read(ctx, async (tx) => {
    const [t] = await tx.select().from(takeoffs).where(and(eq(takeoffs.id, id), isNull(takeoffs.deletedAt), await scope(tx, ctx, "quotes.read")));
    if (!t) throw notFound("Métré");
    return { ...t, results: t.items.map((i) => ({ id: i.id, label: i.label, ...computeItem(i) })) };
  });
}

export async function saveTakeoff(ctx: Ctx, input: z.input<typeof takeoffInput>, id?: string, planId?: string) {
  guard(ctx, "quotes.write");
  const data = parse(takeoffInput, input);
  return mutate(ctx, async (tx) => {
    if (data.siteId) await assertSiteAccess(tx, ctx, "quotes.write", data.siteId);
    const [t] = id
      ? await tx.update(takeoffs).set(data).where(and(eq(takeoffs.id, id), isNull(takeoffs.deletedAt), await scope(tx, ctx, "quotes.write"))).returning()
      : await tx.insert(takeoffs).values({ ...data, planId, companyId: ctx.companyId, createdBy: ctx.userId }).returning();
    if (!t) throw notFound("Métré");
    await record(tx, ctx, { type: id ? "takeoff.updated" : "takeoff.created", entityType: "takeoff", entityId: t.id, payload: { name: t.name, items: t.items.length } });
    return t;
  });
}

export async function deleteTakeoff(ctx: Ctx, id: string) {
  guard(ctx, "quotes.write");
  return mutate(ctx, async (tx) => {
    const [t] = await tx.update(takeoffs).set({ deletedAt: new Date() }).where(and(eq(takeoffs.id, id), isNull(takeoffs.deletedAt), await scope(tx, ctx, "quotes.write"))).returning();
    if (!t) throw notFound("Métré");
    await record(tx, ctx, { type: "takeoff.deleted", entityType: "takeoff", entityId: id, payload: { name: t.name } });
  });
}

/** Lignes de devis : quantités recalculées ici, prix de la base quand il a été choisi, sinon « à compléter ». */
async function quoteLinesFrom(ctx: Ctx, items: TakeoffItem[]): Promise<z.input<typeof lineInput>[]> {
  const unchecked = items.filter((i) => i.check);
  if (unchecked.length) throw new AppError(`${unchecked.length} ouvrage(s) lu(s) sur le plan à vérifier avant de faire le devis : ${unchecked.slice(0, 3).map((i) => `« ${i.label} »`).join(", ")}${unchecked.length > 3 ? "…" : ""}`, "conflict");
  const ids = [...new Set(items.flatMap((i) => Object.values(i.prices ?? {})))];
  const prices = ids.length ? await read(ctx, (tx) => tx.select().from(priceItems).where(inArray(priceItems.id, ids))) : [];
  const out: z.input<typeof lineInput>[] = [];
  for (const item of items) {
    const r = computeItem(item);
    if (r.error) throw new AppError(`« ${item.label} » : ${r.error}`, "invalid");
    for (const l of r.lines) {
      if (item.skip?.includes(l.key)) continue;
      const p = prices.find((x) => x.id === item.prices?.[l.key]);
      if (p && !sameUnit(p.unit, l.unit)) throw new AppError(`« ${item.label} » : le prix « ${p.label} » est en ${p.unit}, la quantité en ${l.unit}`, "invalid");
      out.push({
        label: (p ? `${p.label} (${item.label})` : l.label ? `${l.label} (${item.label})` : item.label).slice(0, 500),
        unit: l.unit,
        quantity: l.quantity,
        unitPriceCents: p?.salePriceCents ?? 0,
        unitCostCents: p?.purchasePriceCents ?? null,
        vatRate: p?.vatRate ?? ctx.settings.defaultVatRate ?? 20,
        section: item.label,
        priceItemId: p?.id ?? null,
        priceStatus: p ? (p.priceStatus as "confirmed" | "estimate") : "missing",
      });
    }
  }
  if (!out.length) throw new AppError("Aucune quantité à reprendre dans le devis", "invalid");
  return out;
}

/** Métré → nouveau devis (client choisi) ou lignes ajoutées à un devis en brouillon. */
export async function takeoffToQuote(ctx: Ctx, id: string, target: { clientId?: string | null; quoteId?: string | null; title?: string | null }) {
  guard(ctx, "quotes.write");
  const t = await getTakeoff(ctx, id);
  const lines = await quoteLinesFrom(ctx, t.items);
  let quoteId: string;
  if (target.quoteId) {
    const q = await getQuote(ctx, target.quoteId);
    if (q.quote.status !== "draft") throw new AppError("Choisissez un devis en brouillon", "conflict");
    // Sans le droit de voir les coûts, un enregistrement les effacerait : le devis reste intact.
    if (!can(ctx, "field.site.budget") && q.lines.length) throw new AppError("Créez un nouveau devis : vous n'avez pas accès aux coûts de celui-ci", "forbidden");
    const existing = q.lines.map((l) => ({ label: l.label, unit: l.unit, quantity: l.quantity, unitPriceCents: l.unitPriceCents, unitCostCents: l.unitCostCents, vatRate: l.vatRate, section: l.section, priceItemId: l.priceItemId, priceStatus: l.priceStatus as "confirmed" }));
    await updateQuote(ctx, target.quoteId, { lines: [...existing, ...lines] });
    quoteId = target.quoteId;
  } else {
    if (!target.clientId) throw new AppError("Choisissez le client du devis", "invalid");
    quoteId = (await createQuote(ctx, { clientId: target.clientId, siteId: t.siteId, title: target.title?.trim() || t.name, lines })).id;
  }
  await mutate(ctx, (tx) => tx.update(takeoffs).set({ quoteId }).where(eq(takeoffs.id, id)));
  return { quoteId, lines: lines.length, toPrice: lines.filter((l) => l.priceStatus === "missing").length };
}
