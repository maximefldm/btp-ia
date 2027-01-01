import "server-only";
import { z } from "zod";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { clients, companies, invoiceReminders, invoices, memberships, payments, quotes, type NoticeLetter } from "../db/schema";
import { record } from "../events/record";
import { notify } from "../events/processor";
import { can, requirePerm, type Ctx } from "../permissions";
import { AppError, forbidden, notFound } from "../lib/errors";
import { sendEmail } from "../integrations/email";
import { mergePdf, renderCaseCover, renderNotice, type InvoiceRef } from "../pdf/notice-pdf";
import { dateFr, euros } from "@/lib/format";
import { dueNow } from "@/lib/progress-billing";
import { REMINDER_DEFAULTS, claimOf, timeLimit, type ReminderDelays } from "@/lib/recovery";
import { addDays } from "@/lib/workdays";
import { getInvoice } from "./billing";
import { payLinkFor, paymentPending } from "./invoice-payments";
import { clientInfo, companyInfo, invoicePdf, quotePdf } from "./pdf";
import { mutate, parse, read, today, zDate, zOptText } from "./_base";

export const delaysOf = (ctx: Ctx): ReminderDelays => ({ ...REMINDER_DEFAULTS, ...ctx.settings.reminders });

const delaysInput = z
  .object({ first: z.number().int().min(1).max(90), second: z.number().int().min(2).max(120), notice: z.number().int().min(3).max(180), deadline: z.number().int().min(8).max(60) })
  .refine((d) => d.first < d.second && d.second < d.notice, "Chaque étape doit venir après la précédente");

export async function saveReminderDelays(ctx: Ctx, input: z.input<typeof delaysInput>) {
  if (!["owner", "admin"].includes(ctx.role)) throw forbidden("Réservé au patron et aux administrateurs");
  const reminders = parse(delaysInput, input);
  return mutate(ctx, async (tx) => {
    await tx.update(companies).set({ settings: sql`${companies.settings} || ${JSON.stringify({ reminders })}::jsonb` }).where(eq(companies.id, ctx.companyId));
    await record(tx, ctx, { type: "company.settings_updated", entityType: "company", entityId: ctx.companyId, payload: { keys: ["reminders"] } });
  });
}

/** Reprise manuelle des relances après une réponse du client. */
export async function resumeReminders(ctx: Ctx, invoiceId: string) {
  requirePerm(ctx, "invoices.write");
  await mutate(ctx, async (tx) => {
    await tx.update(invoices).set({ remindersPausedAt: null }).where(eq(invoices.id, invoiceId));
    await record(tx, ctx, { type: "invoice.reminders_resumed", entityType: "invoice", entityId: invoiceId });
  });
}

/** Où en est le recouvrement d'une facture : somme réclamable, envois faits, étape suivante. */
export async function recovery(ctx: Ctx, invoiceId: string) {
  const { invoice: i, client } = await getInvoice(ctx, invoiceId);
  const history = await read(ctx, (tx) => tx.select().from(invoiceReminders).where(eq(invoiceReminders.invoiceId, i.id)).orderBy(asc(invoiceReminders.sentOn), asc(invoiceReminders.createdAt)));
  const due = dueNow(i);
  const open = ["issued", "partially_paid"].includes(i.status) && i.kind !== "credit_note" && due.cents > 0;
  const late = open && !!due.since && due.since < today();
  const pro = client.kind === "company";
  const notice = history.filter((h) => h.level === 3).at(-1) ?? null;
  return {
    number: i.number, client: client.name, pro, late, paused: !!i.remindersPausedAt, sent: i.remindersSent,
    since: due.since,
    claim: late ? claimOf({ remainingCents: due.cents, since: due.since!, on: today(), pro, rateText: ctx.settings.legal?.latePenaltyRate }) : null,
    delays: delaysOf(ctx),
    history: history.map((h) => ({ id: h.id, level: h.level, channel: h.channel, sentOn: h.sentOn, recipient: h.recipient, trackingNumber: h.trackingNumber, deadlineOn: h.deadlineOn })),
    notice: notice && { id: notice.id, sentOn: notice.sentOn, deadlineOn: notice.deadlineOn, expired: !!notice.deadlineOn && notice.deadlineOn < today() },
    timeLimit: due.since ? timeLimit(due.since, pro) : null,
  };
}

const leadersOf = (ctx: Ctx) => read(ctx, (tx) => tx.select({ u: memberships.userId }).from(memberships).where(and(eq(memberships.companyId, ctx.companyId), inArray(memberships.role, ["owner", "admin"]), eq(memberships.status, "active"))));

