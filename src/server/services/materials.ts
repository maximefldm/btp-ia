import "server-only";
import { z } from "zod";
import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type { Tx } from "../db";
import { documents, expenses, materialSurplus, purchaseOrderLines, purchaseOrders, quoteLines, quotes, sites, stockItems, stockMovements, surplusMoves, users, wasteRecords } from "../db/schema";
import { accessibleSiteIds, assertSiteAccess, can, grantOf, requirePerm, siteFilter, type Ctx } from "../permissions";
import { record } from "../events/record";
import { AppError, forbidden, notFound } from "../lib/errors";
import { alike } from "@/lib/findings";
import { sameUnit } from "@/lib/takeoff";
import { MOVE_KINDS, OUTCOMES, WASTE_KEYS, wasteStats, type Condition, type MoveKind, type Outcome } from "@/lib/materials";
import { mutate, parse, read, today, zDate, zId, zOptText, zText } from "./_base";
import { seesPurchasePrices } from "./stock";

const round3 = (n: number) => Math.round(n * 1000) / 1000;
type Need = { label: string; unit: string; quantity: number; priceItemId?: string | null };
type Surplus = typeof materialSurplus.$inferSelect;

function guard(ctx: Ctx, perm: "stock.read" | "stock.write") {
  if (ctx.role === "client" || ctx.role === "subcontractor") throw notFound("Matériaux");
  requirePerm(ctx, perm);
}

const fits = (a: { label: string; unit: string; priceItemId?: string | null }, b: Need) => sameUnit(a.unit, b.unit) && ((!!a.priceItemId && a.priceItemId === b.priceItemId) || alike(a.label, b.label) >= 0.75);

/** Surplus disponibles qui couvrent un besoin, ailleurs que sur le chantier demandeur. */
export async function availableSurplus(tx: Tx, needs: Need[], exceptSiteId?: string | null) {
  if (!needs.length) return [];
  const rows = await tx.select({ s: materialSurplus, siteName: sites.name, priceItemId: stockItems.priceItemId }).from(materialSurplus).leftJoin(sites, eq(sites.id, materialSurplus.siteId)).leftJoin(stockItems, eq(stockItems.id, materialSurplus.stockItemId)).where(eq(materialSurplus.status, "available"));
  return rows.filter((r) => !exceptSiteId || r.s.siteId !== exceptSiteId).flatMap((r) => {
    const need = needs.find((n) => fits({ label: r.s.label, unit: r.s.unit, priceItemId: r.priceItemId }, n));
    return need ? [{ id: r.s.id, label: r.s.label, unit: r.s.unit, quantity: r.s.remaining, siteId: r.s.siteId, siteName: r.siteName, need: need.label, needed: need.quantity }] : [];
  });
}

/** Besoins à venir des chantiers : fournitures des devis signés pas encore commandées, et commandes pas encore passées. */
async function openNeeds(tx: Tx, siteIds: string[] | null) {
  const live = and(isNull(sites.deletedAt), inArray(sites.status, ["planned", "in_progress", "delayed"]), siteFilter(sites.id, siteIds));
  const quoted = await tx
    .select({ siteId: sites.id, siteName: sites.name, priceItemId: quoteLines.priceItemId, label: quoteLines.label, unit: quoteLines.unit, quantity: sql<number>`sum(${quoteLines.quantity})::float`, start: sites.startDate })
    .from(quoteLines).innerJoin(quotes, eq(quotes.id, quoteLines.quoteId)).innerJoin(sites, eq(sites.id, quotes.siteId))
    .where(and(live, eq(quotes.status, "accepted"), isNull(quotes.deletedAt), eq(quoteLines.kind, "material"), sql`${sites.progress} < 90`))
    .groupBy(sites.id, sites.name, quoteLines.priceItemId, quoteLines.label, quoteLines.unit, sites.startDate);
  const orders = await tx
    .select({ poId: purchaseOrders.id, number: purchaseOrders.number, status: purchaseOrders.status, siteId: sites.id, siteName: sites.name, priceItemId: stockItems.priceItemId, label: purchaseOrderLines.label, unit: purchaseOrderLines.unit, quantity: purchaseOrderLines.quantity, start: sites.startDate })
    .from(purchaseOrderLines).innerJoin(purchaseOrders, eq(purchaseOrders.id, purchaseOrderLines.purchaseOrderId)).innerJoin(sites, eq(sites.id, purchaseOrders.siteId)).leftJoin(stockItems, eq(stockItems.id, purchaseOrderLines.stockItemId))
    .where(and(live, sql`${purchaseOrders.status} <> 'cancelled'`));
  const waiting = orders.filter((o) => ["draft", "requested", "approved"].includes(o.status)).map((o) => ({ ...o, kind: "order" as const }));
  const left = quoted
    .map((q) => ({ ...q, poId: null, number: null, kind: "quote" as const, quantity: round3(q.quantity - orders.filter((o) => o.siteId === q.siteId && fits(o, q)).reduce((s, o) => s + o.quantity, 0)) }))
    .filter((q) => q.quantity > 0);
  return [...waiting, ...left];
}

