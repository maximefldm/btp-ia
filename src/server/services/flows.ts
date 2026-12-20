import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { clients, invoices, quoteLines, quotes, sites } from "../db/schema";
import { requirePerm, type Ctx } from "../permissions";
import { AppError, notFound } from "../lib/errors";
import { sendEmail } from "../integrations/email";
import { notify } from "../events/processor";
import { createSite } from "./sites";
import { createTask } from "./tasks";
import { issueInvoice, markReminderSent } from "./billing";
import { archiveInvoicePdf } from "./pdf";
import { mutate, read } from "./_base";

/**
 * Devis accepté → chantier : reprend client, adresse, montant (budget = coût estimé),
 * prépare une tâche par section du devis, et relie le devis au chantier.
 */
export async function createSiteFromQuote(ctx: Ctx, quoteId: string) {
  requirePerm(ctx, "sites.write");
  const { quote, client, lines } = await read(ctx, async (tx) => {
    const [quote] = await tx.select().from(quotes).where(and(eq(quotes.id, quoteId), isNull(quotes.deletedAt)));
    if (!quote) throw notFound("Devis");
    const [client] = await tx.select().from(clients).where(eq(clients.id, quote.clientId));
    const lines = await tx.select().from(quoteLines).where(eq(quoteLines.quoteId, quoteId));
    return { quote, client, lines };
  });
  if (quote.siteId) {
    const existing = await read(ctx, (tx) => tx.select().from(sites).where(eq(sites.id, quote.siteId!)));
    return { site: existing[0], created: false, tasks: 0 };
  }
  if (quote.status !== "accepted") throw new AppError("Le devis n'est pas accepté", "conflict");
  const site = await createSite(ctx, {
    clientId: quote.clientId,
    name: quote.title,
    address: client?.address,
    city: client?.city,
    postalCode: client?.postalCode,
    budgetCents: quote.estimatedCostCents || null,
    quoteId: quote.id,
    status: "planned",
  });
  await mutate(ctx, (tx) => tx.update(quotes).set({ siteId: site.id }).where(eq(quotes.id, quoteId)));
  // Une tâche par section (ou par ligne si pas de sections), dans la limite du raisonnable.
  const sections = [...new Set(lines.map((l) => l.section).filter(Boolean))] as string[];
  const titles = (sections.length ? sections : lines.map((l) => l.label)).slice(0, 30);
  for (const title of titles) await createTask(ctx, { siteId: site.id, title });
  return { site, created: true, tasks: titles.length };
}

/**
 * Relance de facture impayée (J+7, J+14). Prépare le texte ; l'envoie seulement si un fournisseur email est branché.
 * S'arrête si la facture est payée.
 */
export async function sendInvoiceReminder(ctx: Ctx, invoiceId: string) {
  requirePerm(ctx, "invoices.read");
  const data = await read(ctx, async (tx) => {
    const [inv] = await tx.select().from(invoices).where(eq(invoices.id, invoiceId));
    if (!inv) throw notFound("Facture");
    const [client] = await tx.select().from(clients).where(eq(clients.id, inv.clientId));
    return { inv, client };
  });
  const { inv, client } = data;
  if (!["issued", "partially_paid"].includes(inv.status)) return { skipped: true, reason: "Facture réglée ou non émise : relance annulée" };
  if (inv.remindersSent >= 2) {
    await mutate(ctx, async (tx) => notify(tx, ctx.companyId, [ctx.userId], { type: "invoice_difficulty", title: `Facture ${inv.number} toujours impayée après 2 relances`, link: `/invoices/${inv.id}`, priority: 1 }));
    return { skipped: true, reason: "Deux relances déjà faites : patron prévenu" };
  }
  const remaining = ((inv.totalTtcCents - inv.paidCents) / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
  const n = inv.remindersSent + 1;
  const text = [
    `Bonjour${client?.contactName ? ` ${client.contactName}` : ""},`,
    "",
    n === 1
      ? `Sauf erreur de notre part, la facture ${inv.number} arrivée à échéance le ${inv.dueDate} reste à régler (${remaining}). Pourriez-vous vérifier de votre côté ?`
      : `Nous revenons vers vous au sujet de la facture ${inv.number} (échéance ${inv.dueDate}), toujours en attente de règlement (${remaining}). Merci de nous indiquer quand le paiement pourra être effectué.`,
    "",
    "Si le règlement est déjà parti, merci de ne pas tenir compte de ce message.",
    "",
    "Cordialement,",
    ctx.companyName,
  ].join("\n");
  const result = client?.email ? await sendEmail({ to: client.email, subject: `Facture ${inv.number} – relance`, text, companyId: ctx.companyId }) : ({ sent: false, reason: "Client sans adresse email" } as const);
  if (result.sent) await markReminderSent(ctx, invoiceId);
  else await mutate(ctx, async (tx) => notify(tx, ctx.companyId, [ctx.userId], { type: "reminder_draft", title: `Relance ${n} prête pour la facture ${inv.number}`, body: `${result.reason}.\n\n${text}`, link: `/invoices/${inv.id}` }));
  return { reminder: n, sent: result.sent, detail: result.sent ? "Relance envoyée" : result.reason, text };
}

/** Émission + archivage de l'exemplaire PDF. Un échec d'archivage n'annule pas l'émission (il est rejouable). */
export async function issueInvoiceWithPdf(ctx: Ctx, id: string) {
  const inv = await issueInvoice(ctx, id);
  await archiveInvoicePdf(ctx, id).catch((e) => console.error("[pdf] archivage facture", id, e));
  return inv;
}