/**
 * Relance d'une facture impayée : rappel, puis relance ferme, envoyés si une boîte mail est branchée.
 * Ensuite vient la mise en demeure : préparée, jamais envoyée sans la relecture d'une personne.
 */
export async function sendInvoiceReminder(ctx: Ctx, invoiceId: string) {
  requirePerm(ctx, "invoices.read");
  const { inv, client } = await read(ctx, async (tx) => {
    const [inv] = await tx.select().from(invoices).where(eq(invoices.id, invoiceId));
    if (!inv) throw notFound("Facture");
    const [client] = await tx.select().from(clients).where(eq(clients.id, inv.clientId));
    return { inv, client };
  });
  if (inv.kind === "credit_note" || !["issued", "partially_paid"].includes(inv.status)) return { skipped: true, reason: "Facture réglée ou non émise : relance annulée" };
  if (inv.remindersPausedAt) return { skipped: true, reason: "Relances suspendues : le client a répondu. Reprenez-les depuis la facture si besoin." };
  // La retenue de garantie n'est réclamée qu'une fois libérée.
  const due = dueNow(inv);
  if (!due.cents) return { skipped: true, reason: "Il ne reste que la retenue de garantie, pas encore exigible : aucune relance" };
  if (await paymentPending(ctx, inv.id)) return { skipped: true, reason: "Un paiement en ligne est en cours de vérification : aucune relance" };
  if (inv.remindersSent >= 2) {
    const leaders = await leadersOf(ctx);
    const already = await read(ctx, (tx) => tx.select({ id: invoiceReminders.id }).from(invoiceReminders).where(and(eq(invoiceReminders.invoiceId, inv.id), eq(invoiceReminders.level, 3))).limit(1));
    if (already.length) return { skipped: true, reason: "Mise en demeure déjà envoyée : attendez la fin du délai, puis ouvrez le dossier depuis la facture" };
    // La mise en demeure attend son heure : pas avant le délai réglé.
    if (due.since && addDays(due.since, delaysOf(ctx).notice) > today()) return { skipped: true, reason: `Deux relances déjà faites. Mise en demeure possible dès maintenant depuis la facture, proposée le ${dateFr(addDays(due.since, delaysOf(ctx).notice))}` };
    await mutate(ctx, (tx) => notify(tx, ctx.companyId, leaders.map((l) => l.u), { type: "invoice_difficulty", title: `${client?.name ?? "Client"} : mise en demeure prête à relire`, body: `La facture ${inv.number} (${euros(due.cents)}) reste impayée après deux relances. Relisez la lettre, puis envoyez-la.`, link: `/invoices/${inv.id}/notice`, priority: 1 }));
    return { skipped: true, reason: "Deux relances déjà faites : mise en demeure prête à relire, patron prévenu" };
  }
  const remaining = euros(due.cents), payUrl = await payLinkFor(ctx, inv);
  const n = inv.remindersSent + 1;
  const text = [
    `Bonjour${client?.contactName ? ` ${client.contactName}` : ""},`,
    "",
    n === 1
      ? `Sauf erreur de notre part, la facture ${inv.number} arrivée à échéance le ${dateFr(due.since)} reste à régler (${remaining}). Pourriez-vous vérifier de votre côté ?`
      : `La facture ${inv.number}, échue le ${dateFr(due.since)}, reste impayée malgré notre premier message (${remaining}). Merci de la régler sous huit jours, ou de nous dire ce qui bloque : nous trouverons une solution ensemble. Sans réponse, nous devrons vous adresser une mise en demeure.`,
    ...(payUrl ? ["", `Vous pouvez la payer en ligne ici, en deux minutes : ${payUrl}`] : []),
    "",
    "Si le règlement est déjà parti, merci de ne pas tenir compte de ce message.",
    "",
    "Cordialement,",
    ctx.companyName,
  ].join("\n");
  const result = client?.email ? await sendEmail({ to: client.email, subject: `Facture ${inv.number} – relance`, text, companyId: ctx.companyId }) : ({ sent: false, reason: "Client sans adresse email" } as const);
  if (result.sent)
    await mutate(ctx, async (tx) => {
      await tx.update(invoices).set({ remindersSent: sql`${invoices.remindersSent} + 1`, lastReminderAt: new Date() }).where(eq(invoices.id, invoiceId));
      await tx.insert(invoiceReminders).values({ companyId: ctx.companyId, invoiceId, level: n, channel: "email", recipient: client!.email, text, sentOn: today(), createdBy: ctx.userId });
      await record(tx, ctx, { type: "invoice.reminder_sent", entityType: "invoice", entityId: invoiceId, payload: { count: n } });
    });
  else await mutate(ctx, async (tx) => notify(tx, ctx.companyId, [ctx.userId], { type: "reminder_draft", title: `Relance ${n} prête pour la facture ${inv.number}`, body: `${result.reason}.\n\n${text}`, link: `/invoices/${inv.id}` }));
  return { reminder: n, sent: result.sent, detail: result.sent ? "Relance envoyée" : result.reason, text };
}