/** Vue d'ensemble : surplus, transferts possibles, surplus probables, déchets et indicateurs. */
export async function materialsView(ctx: Ctx, siteId?: string | null) {
  guard(ctx, "stock.read");
  const prices = seesPurchasePrices(ctx);
  return read(ctx, async (tx) => {
    if (siteId) await assertSiteAccess(tx, ctx, "stock.read", siteId);
    const reach = await accessibleSiteIds(tx, ctx, "stock.read");
    const mine = siteId ? [siteId] : reach;
    // Un surplus ailleurs est utile à tous : il est montré à toute l'équipe qui voit le stock.
    const all = await tx.select({ s: materialSurplus, siteName: sites.name, author: users.name, priceItemId: stockItems.priceItemId }).from(materialSurplus).leftJoin(sites, eq(sites.id, materialSurplus.siteId)).leftJoin(users, eq(users.id, materialSurplus.createdBy)).leftJoin(stockItems, eq(stockItems.id, materialSurplus.stockItemId)).where(eq(materialSurplus.status, "available")).orderBy(desc(materialSurplus.createdAt)).limit(300);
    const needs = await openNeeds(tx, reach);
    const pending = await tx.select({ m: surplusMoves, label: materialSurplus.label, unit: materialSurplus.unit, fromId: materialSurplus.siteId, from: sites.name, to: sql<string | null>`(select t.name from sites t where t.id = ${surplusMoves.toSiteId})`, author: users.name }).from(surplusMoves).innerJoin(materialSurplus, eq(materialSurplus.id, surplusMoves.surplusId)).leftJoin(sites, eq(sites.id, materialSurplus.siteId)).leftJoin(users, eq(users.id, surplusMoves.createdBy)).where(eq(surplusMoves.status, "proposed")).orderBy(desc(surplusMoves.createdAt)).limit(100);
    const matches = all.flatMap((r) => needs
      .filter((n) => n.siteId !== r.s.siteId && fits({ label: r.s.label, unit: r.s.unit, priceItemId: r.priceItemId }, n) && !pending.some((p) => p.m.surplusId === r.s.id && p.m.toSiteId === n.siteId))
      .map((n) => ({ surplusId: r.s.id, label: r.s.label, unit: r.s.unit, from: r.siteName ?? "Dépôt", fromId: r.s.siteId, toSiteId: n.siteId, to: n.siteName, quantity: Math.min(r.s.remaining, n.quantity), needed: n.quantity, order: n.poId ? { id: n.poId, number: n.number! } : null, start: n.start, savedCents: prices && r.s.unitCostCents != null ? Math.round(Math.min(r.s.remaining, n.quantity) * r.s.unitCostCents) : null })))
      .filter((m) => !siteId || m.toSiteId === siteId || m.fromId === siteId)
      .sort((a, b) => Number(!!b.order) - Number(!!a.order) || (b.savedCents ?? 0) - (a.savedCents ?? 0));
    const waste = await tx.select({ w: wasteRecords, siteName: sites.name, documentName: documents.name }).from(wasteRecords).innerJoin(sites, eq(sites.id, wasteRecords.siteId)).leftJoin(documents, and(eq(documents.id, wasteRecords.documentId), isNull(documents.deletedAt))).where(siteFilter(wasteRecords.siteId, mine)).orderBy(desc(wasteRecords.removedOn), desc(wasteRecords.createdAt)).limit(500);
    const year = `${today().slice(0, 4)}-01-01`;
    const moves = await tx.select({ kind: surplusMoves.kind, saved: sql<number>`coalesce(sum(${surplusMoves.savedCents}), 0)::float`, n: sql<number>`count(*)::int` }).from(surplusMoves).innerJoin(materialSurplus, eq(materialSurplus.id, surplusMoves.surplusId)).where(and(eq(surplusMoves.status, "done"), siteId ? or(eq(materialSurplus.siteId, siteId), eq(surplusMoves.toSiteId, siteId)) : sql`${surplusMoves.createdAt} >= ${year}`)).groupBy(surplusMoves.kind);
    const shown = waste.filter((x) => siteId || x.w.removedOn >= year);
    const hide = (s: Surplus) => ({ ...s, unitCostCents: prices ? s.unitCostCents : null });
    return {
      surplus: all.filter((r) => !siteId || r.s.siteId === siteId).map((r) => ({ ...hide(r.s), siteName: r.siteName ?? "Dépôt", author: r.author })),
      elsewhere: siteId ? all.filter((r) => r.s.siteId !== siteId).map((r) => ({ ...hide(r.s), siteName: r.siteName ?? "Dépôt", author: r.author })) : [],
      matches: matches.slice(0, 40),
      pending: pending.filter((p) => !siteId || p.fromId === siteId || p.m.toSiteId === siteId).map((p) => ({ ...p.m, savedCents: prices ? p.m.savedCents : null, label: p.label, unit: p.unit, from: p.from ?? "Dépôt", fromId: p.fromId, to: p.to, author: p.author })),
      likely: await likelySurplus(tx, mine, all.map((r) => r.s)),
      waste: waste.slice(0, 60).map((x) => ({ ...x.w, costCents: can(ctx, "expenses.read") ? x.w.costCents : null, siteName: x.siteName, documentName: x.documentName })),
      stats: { ...wasteStats(shown.map((x) => x.w)), ...(can(ctx, "expenses.read") ? {} : { costCents: 0 }) },
      reused: { count: moves.filter((m) => m.kind !== "waste").reduce((s, m) => s + m.n, 0), savedCents: prices ? moves.filter((m) => m.kind === "transfer").reduce((s, m) => s + m.saved, 0) : null, thrown: moves.find((m) => m.kind === "waste")?.n ?? 0 },
    };
  });
}
export type MaterialsView = Awaited<ReturnType<typeof materialsView>>;

