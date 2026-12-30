import "server-only";
import { z } from "zod";
import { and, desc, eq, ilike, inArray, isNull, or, sql, asc } from "drizzle-orm";
import { clients, invoices, quotes, sites } from "../db/schema";
import { accessibleSiteIds, can, redact, requirePerm, siteFilter, type Ctx } from "../permissions";
import { record } from "../events/record";
import { notFound } from "../lib/errors";
import type { Tx } from "../db";
import { mutate, parse, read, zEmail, zId, zOptText, zText, parsePartial, pageWindow } from "./_base";

export const clientInput = z.object({
  kind: z.enum(["individual", "company"]).default("individual"),
  status: z.enum(["prospect", "client"]).default("client"),
  name: zText(200),
  contactName: zOptText(200),
  email: zEmail,
  phone: zOptText(40),
  address: zOptText(300),
  city: zOptText(120),
  postalCode: zOptText(12),
  siret: z.string().trim().transform((s) => s.replace(/\s/g, "")).pipe(z.string().regex(/^\d{9}(\d{5})?$/, "SIREN (9 chiffres) ou SIRET (14 chiffres)")).nullish().or(z.literal("").transform(() => null)),
  vatNumber: z.string().trim().transform((s) => s.replace(/\s/g, "").toUpperCase()).pipe(z.string().regex(/^[A-Z]{2}[A-Z0-9]{2,13}$/, "Numéro de TVA intracommunautaire invalide")).nullish().or(z.literal("").transform(() => null)),
  notes: zOptText(5000),
  source: zOptText(120),
});
export type ClientInput = z.input<typeof clientInput>;

/** Restreint aux clients des chantiers accessibles pour les rôles à périmètre limité. */
export async function clientScope(tx: Parameters<Parameters<typeof read>[1]>[0], ctx: Ctx) {
  const siteIds = await accessibleSiteIds(tx, ctx, "clients.read");
  if (siteIds === null) return undefined;
  if (!siteIds.length) return inArray(clients.id, []);
  const rows = await tx.select({ id: sites.clientId }).from(sites).where(inArray(sites.id, siteIds));
  return inArray(clients.id, rows.map((r) => r.id).filter(Boolean) as string[]);
}

export async function listClients(ctx: Ctx, opts: { q?: string; status?: string; limit?: number; page?: number } = {}) {
  requirePerm(ctx, "clients.read");
  return read(ctx, async (tx) => {
    const scope = await clientScope(tx, ctx);
    const q = opts.q?.trim();
    const w = pageWindow(opts.page, Math.min(opts.limit ?? 200, 500));
    return tx
      .select()
      .from(clients)
      .where(
        and(
          isNull(clients.deletedAt),
          scope,
          opts.status ? eq(clients.status, opts.status) : undefined,
          q ? or(ilike(clients.name, `%${q}%`), ilike(clients.email, `%${q}%`), ilike(clients.phone, `%${q}%`), ilike(clients.city, `%${q}%`)) : undefined,
        ),
      )
      .orderBy(desc(clients.updatedAt), asc(clients.id))
      .limit(w.limit)
      .offset(w.offset);
  });
}

/** Dernier chantier de chaque client, parmi ceux que la personne peut voir, et leur nombre. */
export async function clientSites(ctx: Ctx, ids: string[]) {
  if (!ids.length || !can(ctx, "sites.read")) return new Map<string, { id: string; name: string; status: string; n: number }>();
  const rows = await read(ctx, async (tx) => {
    const reach = await accessibleSiteIds(tx, ctx, "sites.read");
    return tx.select({ id: sites.id, name: sites.name, status: sites.status, clientId: sites.clientId }).from(sites).where(and(isNull(sites.deletedAt), inArray(sites.clientId, ids), siteFilter(sites.id, reach))).orderBy(desc(sites.createdAt)).limit(2000);
  });
  const out = new Map<string, { id: string; name: string; status: string; n: number }>();
  for (const { clientId, ...r } of rows) { const had = out.get(clientId!); if (had) had.n++; else out.set(clientId!, { ...r, n: 1 }); }
  return out;
}

/** Tous les clients pour les listes de choix : nom et identifiant seulement, par ordre alphabétique. */
export async function clientChoices(ctx: Ctx) {
  requirePerm(ctx, "clients.read");
  return read(ctx, async (tx) => tx.select({ id: clients.id, name: clients.name }).from(clients).where(and(isNull(clients.deletedAt), await clientScope(tx, ctx))).orderBy(sql`lower(${clients.name})`).limit(5000));
}

