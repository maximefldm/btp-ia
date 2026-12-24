import "server-only";
import { createHash } from "node:crypto";
import { and, desc, eq, inArray, isNull, ne } from "drizzle-orm";
import { clients, invoices, quotes, sites } from "../db/schema";
import { requirePerm, type Ctx } from "../permissions";
import { AppError, forbidden } from "../lib/errors";
import { listDocuments } from "./documents";
import { setQuoteStatus } from "./billing";
import { quotePdf } from "./pdf";
import { read } from "./_base";

/** Vue du portail : uniquement ce qui concerne la ou les fiches client reliées au compte. Aucun coût ni marge. */
export async function portalOverview(ctx: Ctx) {
  if (ctx.role !== "client") throw forbidden("Espace réservé aux clients");
  if (ctx.disabledModules.has("portal")) throw forbidden("Le portail client n'est pas activé par l'entreprise");
  return read(ctx, async (tx) => {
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
}

export async function portalDocuments(ctx: Ctx) {
  requirePerm(ctx, "documents.read");
  return listDocuments(ctx, { limit: 100 });
}

/**
 * Acceptation ou refus d'un devis par le client. L'acceptation enregistre le nom saisi, l'horodatage,
 * l'adresse IP, le navigateur et l'empreinte SHA-256 du PDF présenté (preuve de ce qui a été accepté).
 */
export async function clientDecideQuote(ctx: Ctx, quoteId: string, d: { decision: "accepted" | "refused"; signerName?: string; reason?: string; consent?: boolean; ip?: string | null; userAgent?: string | null }) {
  if (ctx.role !== "client" || ctx.disabledModules.has("portal")) throw forbidden();
  if (d.decision === "accepted") {
    if (!d.consent) throw new AppError("Cochez la case « Bon pour accord » pour accepter", "invalid");
    const name = (d.signerName ?? "").trim();
    if (name.length < 3 || name.length > 200) throw new AppError("Indiquez vos nom et prénom", "invalid");
    const { bytes } = await quotePdf(ctx, quoteId);
    const pdfSha256 = createHash("sha256").update(bytes).digest("hex");
    return setQuoteStatus(ctx, quoteId, "accepted", undefined, { name, ip: d.ip, userAgent: d.userAgent, pdfSha256 });
  }
  return setQuoteStatus(ctx, quoteId, "refused", d.reason?.trim().slice(0, 1000) || "Refusé par le client");
}