/** Surplus probables : sortis du dépôt et jamais rendus sur un chantier presque fini, ou reçus en plus grande quantité que le devis. À confirmer sur place. */
async function likelySurplus(tx: Tx, siteIds: string[] | null, known: Surplus[]) {
  if (siteIds && !siteIds.length) return [];
  const where = and(isNull(sites.deletedAt), siteFilter(sites.id, siteIds), sql`(${sites.progress} >= 80 or ${sites.status} = 'completed') and ${sites.status} <> 'archived' and coalesce(${sites.actualEndDate}, current_date) > current_date - 90`);
  const out = await tx
    .select({ siteId: sites.id, siteName: sites.name, stockItemId: stockItems.id, label: stockItems.name, unit: stockItems.unit, quantity: sql<number>`(-sum(${stockMovements.delta}))::float` })
    .from(stockMovements).innerJoin(stockItems, eq(stockItems.id, stockMovements.stockItemId)).innerJoin(sites, eq(sites.id, stockMovements.siteId))
    .where(and(where, eq(stockItems.kind, "consumable"), inArray(stockMovements.reason, ["out", "return"])))
    .groupBy(sites.id, sites.name, stockItems.id, stockItems.name, stockItems.unit).having(sql`-sum(${stockMovements.delta}) > 0`).limit(60);
  const received = await tx
    .select({ siteId: sites.id, siteName: sites.name, label: purchaseOrderLines.label, unit: purchaseOrderLines.unit, quantity: sql<number>`sum(${purchaseOrderLines.receivedQuantity})::float` })
    .from(purchaseOrderLines).innerJoin(purchaseOrders, eq(purchaseOrders.id, purchaseOrderLines.purchaseOrderId)).innerJoin(sites, eq(sites.id, purchaseOrders.siteId))
    .where(and(where, sql`${purchaseOrderLines.receivedQuantity} > 0`)).groupBy(sites.id, sites.name, purchaseOrderLines.label, purchaseOrderLines.unit);
  const ids = [...new Set(received.map((r) => r.siteId))];
  const planned = ids.length ? await tx.select({ siteId: quotes.siteId, label: quoteLines.label, unit: quoteLines.unit, quantity: quoteLines.quantity }).from(quoteLines).innerJoin(quotes, eq(quotes.id, quoteLines.quoteId)).where(and(inArray(quotes.siteId, ids), eq(quotes.status, "accepted"), isNull(quotes.deletedAt), eq(quoteLines.kind, "material"))) : [];
  const over = received.flatMap((r) => {
    const mine = planned.filter((p) => p.siteId === r.siteId && fits(p, r));
    const extra = mine.length ? round3(r.quantity - mine.reduce((s, p) => s + p.quantity, 0)) : 0;
    return extra > r.quantity * 0.05 ? [{ siteId: r.siteId, siteName: r.siteName, stockItemId: null, label: r.label, unit: r.unit, quantity: extra, why: "Reçu en plus grande quantité que prévu au devis" }] : [];
  });
  return [...over, ...out.map((o) => ({ ...o, quantity: round3(o.quantity), why: "Sorti du dépôt, rien n'est revenu alors que le chantier se termine" }))]
    .filter((x) => !known.some((k) => k.siteId === x.siteId && fits(k, x)))
    .slice(0, 20);
}