/** Derniers clients avec leur adresse : un nouveau chantier la reprend. */
export async function clientPlaces(ctx: Ctx) {
  requirePerm(ctx, "clients.read");
  return read(ctx, async (tx) => tx.select({ id: clients.id, name: clients.name, address: clients.address, postalCode: clients.postalCode, city: clients.city }).from(clients).where(and(isNull(clients.deletedAt), await clientScope(tx, ctx))).orderBy(desc(clients.createdAt)).limit(300));
}

/** Fiche client avec navigation : chantiers, devis, factures. */
export async function getClient(ctx: Ctx, id: string) {
  requirePerm(ctx, "clients.read");
  return read(ctx, async (tx) => {
    const scope = await clientScope(tx, ctx);
    const [client] = await tx.select().from(clients).where(and(eq(clients.id, id), scope));
    if (!client) throw notFound("Client");
    // Chaque liste suit son propre droit et son périmètre : lire la fiche d'un client ne donne pas accès à ses montants.
    const clientSites = can(ctx, "sites.read")
      ? await tx.select().from(sites).where(and(eq(sites.clientId, id), isNull(sites.deletedAt), siteFilter(sites.id, await accessibleSiteIds(tx, ctx, "sites.read")))).orderBy(desc(sites.createdAt))
      : [];
    const clientQuotes = can(ctx, "quotes.read")
      ? await tx.select().from(quotes).where(and(eq(quotes.clientId, id), isNull(quotes.deletedAt), siteFilter(quotes.siteId, await accessibleSiteIds(tx, ctx, "quotes.read")))).orderBy(desc(quotes.createdAt))
      : [];
    const clientInvoices = can(ctx, "invoices.read")
      ? await tx.select().from(invoices).where(and(eq(invoices.clientId, id), siteFilter(invoices.siteId, await accessibleSiteIds(tx, ctx, "invoices.read")))).orderBy(desc(invoices.createdAt))
      : [];
    return {
      client,
      sites: clientSites.map((s) => redact(ctx, s, { "field.site.budget": ["budgetCents"] })),
      quotes: can(ctx, "field.site.budget") ? clientQuotes : clientQuotes.map((q) => ({ ...q, estimatedCostCents: 0 })),
      invoices: clientInvoices,
    };
  });
}

export async function createClient(ctx: Ctx, input: ClientInput) {
  requirePerm(ctx, "clients.write");
  const data = parse(clientInput, input);
  return mutate(ctx, (tx) => insertClient(tx, ctx, data));
}

export async function insertClient(tx: Tx, ctx: Ctx, data: z.infer<typeof clientInput>) {
  const [c] = await tx.insert(clients).values({ ...data, companyId: ctx.companyId, createdBy: ctx.userId }).returning();
  await record(tx, ctx, { type: "client.created", entityType: "client", entityId: c.id, payload: { name: c.name } });
  return c;
}

export async function updateClient(ctx: Ctx, id: string, input: Partial<ClientInput>) {
  requirePerm(ctx, "clients.write");
  const data = parsePartial(clientInput, input);
  return mutate(ctx, async (tx) => {
    const [c] = await tx.update(clients).set({ ...data, version: sql`${clients.version} + 1` }).where(eq(clients.id, parse(zId, id))).returning();
    if (!c) throw notFound("Client");
    await record(tx, ctx, { type: "client.updated", entityType: "client", entityId: c.id, payload: { changes: Object.keys(data) } });
    return c;
  });
}

export async function archiveClient(ctx: Ctx, id: string) {
  requirePerm(ctx, "clients.delete");
  return mutate(ctx, async (tx) => {
    const [c] = await tx.update(clients).set({ status: "archived", deletedAt: new Date() }).where(eq(clients.id, id)).returning();
    if (!c) throw notFound("Client");
    await record(tx, ctx, { type: "client.archived", entityType: "client", entityId: id });
    return c;
  });
}

/** Recherche floue pour l'IA : évite les doublons avant création. */
export async function findClients(ctx: Ctx, name: string) {
  const all = await listClients(ctx, { q: name, limit: 10 });
  if (all.length) return all;
  // Repli : chaque mot significatif (ex. "Monsieur Bernard" → "Bernard")
  const words = name.split(/\s+/).filter((w) => w.length > 2 && !/^(monsieur|madame|mme|mr|m\.|société|ste)$/i.test(w));
  for (const w of words) {
    const r = await listClients(ctx, { q: w, limit: 10 });
    if (r.length) return r;
  }
  return [];
}
