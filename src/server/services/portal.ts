import "server-only";
import { and, desc, eq, inArray, isNull, ne } from "drizzle-orm";
import { clients, invoices, quotes, sites } from "../db/schema";
import { requirePerm, type Ctx } from "../permissions";
import { forbidden } from "../lib/errors";
import { listDocuments } from "./documents";
import { payLinkFor } from "./invoice-payments";
import { read } from "./_base";

/** Vue du portail : uniquement ce qui concerne la ou les fiches client reliées au compte. Aucun coût ni marge. */
export async function portalOverview(ctx: Ctx) {
  if (ctx.role !== "client") throw forbidden("Espace réservé aux clients");
  if (ctx.disabledModules.has("portal")) throw forbidden("Le portail client n'est pas activé par l'entreprise");
  const o = await read(ctx, async (tx) => {
    const mine = await tx.select({ id: clients.id, name: clients.name }).from(clients).where(and(eq(clients.portalMembershipId, ctx.membershipId), isNull(clients.deletedAt)));
    const ids = mine.map((c) => c.id);
    if (!ids.length) return { clients: mine, sites: [], quotes: [], invoices: [] };
    const [siteRows, quoteRows, invoiceRows] = await Promise.all([
      tx
        .select({ id: sites.id, name: sites.name, status: sites.status, progress: sites.progress, startDate: sites.startDate, endDate: sites.endDate, address: sites.address, city: sites.city })
        .from(sites)
        .where(and(inArray(sites.clientId, ids), isNull(sites.deletedAt)))
        .orderBy(desc(sites.startDate)),
      tx
        .select({ id: quotes.id, number: quotes.number, title: quotes.title, status: quotes.status, totalTtcCents: quotes.totalTtcCents, validUntil: quotes.validUntil, sentAt: quotes.sentAt, acceptedAt: quotes.acceptedAt })
        .from(quotes)
        .where(and(inArray(quotes.clientId, ids), ne(quotes.status, "draft"), isNull(quotes.deletedAt)))
        .orderBy(desc(quotes.createdAt)),
      tx
        .select({ id: invoices.id, number: invoices.number, kind: invoices.kind, title: invoices.title, status: invoices.status, totalTtcCents: invoices.totalTtcCents, paidCents: invoices.paidCents, creditedCents: invoices.creditedCents, retentionCents: invoices.retentionCents, retentionDueDate: invoices.retentionDueDate, dueDate: invoices.dueDate, issueDate: invoices.issueDate })
        .from(invoices)
        .where(and(inArray(invoices.clientId, ids), ne(invoices.status, "draft")))
        .orderBy(desc(invoices.issueDate)),
    ]);
    return { clients: mine, sites: siteRows, quotes: quoteRows, invoices: invoiceRows };
  });
  return { ...o, invoices: await Promise.all(o.invoices.map(async (i) => ({ ...i, payUrl: await payLinkFor(ctx, i) }))) };
}

export async function portalDocuments(ctx: Ctx) {
  requirePerm(ctx, "documents.read");
  return listDocuments(ctx, { limit: 100 });
}
