import "server-only";
import { z } from "zod";
import { quoteExpired, dateFr, euros } from "@/lib/format";
import { depositFrom } from "@/lib/signing";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { clients, memberships, paymentSchedules, priceItems, quoteLines, quotes, sites } from "../db/schema";
import { record } from "../events/record";
import { requirePerm, type Ctx } from "../permissions";
import { AppError, notFound } from "../lib/errors";
import { sendEmail } from "../integrations/email";
import { notify } from "../events/processor";
import { createSite } from "./sites";
import { createTask } from "./tasks";
import { getInvoice, getQuote, issueInvoice, setQuoteStatus } from "./billing";
import { quoteLink } from "./signing";
import { archiveInvoicePdf, invoicePdf, quotePdf } from "./pdf";
import { mutate, parse, read, zText } from "./_base";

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
  // Heures estimées d'après la base de prix : elles servent au planning automatique et à la charge des équipes.
  const minutes = await read(ctx, async (tx) => {
    const ids = lines.map((l) => l.priceItemId).filter(Boolean) as string[];
    const rows = ids.length ? await tx.select({ id: priceItems.id, m: priceItems.estimatedMinutes }).from(priceItems).where(inArray(priceItems.id, ids)) : [];
    return new Map(rows.map((r) => [r.id, r.m ?? 0]));
  });
  for (const title of titles) {
    const mine = lines.filter((l) => (sections.length ? l.section : l.label) === title);
    const hours = Math.round((mine.reduce((s, l) => s + (l.priceItemId ? (minutes.get(l.priceItemId) ?? 0) * l.quantity : 0), 0) / 60) * 10) / 10;
    await createTask(ctx, { siteId: site.id, title, estimatedHours: hours > 0 && hours <= 10000 ? hours : null });
  }

  // Échéances financières : acompte à la commande, solde à la réception (modifiable ensuite).
  const depositRate = Math.min(Math.max(Number(quote.depositPercent ?? ctx.settings.depositPercent ?? 30), 0), 100);
  const ttc = quote.totalTtcCents ?? 0;
  const schedule = depositRate > 0 && depositRate < 100
    ? [
        { label: `Acompte ${depositRate} % à la commande`, percent: depositRate, amountCents: Math.round((ttc * depositRate) / 100), dueDate: depositFrom(quote, client?.kind ?? "company") },
        { label: `Solde ${100 - depositRate} % à la réception des travaux`, percent: 100 - depositRate, amountCents: ttc - Math.round((ttc * depositRate) / 100), dueDate: null },
      ]
    : [{ label: "Paiement à la réception des travaux", percent: 100, amountCents: ttc, dueDate: null }];

  // Besoins matériels : lignes du devis rattachées à un article « matériau » de la base de prix.
  const materials = await read(ctx, async (tx) => {
    const ids = lines.map((l) => l.priceItemId).filter(Boolean) as string[];
    const mats = ids.length ? await tx.select({ id: priceItems.id }).from(priceItems).where(and(inArray(priceItems.id, ids), eq(priceItems.kind, "material"))) : [];
    const set = new Set(mats.map((m) => m.id));
    return lines.filter((l) => l.priceItemId && set.has(l.priceItemId)).map((l) => `${l.label} : ${l.quantity} ${l.unit}`);
  });

  await mutate(ctx, async (tx) => {
    await tx.insert(paymentSchedules).values(schedule.map((e) => ({ ...e, companyId: ctx.companyId, siteId: site.id, quoteId: quote.id })));
    const leaders = await tx.select({ u: memberships.userId }).from(memberships).where(and(eq(memberships.companyId, ctx.companyId), inArray(memberships.role, ["owner", "admin"]), eq(memberships.status, "active")));
    const body = [
      `Chantier « ${site.name} » créé avec son dossier documentaire et ${titles.length} tâche(s).`,
      `Échéances : ${schedule.map((e) => e.label).join(" ; ")}.`,
      materials.length ? `Matériel à prévoir : ${materials.slice(0, 15).join(" ; ")}.` : "Aucun matériau identifié dans la base de prix : vérifiez les besoins.",
      "Prochaine étape : affecter l'équipe et dater les tâches (l'assistant peut proposer un planning).",
    ].join("\n");
    await notify(tx, ctx.companyId, leaders.map((l) => l.u), { type: "automation.site_from_quote", title: `Devis ${quote.number ?? ""} accepté : chantier prêt`, body, link: `/sites/${site.id}` });
    await record(tx, ctx, { type: "site.prepared_from_quote", entityType: "site", entityId: site.id, payload: { quoteId: quote.id, tasks: titles.length, materials: materials.length } });
  });
  return { site, created: true, tasks: titles.length, schedule: schedule.map((e) => e.label), materials };
}

/** Échéancier d'un chantier (créé à l'acceptation du devis). */
export async function siteSchedule(ctx: Ctx, siteId: string) {
  requirePerm(ctx, "invoices.read");
  return read(ctx, (tx) => tx.select().from(paymentSchedules).where(eq(paymentSchedules.siteId, siteId)).orderBy(paymentSchedules.createdAt));
}