export const surplusInput = z.object({
  siteId: zId.nullish(), stockItemId: zId.nullish(), label: zText(200), unit: z.string().trim().min(1).max(20), quantity: z.number().positive().max(1_000_000),
  unitCostCents: z.number().int().min(0).max(100_000_000).nullish(), condition: z.enum(["new", "opened", "used"] satisfies [Condition, ...Condition[]]).default("new"), place: zOptText(200), documentId: zId.nullish(),
});
export async function declareSurplus(ctx: Ctx, input: z.input<typeof surplusInput>) {
  guard(ctx, "stock.write");
  const d = parse(surplusInput, input);
  return mutate(ctx, async (tx) => {
    if (d.siteId) await assertSiteAccess(tx, ctx, "stock.write", d.siteId);
    else if (grantOf(ctx, "stock.write")?.scope !== "all") throw forbidden("Précisez le chantier concerné");
    if (d.documentId) await assertDoc(tx, d.documentId, d.siteId ?? null);
    let cost = d.unitCostCents ?? null;
    if (d.stockItemId) {
      const [s] = await tx.select().from(stockItems).where(and(eq(stockItems.id, d.stockItemId), isNull(stockItems.deletedAt)));
      if (!s) throw notFound("Article");
      cost ??= s.unitCostCents;
    }
    // Coût non saisi : le dernier prix payé pour le même article sur ce chantier, sinon rien.
    if (cost == null && d.siteId) {
      const bought = await tx.select({ label: purchaseOrderLines.label, unit: purchaseOrderLines.unit, cents: purchaseOrderLines.unitPriceCents }).from(purchaseOrderLines).innerJoin(purchaseOrders, eq(purchaseOrders.id, purchaseOrderLines.purchaseOrderId)).where(and(eq(purchaseOrders.siteId, d.siteId), sql`${purchaseOrderLines.unitPriceCents} > 0`)).orderBy(desc(purchaseOrders.createdAt));
      cost = bought.find((b) => fits(b, d))?.cents ?? null;
    }
    const [row] = await tx.insert(materialSurplus).values({ ...d, unitCostCents: cost, remaining: d.quantity, companyId: ctx.companyId, createdBy: ctx.userId }).returning();
    await record(tx, ctx, { type: "surplus.declared", entityType: "material_surplus", entityId: row.id, payload: { siteId: row.siteId, label: row.label, quantity: row.quantity, unit: row.unit } });
    return row;
  });
}