// ---------- Mise en demeure ----------

const draftInput = z.object({ deadlineDays: z.number().int().min(8, "Laissez au moins 8 jours").max(60), penalties: z.boolean().default(true), extra: zOptText(1500), channel: z.enum(["email", "registered", "hand"]).default("registered") });

async function draft(ctx: Ctx, id: string, input: z.input<typeof draftInput>, on = today()) {
  const d = parse(draftInput, input);
  const r = await recovery(ctx, id);
  if (!r.late || !r.claim) throw new AppError("Rien n'est en retard sur cette facture", "conflict");
  if (on <= r.since!) throw new AppError("Cette date est avant l'échéance de la facture", "invalid");
  // Pénalités arrêtées au jour de la lettre, même si on l'enregistre plus tard.
  const full = claimOf({ remainingCents: r.claim.remainingCents, since: r.since!, on, pro: r.pro, rateText: ctx.settings.legal?.latePenaltyRate });
  const claim = r.pro && !d.penalties ? { ...full, penaltyCents: 0, feeCents: 0, totalCents: full.remainingCents } : full;
  const letter: NoticeLetter = { channel: d.channel, date: on, signer: ctx.userName, deadlineDays: d.deadlineDays, since: r.since!, claim, pro: r.pro, extra: d.extra ?? null, reminders: r.history.filter((h) => h.level < 3).map((h) => h.sentOn) };
  return { letter, r };
}

async function partyOf(ctx: Ctx, id: string) {
  const { invoice: i, client, siteName, quote } = await getInvoice(ctx, id);
  const ref: InvoiceRef = { number: i.number ?? "", title: i.title, issueDate: i.issueDate, dueDate: i.dueDate, totalTtcCents: i.totalTtcCents, siteName };
  return { party: { company: await companyInfo(ctx), client: clientInfo(client) }, ref, invoice: i, client, quote };
}

/** Lettre + copie de la facture. Sans `reminderId`, aperçu de la lettre à envoyer ; avec, l'exemplaire parti. */
export async function noticePdf(ctx: Ctx, id: string, o: { reminderId?: string } & Partial<z.input<typeof draftInput>> = {}) {
  requirePerm(ctx, "invoices.issue");
  const { party, ref } = await partyOf(ctx, id);
  let letter: NoticeLetter;
  if (o.reminderId) {
    const [row] = await read(ctx, (tx) => tx.select().from(invoiceReminders).where(and(eq(invoiceReminders.id, o.reminderId!), eq(invoiceReminders.invoiceId, id))));
    if (!row?.letter) throw notFound("Mise en demeure");
    letter = row.letter;
  } else letter = (await draft(ctx, id, { deadlineDays: delaysOf(ctx).deadline, ...o })).letter;
  const title = `Mise en demeure ${ref.number}`;
  return { bytes: await mergePdf([await renderNotice(party, ref, letter), (await invoicePdf(ctx, id)).bytes], title), filename: `${title}.pdf` };
}

const noticeInput = draftInput.extend({
  to: z.string().trim().toLowerCase().optional(),
  sentOn: zDate.optional(),
  trackingNumber: z.string().trim().max(40).nullish(),
});