const greeting = (c: { contactName: string | null; name: string; kind: string }) => `Bonjour${c.contactName ? ` ${c.contactName}` : c.kind === "individual" ? ` ${c.name}` : ""},`;
const signature = (ctx: Ctx) => `Cordialement,\n${ctx.userName}\n${ctx.companyName}`;

/** Texte proposé avant l'envoi : la personne le relit et le modifie. */
export const quoteEmailText = (ctx: Ctx, q: { id: string; number: string; title: string; totalTtcCents: number; validUntil: string | null }, client: Parameters<typeof greeting>[0]) =>
  `${greeting(client)}\n\nVoici notre devis ${q.number} pour « ${q.title} », d'un montant de ${euros(q.totalTtcCents)} TTC${q.validUntil ? `. Il est valable jusqu'au ${dateFr(q.validUntil)}` : ""}.\n\nVous pouvez le lire et le signer en ligne ici :\n${quoteLink(q.id)}\n\nVous préférez le papier ? Renvoyez-le signé avec la mention « Bon pour accord ». Pour toute question, répondez simplement à cet email.\n\n${signature(ctx)}`;
export const invoiceEmailText = (ctx: Ctx, i: { number: string | null; title: string; kind: string; totalTtcCents: number; retentionCents: number; dueDate: string | null }, client: Parameters<typeof greeting>[0], payUrl?: string | null) =>
  i.kind === "credit_note"
    ? `${greeting(client)}\n\nVoici l'avoir ${i.number}, d'un montant de ${euros(Math.abs(i.totalTtcCents))} TTC.\n\n${signature(ctx)}`
    : `${greeting(client)}\n\nVoici la facture ${i.number} (${i.title}), d'un montant de ${euros(i.totalTtcCents)} TTC${i.retentionCents ? `, dont ${euros(i.retentionCents)} de retenue de garantie : ${euros(i.totalTtcCents - i.retentionCents)} à payer maintenant` : ""}${i.dueDate ? `, à régler avant le ${dateFr(i.dueDate)}` : ""}.${payUrl ? `\n\nVous pouvez la payer en ligne ici, par carte ou par virement :\n${payUrl}` : ""}\n\n${signature(ctx)}`;

const sendInput = z.object({ to: z.string().trim().toLowerCase().pipe(z.email()), message: zText(5000) });

/** Adresse saisie au moment de l'envoi : gardée sur la fiche si le client n'en avait pas. */
async function deliver(ctx: Ctx, client: { id: string; email: string | null }, mail: { to: string; subject: string; text: string; attachment: { filename: string; bytes: Uint8Array } }) {
  const r = await sendEmail({ ...mail, companyId: ctx.companyId });
  if (!r.sent) throw new AppError(`Email non parti. ${r.reason}`, "invalid");
  if (!client.email) await mutate(ctx, (tx) => tx.update(clients).set({ email: mail.to }).where(eq(clients.id, client.id)));
}

/** Envoie le devis en PDF au client, puis le marque « envoyé ». Rien ne change si l'email ne part pas. */
export async function sendQuoteByEmail(ctx: Ctx, id: string, input: z.input<typeof sendInput>) {
  requirePerm(ctx, "quotes.send");
  const d = parse(sendInput, input);
  const { quote: q, client, lines } = await getQuote(ctx, id);
  if (!lines.length) throw new AppError("Ce devis est vide : ajoutez au moins une ligne", "invalid");
  if (q.status !== "accepted" && quoteExpired(q)) throw new AppError("La date de validité est dépassée : prolongez le devis avant de l'envoyer", "conflict");
  const pdf = await quotePdf(ctx, id, { final: true });
  await deliver(ctx, client, { to: d.to, subject: `Devis ${q.number} - ${ctx.companyName}`, text: d.message, attachment: pdf });
  if (["draft", "refused", "expired"].includes(q.status)) await setQuoteStatus(ctx, id, "sent");
  await mutate(ctx, (tx) => record(tx, ctx, { type: "quote.emailed", entityType: "quote", entityId: id, payload: { number: q.number } }));
}

export async function sendInvoiceByEmail(ctx: Ctx, id: string, input: z.input<typeof sendInput>) {
  requirePerm(ctx, "invoices.issue");
  const d = parse(sendInput, input);
  const { invoice: i, client } = await getInvoice(ctx, id);
  if (i.status === "draft") throw new AppError("Émettez la facture avant de l'envoyer", "conflict");
  const pdf = await invoicePdf(ctx, id);
  await deliver(ctx, client, { to: d.to, subject: `${i.kind === "credit_note" ? "Avoir" : "Facture"} ${i.number} - ${ctx.companyName}`, text: d.message, attachment: pdf });
  await mutate(ctx, (tx) => record(tx, ctx, { type: "invoice.emailed", entityType: "invoice", entityId: id, payload: { number: i.number } }));
}

/** Émission + archivage de l'exemplaire PDF. Un échec d'archivage n'annule pas l'émission (il est rejouable). */
export async function issueInvoiceWithPdf(ctx: Ctx, id: string, legal?: Parameters<typeof issueInvoice>[2]) {
  const inv = await issueInvoice(ctx, id, legal);
  await archiveInvoicePdf(ctx, id).catch((e) => console.error("[pdf] archivage facture", id, e));
  return inv;
}
