import "server-only";
import { and, eq } from "drizzle-orm";
import { companies, documents, invoices } from "../db/schema";
import type { Ctx } from "../permissions";
import { renderBillingPdf, type BillingPdfInput, type SignBox } from "../pdf/billing-pdf";
import { tradeName } from "@/lib/legal-mentions";
import { depositTotal, getInvoice, getQuote } from "./billing";
import { storeDocument } from "./documents";
import { mutate, read } from "./_base";
import { withSystem } from "../db";

export async function companyInfo(ctx: Ctx): Promise<BillingPdfInput["company"]> {
  const [c] = await withSystem((tx) => tx.select().from(companies).where(eq(companies.id, ctx.companyId)));
  return { name: tradeName(c.legalName || c.name, c.settings.legal?.legalForm), address: c.address, phone: c.phone, email: c.email, siret: c.siret, vatNumber: c.vatNumber, legal: c.settings.legal ?? {} };
}

export const clientInfo = (c: { kind: string; name: string; contactName: string | null; address: string | null; postalCode: string | null; city: string | null; email: string | null; siret?: string | null; vatNumber?: string | null }) => ({
  kind: c.kind,
  name: c.name,
  contactName: c.contactName,
  address: c.address,
  postalCode: c.postalCode,
  city: c.city,
  email: c.email,
  siret: c.siret,
  vatNumber: c.vatNumber,
});

/** PDF d'un devis (contrôle d'accès par getQuote). */
export async function quotePdf(ctx: Ctx, id: string, opts: { final?: boolean; online?: BillingPdfInput["online"]; onBox?: (b: SignBox) => void } = {}) {
  const q = await getQuote(ctx, id);
  const bytes = await renderBillingPdf({
    type: "quote",
    number: q.quote.number,
    title: q.quote.title,
    issueDate: q.quote.issueDate ?? q.quote.createdAt.toISOString().slice(0, 10),
    validUntil: q.quote.validUntil,
    notes: q.quote.notes,
    company: await companyInfo(ctx),
    client: clientInfo(q.client),
    siteName: q.siteName,
    place: q.place,
    doc: q.quote.legal,
    withdrawal: q.client.kind === "individual",
    deposit: q.quote.depositPercent ? { percent: q.quote.depositPercent, cents: depositTotal(ctx, q.quote, q.lines), wait: q.client.kind === "individual" && (q.quote.signingPlace ?? "home") === "home" } : null,
    lines: q.lines,
    totals: q.totals,
    reverseCharge: q.quote.reverseCharge,
    paymentTermsDays: ctx.settings.paymentTermsDays ?? 30,
    draft: q.quote.status === "draft" && !opts.final, // final : exemplaire envoyé au client
    online: opts.online,
  }, undefined, opts.onBox);
  return { bytes, filename: `Devis ${q.quote.number}.pdf` };
}

/** PDF d'une facture ou d'un avoir (contrôle d'accès par getInvoice). */
export async function invoicePdf(ctx: Ctx, id: string) {
  const r = await getInvoice(ctx, id);
  const inv = r.invoice;
  const credited = inv.creditedInvoiceId
    ? (await read(ctx, (tx) => tx.select({ number: invoices.number }).from(invoices).where(eq(invoices.id, inv.creditedInvoiceId!))))[0]?.number
    : null;
  const bytes = await renderBillingPdf({
    type: inv.kind as BillingPdfInput["type"],
    number: inv.number,
    title: inv.title,
    issueDate: inv.issueDate,
    dueDate: inv.dueDate,
    creditedNumber: credited,
    quoteNumber: r.quote?.number,
    notes: inv.notes,
    company: await companyInfo(ctx),
    client: clientInfo(r.client),
    siteName: r.siteName,
    place: r.place,
    doc: r.legal,
    lines: r.lines,
    totals: r.totals,
    reverseCharge: inv.reverseCharge,
    retentionCents: inv.retentionCents,
    progress: inv.progress,
    paidCents: inv.paidCents || undefined,
    paymentTermsDays: ctx.settings.paymentTermsDays ?? 30,
    draft: inv.status === "draft",
  }, inv.issuedAt ?? undefined);
  const label = inv.kind === "credit_note" ? "Avoir" : "Facture";
  return { bytes, filename: `${label} ${inv.number ?? "brouillon"}.pdf` };
}

/**
 * Archive l'exemplaire PDF d'une facture au moment de son émission (copie figée conservée 10 ans).
 * Sans effet si déjà archivé.
 */
export async function archiveInvoicePdf(ctx: Ctx, id: string) {
  const r = await getInvoice(ctx, id);
  if (r.invoice.status === "draft") return null;
  const already = await read(ctx, (tx) =>
    tx.select({ id: documents.id }).from(documents).where(and(eq(documents.kind, "invoice_pdf"), eq(documents.name, `${r.invoice.kind === "credit_note" ? "Avoir" : "Facture"} ${r.invoice.number}.pdf`))),
  );
  if (already.length) return already[0];
  // Le PDF archivé ne mentionne pas les paiements : c'est l'exemplaire émis.
  const { bytes, filename } = await invoicePdf(ctx, id);
  return mutate(ctx, (tx) =>
    storeDocument(tx, ctx, { siteId: r.invoice.siteId, folderId: null, kind: "invoice_pdf", visibility: "client", description: `Exemplaire émis le ${r.invoice.issueDate}` }, { name: filename, bytes }),
  );
}
