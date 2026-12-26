import "server-only";
import { z } from "zod";
import { and, asc, eq, isNull } from "drizzle-orm";
import { quoteLines, quoteTemplates, quotes, type QuoteLineInput } from "../db/schema";
import { assertSiteAccess, can, requirePerm, type Ctx } from "../permissions";
import { record } from "../events/record";
import { forbidden, notFound } from "../lib/errors";
import { STARTER_TEMPLATES } from "@/lib/quote-starters";
import { lineInput } from "./billing";
import { mutate, parse, read, zId, zOptText, zText } from "./_base";

/** Modèles de devis : une base de lignes à reprendre. Le devis créé est indépendant, le modèle ne bouge pas. */
const hideCosts = (ctx: Ctx, lines: QuoteLineInput[]) => (can(ctx, "field.site.budget") ? lines : lines.map((l) => ({ ...l, unitCostCents: null })));

export async function listTemplates(ctx: Ctx) {
  requirePerm(ctx, "quotes.write");
  const rows = await read(ctx, (tx) => tx.select().from(quoteTemplates).where(isNull(quoteTemplates.deletedAt)).orderBy(asc(quoteTemplates.name)).limit(300));
  return rows.map((t) => ({ ...t, lines: hideCosts(ctx, t.lines) }));
}

/** `raw` : avec les coûts, pour la création du devis côté serveur seulement. */
export async function getTemplate(ctx: Ctx, id: string, raw = false) {
  requirePerm(ctx, "quotes.write");
  const [t] = await read(ctx, (tx) => tx.select().from(quoteTemplates).where(and(eq(quoteTemplates.id, parse(zId, id)), isNull(quoteTemplates.deletedAt))));
  if (!t) throw notFound("Modèle");
  return raw ? t : { ...t, lines: hideCosts(ctx, t.lines) };
}

export async function saveTemplateFromQuote(ctx: Ctx, input: unknown) {
  requirePerm(ctx, "quotes.write");
  const d = parse(z.object({ quoteId: zId, name: zText(120) }), input);
  return mutate(ctx, async (tx) => {
    const [q] = await tx.select().from(quotes).where(and(eq(quotes.id, d.quoteId), isNull(quotes.deletedAt)));
    if (!q) throw notFound("Devis");
    if (q.siteId) await assertSiteAccess(tx, ctx, "quotes.write", q.siteId);
    else if (ctx.grants.get("quotes.write")?.scope !== "all") throw forbidden();
    const lines = await tx.select().from(quoteLines).where(eq(quoteLines.quoteId, q.id)).orderBy(asc(quoteLines.position));
    const [t] = await tx
      .insert(quoteTemplates)
      .values({
        companyId: ctx.companyId,
        name: d.name,
        title: q.title,
        notes: q.notes,
        lines: lines.map((l) => ({ label: l.label, unit: l.unit, quantity: l.quantity, unitPriceCents: l.unitPriceCents, unitCostCents: l.unitCostCents, vatRate: l.vatRate, section: l.section, kind: l.kind, priceItemId: l.priceItemId, priceStatus: l.priceStatus as "confirmed" })),
        createdBy: ctx.userId,
      })
      .returning();
    await record(tx, ctx, { type: "quote_template.created", entityType: "quote_template", entityId: t.id, payload: { name: t.name, quoteId: q.id } });
    return t;
  });
}

export async function updateTemplate(ctx: Ctx, input: unknown) {
  requirePerm(ctx, "quotes.write");
  const d = parse(z.object({ id: zId, name: zText(120), title: zOptText(300), notes: zOptText(10000), lines: z.array(lineInput).max(1000) }), input);
  return mutate(ctx, async (tx) => {
    const [cur] = await tx.select().from(quoteTemplates).where(and(eq(quoteTemplates.id, d.id), isNull(quoteTemplates.deletedAt))).for("update");
    if (!cur) throw notFound("Modèle");
    const lines = can(ctx, "field.site.budget") ? d.lines : d.lines.map((l) => ({ ...l, unitCostCents: cur.lines.find((x) => x.label === l.label)?.unitCostCents ?? null }));
    await tx.update(quoteTemplates).set({ name: d.name, title: d.title, notes: d.notes, lines }).where(eq(quoteTemplates.id, d.id));
    await record(tx, ctx, { type: "quote_template.updated", entityType: "quote_template", entityId: d.id, payload: { name: d.name } });
  });
}

export async function deleteTemplate(ctx: Ctx, id: string) {
  requirePerm(ctx, "quotes.write");
  return mutate(ctx, async (tx) => {
    const [t] = await tx.update(quoteTemplates).set({ deletedAt: new Date() }).where(and(eq(quoteTemplates.id, parse(zId, id)), isNull(quoteTemplates.deletedAt))).returning();
    if (!t) throw notFound("Modèle");
    await record(tx, ctx, { type: "quote_template.deleted", entityType: "quote_template", entityId: t.id, payload: { name: t.name } });
  });
}

/** Trames de départ : les postes habituels d'un métier, sans prix. Un prix inventé finirait chez un client. */
export async function addStarterTemplates(ctx: Ctx) {
  requirePerm(ctx, "quotes.write");
  return mutate(ctx, async (tx) => {
    const have = new Set((await tx.select({ name: quoteTemplates.name }).from(quoteTemplates).where(isNull(quoteTemplates.deletedAt))).map((t) => t.name));
    const add = STARTER_TEMPLATES.filter((t) => !have.has(t.name));
    if (add.length)
      await tx.insert(quoteTemplates).values(
        add.map((t) => ({
          companyId: ctx.companyId,
          name: t.name,
          title: t.title,
          createdBy: ctx.userId,
          lines: t.lines.map(([section, label, unit, quantity, kind]) => ({ section, label, unit, quantity, kind, unitPriceCents: 0, vatRate: ctx.settings.defaultVatRate ?? 20, priceStatus: "missing" as const })),
        })),
      );
    await record(tx, ctx, { type: "quote_template.starters_added", entityType: "quote_template", payload: { count: add.length } });
    return add.length;
  });
}