async function assertDoc(tx: Tx, id: string, siteId: string | null) {
  const [d] = await tx.select({ siteId: documents.siteId, visibility: documents.visibility }).from(documents).where(and(eq(documents.id, id), isNull(documents.deletedAt)));
  if (!d || d.visibility === "chat" || (siteId && d.siteId !== siteId)) throw new AppError("Ce document n'appartient pas à ce chantier", "invalid");
}

export const moveInput = z.object({ surplusId: zId, kind: z.enum(Object.keys(MOVE_KINDS) as [MoveKind, ...MoveKind[]]), toSiteId: zId.nullish(), quantity: z.number().positive().max(1_000_000), note: zOptText(500) });

/**
 * Sort un surplus. Vers un chantier qu'on ne gère pas, c'est une proposition que son responsable accepte.
 * Le coût suit le matériau : retiré du chantier qui donne, compté à celui qui reçoit.
 */
export async function moveSurplus(ctx: Ctx, input: z.input<typeof moveInput>) {
  guard(ctx, "stock.write");
  const d = parse(moveInput, input);
  return mutate(ctx, async (tx) => {
    const [s] = await tx.select().from(materialSurplus).where(eq(materialSurplus.id, d.surplusId)).for("update");
    if (!s || s.status !== "available") throw notFound("Surplus");
    const mine = await accessibleSiteIds(tx, ctx, "stock.write");
    const holds = (id: string | null) => mine === null || (!!id && mine.includes(id));
    if (d.quantity > s.remaining) throw new AppError(`Il ne reste que ${s.remaining} ${s.unit}`, "conflict");
    if (d.kind !== "transfer") {
      if (!holds(s.siteId)) throw notFound("Surplus");
      return applyMove(tx, ctx, s, { kind: d.kind, toSiteId: null, quantity: d.quantity, note: d.note });
    }
    if (!d.toSiteId || d.toSiteId === s.siteId) throw new AppError("Choisissez un autre chantier", "invalid");
    const [to] = await tx.select({ id: sites.id, status: sites.status }).from(sites).where(and(eq(sites.id, d.toSiteId), isNull(sites.deletedAt)));
    if (!to || (!holds(to.id) && !holds(s.siteId))) throw notFound("Chantier");
    if (!["planned", "in_progress", "delayed", "paused"].includes(to.status)) throw new AppError("Ce chantier est terminé", "invalid");
    // L'assistant propose, une personne accepte.
    if (holds(s.siteId) && holds(to.id) && ctx.actor === "user") return applyMove(tx, ctx, s, { kind: "transfer", toSiteId: to.id, quantity: d.quantity, note: d.note });
    const [m] = await tx.insert(surplusMoves).values({ companyId: ctx.companyId, surplusId: s.id, kind: "transfer", toSiteId: to.id, quantity: d.quantity, note: d.note, savedCents: s.unitCostCents == null ? null : Math.round(d.quantity * s.unitCostCents), status: "proposed", createdBy: ctx.userId }).returning();
    await record(tx, ctx, { type: "surplus.transfer_proposed", entityType: "material_surplus", entityId: s.id, payload: { siteId: s.siteId, toSiteId: to.id, label: s.label, quantity: d.quantity, unit: s.unit, moveId: m.id } });
    return m;
  });
}

