import "server-only";
import { and, asc, eq, gt, isNull, ne } from "drizzle-orm";
import { withSystem } from "../db";
import { clients, companies, invoices, quotes } from "../db/schema";
import { notify } from "../events/processor";
import { AppError } from "../lib/errors";
import type { Ctx } from "../permissions";
import { sendEmail } from "../integrations/email";
import { leaders } from "./auto-send";
import { depositTotal, getQuote, invoiceFromQuote, issueInvoice } from "./billing";
import { cardPaymentsOpen, cardReady, payToken } from "./invoice-payments";
import { byToken, linkCtx, quoteLink } from "./signing";
import { read, today } from "./_base";
import { depositFrom } from "@/lib/signing";
import { dateFr, euros } from "@/lib/format";

/**
 * Acompte payé par le client juste après la signature du devis (D-072). La facture d'acompte est créée quand il appuie sur « Payer ».
 * Contrat signé chez un particulier : la loi interdit tout paiement avant 7 jours (C. conso. L221-10), la date s'affiche à la place.
 */
const depositInvoice = (ctx: Ctx, quoteId: string) =>
  read(ctx, async (tx) => (await tx.select().from(invoices).where(and(eq(invoices.quoteId, quoteId), eq(invoices.kind, "deposit"), ne(invoices.status, "cancelled"))).orderBy(asc(invoices.createdAt)).limit(1))[0] ?? null);

/** Ce que le client doit payer maintenant pour ce devis accepté, ou null. */
export async function depositInfo(ctx: Ctx, quoteId: string) {
  const { quote: q, client, lines } = await getQuote(ctx, quoteId);
  if (q.status !== "accepted" || !q.depositPercent) return null;
  // Sans carte ni IBAN, le client n'aurait aucun moyen de payer.
  if (!ctx.settings.legal?.iban && !(await read(ctx, (tx) => cardReady(tx, ctx.companyId)))) return null;
  const inv = await depositInvoice(ctx, quoteId), from = depositFrom(q, client.kind);
  const cents = inv ? inv.totalTtcCents : depositTotal(ctx, q, lines);
  return cents < 50 ? null : { cents, percent: q.depositPercent, paid: inv?.status === "paid", from: from > today() ? from : null };
}
export type DepositInfo = NonNullable<Awaited<ReturnType<typeof depositInfo>>>;

/** Prépare la facture d'acompte et rend la page où la payer. Appuyer deux fois rend la même facture. */
export async function payDeposit(token: string) {
  const r = await byToken(token);
  if (!r) throw new AppError("Ce lien n'est plus valide", "invalid");
  const ctx = await linkCtx(r.company.id, "paiement"), d = await depositInfo(ctx, r.quote.id);
  if (!d || d.paid) throw new AppError(d ? "L'acompte est déjà réglé, merci" : "Aucun acompte n'est à payer pour ce devis", "conflict");
  if (d.from) throw new AppError(`Vous pourrez payer l'acompte à partir du ${dateFr(d.from)}`, "conflict");
  try {
    const inv = await invoiceFromQuote(ctx, r.quote.id, { kind: "deposit", once: true });
    if (inv.status === "draft") await issueInvoice(ctx, inv.id);
    return payToken(inv.id);
  } catch (e) {
    if (!(e instanceof AppError)) throw e;
    // Deux appuis au même instant : l'autre l'a déjà émise.
    const inv = await depositInvoice(ctx, r.quote.id);
    if (inv && inv.status !== "draft") return payToken(inv.id);
    await withSystem(async (tx) => notify(tx, ctx.companyId, await leaders(tx, ctx.companyId), { type: "invoice_difficulty", title: `Devis ${r.quote.number} : l'acompte ne peut pas être payé`, body: `Votre client a voulu payer. ${e.message}`, link: inv ? `/invoices/${inv.id}` : `/quotes/${r.quote.id}`, priority: 1 }));
    throw new AppError("L'entreprise doit d'abord compléter sa facture d'acompte. Elle vient d'être prévenue", "conflict");
  }
}

export const markDepositAsked = (quoteId: string) => withSystem((tx) => tx.update(quotes).set({ depositAskedAt: new Date() }).where(and(eq(quotes.id, quoteId), isNull(quotes.depositAskedAt))).returning({ id: quotes.id }));

/** Le délai de 7 jours est passé : le client reçoit le lien de l'acompte, une seule fois. */
export async function askDeposits(hour = Number(new Date().toLocaleString("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: "Europe/Paris" }))) {
  if (!cardPaymentsOpen() || hour < 8 || hour >= 20) return;
  const rows = await withSystem((tx) => tx.select({ q: quotes, c: clients, co: companies }).from(quotes).innerJoin(clients, eq(clients.id, quotes.clientId)).innerJoin(companies, eq(companies.id, quotes.companyId))
    .where(and(eq(quotes.status, "accepted"), gt(quotes.depositPercent, 0), isNull(quotes.depositAskedAt), isNull(quotes.deletedAt), gt(quotes.acceptedAt, new Date(Date.now() - 30 * 86_400_000)), eq(companies.status, "active"))).orderBy(asc(quotes.acceptedAt)).limit(200));
  for (const { q, c, co } of rows) {
    if (depositFrom(q, c.kind) > today()) continue;
    try {
      const d = await depositInfo(await linkCtx(co.id, "paiement"), q.id);
      if (!d) continue;
      if (!(await markDepositAsked(q.id)).length || d.paid || !c.email) continue;
      const sent = await sendEmail({
        to: c.email, companyId: co.id, requested: true,
        subject: `Votre acompte pour le devis ${q.number} - ${co.name}`,
        text: `Bonjour,\n\nVous avez accepté le devis ${q.number} (« ${q.title} »). L'acompte de ${d.percent} %, soit ${euros(d.cents)}, peut maintenant être payé ici :\n${quoteLink(q.id)}\n\nUne question ? Répondez à ce message.\n\n${co.legalName || co.name}`,
      });
      if (!sent.sent) await withSystem(async (tx) => notify(tx, co.id, await leaders(tx, co.id), { type: "invoice_difficulty", title: `Devis ${q.number} : demande d'acompte non partie`, body: `${sent.reason}. Envoyez le lien du devis à votre client.`, link: `/quotes/${q.id}` }));
    } catch (e) { console.error("[acompte]", q.id, e); }
  }
}