/** Envoi par email, ou enregistrement d'un recommandé ou d'une remise en main propre faits par la personne. */
export async function sendNotice(ctx: Ctx, id: string, input: z.input<typeof noticeInput>) {
  requirePerm(ctx, "invoices.issue");
  const d = parse(noticeInput, input);
  const sentOn = d.channel === "email" ? today() : (d.sentOn ?? today());
  if (sentOn > today()) throw new AppError("La date d'envoi ne peut pas être dans le futur", "invalid");
  const { letter, r } = await draft(ctx, id, d, sentOn);
  const { ref, client } = await partyOf(ctx, id);
  if (d.channel === "email") {
    const to = z.email().safeParse(d.to || client.email);
    if (!to.success) throw new AppError("Indiquez l'adresse email du client", "invalid");
    const pdf = await noticePdf(ctx, id, d);
    const text = `Madame, Monsieur,\n\nVous trouverez ci-jointe une mise en demeure concernant la facture ${ref.number}, avec une copie de cette facture. Nous vous demandons de régler ${euros(letter.claim.totalCents)} sous ${d.deadlineDays} jours.\n\nCordialement,\n${ctx.userName}\n${ctx.companyName}`;
    const sent = await sendEmail({ to: to.data, subject: `Mise en demeure de payer, facture ${ref.number}`, text, attachment: pdf, companyId: ctx.companyId });
    if (!sent.sent) throw new AppError(`Email non parti. ${sent.reason}`, "invalid");
    d.to = to.data;
  }
  const deadlineOn = addDays(sentOn, d.deadlineDays + (d.channel === "registered" ? 3 : 0)); // recommandé : trois jours pour arriver
  await mutate(ctx, async (tx) => {
    await tx.insert(invoiceReminders).values({ companyId: ctx.companyId, invoiceId: id, level: 3, channel: d.channel, recipient: d.channel === "email" ? d.to : client.name, letter, trackingNumber: d.channel === "registered" ? d.trackingNumber || null : null, deadlineOn, sentOn, createdBy: ctx.userId });
    await tx.update(invoices).set({ lastReminderAt: new Date() }).where(eq(invoices.id, id));
    await record(tx, ctx, { type: "invoice.notice_sent", entityType: "invoice", entityId: id, payload: { number: r.number, channel: d.channel, totalCents: letter.claim.totalCents, deadlineOn } });
  });
  return { deadlineOn, channel: d.channel };
}

const CHANNEL: Record<string, string> = { email: "par email", registered: "en recommandé", hand: "remise en main propre" };
export const LEVEL: Record<number, string> = { 1: "Rappel", 2: "Relance ferme", 3: "Mise en demeure" };
export const reminderText = (h: { level: number; channel: string; trackingNumber?: string | null }) => `${LEVEL[h.level]} ${CHANNEL[h.channel] ?? ""}${h.trackingNumber ? `, n° ${h.trackingNumber}` : ""}`;

/** Dossier complet pour un commissaire de justice, un avocat ou le tribunal : résumé, devis accepté, facture, mises en demeure. */
export async function casePdf(ctx: Ctx, id: string) {
  requirePerm(ctx, "invoices.issue");
  const { party, ref, invoice: i, quote } = await partyOf(ctx, id);
  const r = await recovery(ctx, id);
  if (!r.claim || !r.timeLimit) throw new AppError("Rien n'est en retard sur cette facture", "conflict");
  const { rows, paid, accepted } = await read(ctx, async (tx) => ({
    rows: await tx.select().from(invoiceReminders).where(eq(invoiceReminders.invoiceId, id)).orderBy(asc(invoiceReminders.sentOn)),
    paid: await tx.select().from(payments).where(eq(payments.invoiceId, id)).orderBy(asc(payments.paidOn)),
    accepted: quote ? (await tx.select({ at: quotes.acceptedAt, status: quotes.status }).from(quotes).where(eq(quotes.id, quote.id)))[0] : undefined,
  }));
  const withQuote = !!quote && accepted?.status === "accepted" && can(ctx, "quotes.read");
  const notices = rows.filter((x) => x.letter);
  const facts = [
    ...(withQuote && accepted!.at ? [{ on: accepted!.at.toISOString().slice(0, 10), text: `Devis ${quote!.number} accepté` }] : []),
    ...(i.issueDate ? [{ on: i.issueDate, text: `Facture ${i.number} émise, ${euros(i.totalTtcCents)} TTC` }] : []),
    ...paid.map((p) => ({ on: p.paidOn, text: `Paiement reçu, ${euros(p.amountCents)}` })),
    { on: r.since!, text: "Date de paiement prévue" },
    ...rows.map((x) => ({ on: x.sentOn, text: reminderText(x) })),
  ].sort((a, b) => a.on.localeCompare(b.on));
  const pieces = [...(withQuote ? [`Devis ${quote!.number}`] : []), `Facture ${i.number}`, ...notices.map((n) => `Mise en demeure du ${dateFr(n.sentOn)}`)];
  const parts = [
    await renderCaseCover(party, ref, { claim: r.claim, on: today(), facts, pieces, limit: r.timeLimit }),
    ...(withQuote ? [(await quotePdf(ctx, quote!.id, { final: true })).bytes] : []),
    (await invoicePdf(ctx, id)).bytes,
    ...(await Promise.all(notices.map((n) => renderNotice(party, ref, n.letter!)))),
  ];
  const title = `Dossier ${ref.number}`;
  return { bytes: await mergePdf(parts, title), filename: `${title}.pdf` };
}