export async function decideMove(ctx: Ctx, input: { id: string; accept: boolean }) {
  guard(ctx, "stock.write");
  const d = parse(z.object({ id: zId, accept: z.boolean() }), input);
  return mutate(ctx, async (tx) => {
    const [m] = await tx.select().from(surplusMoves).where(eq(surplusMoves.id, d.id)).for("update");
    if (!m || m.status !== "proposed") throw new AppError("Ce transfert a déjà été traité", "conflict");
    const [s] = await tx.select().from(materialSurplus).where(eq(materialSurplus.id, m.surplusId)).for("update");
    const mine = await accessibleSiteIds(tx, ctx, "stock.write");
    // Celui qui propose ne valide pas à la place de l'autre chantier, sauf s'il gère les deux.
    if (mine !== null) {
      const from = !!s.siteId && mine.includes(s.siteId), to = !!m.toSiteId && mine.includes(m.toSiteId);
      if (!from && !to) throw notFound("Transfert");
      if (d.accept && m.createdBy === ctx.userId && !(from && to)) throw forbidden("L'autre chantier doit accepter");
    }
    if (!d.accept) {
      await tx.update(surplusMoves).set({ status: "refused", decidedBy: ctx.userId, decidedAt: new Date() }).where(eq(surplusMoves.id, m.id));
      await record(tx, ctx, { type: "surplus.transfer_refused", entityType: "material_surplus", entityId: s.id, payload: { siteId: s.siteId, toSiteId: m.toSiteId, label: s.label } });
      return m;
    }
    if (s.status !== "available" || m.quantity > s.remaining) throw new AppError(`Il ne reste que ${s.remaining} ${s.unit}`, "conflict");
    return applyMove(tx, ctx, s, { kind: "transfer", toSiteId: m.toSiteId, quantity: m.quantity, note: m.note }, m.id);
  });
}

async function applyMove(tx: Tx, ctx: Ctx, s: Surplus, d: { kind: MoveKind; toSiteId: string | null; quantity: number; note: string | null }, proposalId?: string) {
  const left = round3(s.remaining - d.quantity);
  await tx.update(materialSurplus).set({ remaining: left, status: left > 0 ? "available" : "gone" }).where(eq(materialSurplus.id, s.id));
  const cents = s.unitCostCents == null ? null : Math.round(d.quantity * s.unitCostCents);
  const values = { savedCents: d.kind === "transfer" ? cents : null, status: "done" as const, decidedBy: ctx.userId, decidedAt: new Date() };
  const [m] = proposalId
    ? await tx.update(surplusMoves).set(values).where(eq(surplusMoves.id, proposalId)).returning()
    : await tx.insert(surplusMoves).values({ ...values, companyId: ctx.companyId, surplusId: s.id, kind: d.kind, toSiteId: d.toSiteId, quantity: d.quantity, note: d.note, createdBy: ctx.userId }).returning();
  const cost = (siteId: string, amountHtCents: number, label: string) => tx.insert(expenses).values({ companyId: ctx.companyId, siteId, category: "material", label, amountHtCents, spentOn: today(), notes: "Surplus de matériaux", createdBy: ctx.userId });
  const what = `${s.label} × ${d.quantity} ${s.unit}`;
  // Jeté ou donné : le chantier l'a bien payé, son coût ne bouge pas. Repris : l'avoir du fournisseur fera la correction.
  if (cents && (d.kind === "transfer" || d.kind === "depot")) {
    if (s.siteId) await cost(s.siteId, -cents, `${what} ${d.kind === "depot" ? "rendu au dépôt" : "donné à un autre chantier"}`);
    if (d.toSiteId) await cost(d.toSiteId, cents, `${what} reçu ${s.siteId ? "d'un autre chantier" : "du dépôt"}`);
  }
  // Article du dépôt passé d'un chantier à l'autre : le stock du dépôt ne change pas, mais on sait où il est.
  if (d.kind === "transfer" && s.stockItemId && d.toSiteId) {
    const line = { companyId: ctx.companyId, stockItemId: s.stockItemId, note: "Transfert de surplus", createdBy: ctx.userId };
    if (s.siteId) await tx.insert(stockMovements).values([
      { ...line, siteId: s.siteId, delta: d.quantity, reason: "return", costCents: cents == null ? null : -cents },
      { ...line, siteId: d.toSiteId, delta: -d.quantity, reason: "out", costCents: cents },
    ]);
  }
  if (d.kind === "depot") {
    if (!s.siteId) throw new AppError("Ce matériau est déjà au dépôt", "invalid");
    if (s.stockItemId) {
      await tx.update(stockItems).set({ quantity: sql`round((${stockItems.quantity} + ${d.quantity})::numeric, 3)::double precision` }).where(eq(stockItems.id, s.stockItemId));
      await tx.insert(stockMovements).values({ companyId: ctx.companyId, stockItemId: s.stockItemId, siteId: s.siteId, delta: d.quantity, reason: "return", costCents: cents == null ? null : -cents, note: "Surplus de chantier", createdBy: ctx.userId });
    } else await tx.insert(materialSurplus).values({ companyId: ctx.companyId, siteId: null, label: s.label, unit: s.unit, quantity: d.quantity, remaining: d.quantity, unitCostCents: s.unitCostCents, condition: s.condition, documentId: s.documentId, createdBy: ctx.userId });
  }
  await record(tx, ctx, { type: `surplus.${{ transfer: "transferred", depot: "returned_to_depot", returned: "returned_to_supplier", given: "given", waste: "thrown" }[d.kind]}`, entityType: "material_surplus", entityId: s.id, payload: { siteId: s.siteId, toSiteId: d.toSiteId, label: s.label, quantity: d.quantity, unit: s.unit } });
  return m;
}

export const wasteInput = z.object({
  siteId: zId, category: z.enum(WASTE_KEYS), quantity: z.number().positive().max(1_000_000), unit: z.enum(["kg", "t", "m3"]), outcome: z.enum(Object.keys(OUTCOMES) as [Outcome, ...Outcome[]]).default("unknown"),
  destination: zOptText(200), costCents: z.number().int().min(0).max(100_000_000).nullish(), removedOn: zDate, documentId: zId.nullish(), note: zOptText(1000),
});
/** Déchets évacués. Un coût saisi devient une dépense du chantier : il n'est pas à ressaisir. */
export async function recordWaste(ctx: Ctx, input: z.input<typeof wasteInput>) {
  guard(ctx, "stock.write");
  const d = parse(wasteInput, input);
  if (d.removedOn > today()) throw new AppError("La date d'évacuation est dans le futur", "invalid");
  return mutate(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "stock.write", d.siteId);
    if (d.documentId) await assertDoc(tx, d.documentId, d.siteId);
    const cost = d.costCents && can(ctx, "expenses.write") ? d.costCents : null;
    const [row] = await tx.insert(wasteRecords).values({ ...d, costCents: cost, companyId: ctx.companyId, createdBy: ctx.userId }).returning();
    if (cost) await tx.insert(expenses).values({ companyId: ctx.companyId, siteId: d.siteId, category: "other", label: `Évacuation des déchets${d.destination ? ` : ${d.destination}` : ""}`.slice(0, 300), amountHtCents: cost, spentOn: d.removedOn, notes: "Suivi des déchets", createdBy: ctx.userId });
    await record(tx, ctx, { type: "waste.recorded", entityType: "site", entityId: d.siteId, payload: { wasteId: row.id, category: d.category, quantity: d.quantity, unit: d.unit, outcome: d.outcome, proof: !!d.documentId } });
    return row;
  });
}

/** Ajoute le bon de dépôt à une évacuation déjà notée. */
export async function attachWasteProof(ctx: Ctx, input: { id: string; documentId: string }) {
  guard(ctx, "stock.write");
  const d = parse(z.object({ id: zId, documentId: zId }), input);
  return mutate(ctx, async (tx) => {
    const [w] = await tx.select().from(wasteRecords).where(eq(wasteRecords.id, d.id)).for("update");
    if (!w) throw notFound("Évacuation");
    await assertSiteAccess(tx, ctx, "stock.write", w.siteId);
    await assertDoc(tx, d.documentId, w.siteId);
    await tx.update(wasteRecords).set({ documentId: d.documentId }).where(eq(wasteRecords.id, w.id));
    await record(tx, ctx, { type: "waste.proof_added", entityType: "site", entityId: w.siteId, payload: { wasteId: w.id, documentId: d.documentId } });
  });
}
