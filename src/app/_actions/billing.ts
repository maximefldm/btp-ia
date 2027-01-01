"use server";
import { issueInvoiceWithPdf, sendInvoiceByEmail, sendQuoteByEmail } from "@/server/services/flows";
import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import * as billing from "@/server/services/billing";
import * as reminders from "@/server/services/reminders";
import * as templates from "@/server/services/quote-templates";
import { linkOpportunityQuote } from "@/server/services/crm";
import * as finance from "@/server/services/finance";
import { AppError } from "@/server/lib/errors";
import { cents, num, str, type ActionState } from "@/lib/forms";
import { dateFr } from "@/lib/format";
import { run } from "./run";

type Line = { label: string; unit: string; quantity: number; unitPriceCents: number; unitCostCents?: number | null; vatRate: number; section?: string | null; kind?: "labor" | "material" | "equipment" | "subcontracting" | null; priceItemId?: string | null; priceStatus?: "confirmed" | "estimate" | "missing" };
function parseLines(fd: FormData): Line[] {
  try {
    const raw = JSON.parse(str(fd, "lines") ?? "[]");
    if (!Array.isArray(raw)) throw new Error();
    return raw.filter((l) => l && String(l.label ?? "").trim());
  } catch {
    throw new AppError("Lignes du devis illisibles");
  }
}

export async function createQuoteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  let id = "";
  const res = await run(async () => {
    const quote = { siteId: str(fd, "siteId"), title: str(fd, "title") ?? "", notes: str(fd, "notes"), validUntil: str(fd, "validUntil"), reverseCharge: fd.get("reverseCharge") === "1", lines: parseLines(fd) };
    const clientId = str(fd, "clientId") ?? "";
    const templateId = str(fd, "templateId");
    // Coûts du modèle repris même quand la personne n'a pas le droit de les voir.
    const known = templateId ? (await templates.getTemplate(ctx, templateId, true)).lines : undefined;
    id = (await (clientId === "new"
      ? billing.createQuoteForNewClient(ctx, { name: str(fd, "newName") ?? "", phone: str(fd, "newPhone"), email: str(fd, "newEmail"), address: str(fd, "newAddress"), postalCode: str(fd, "newPostalCode"), city: str(fd, "newCity") }, quote, known)
      : billing.createQuote(ctx, { ...quote, clientId }, known))).id;
    const opportunityId = str(fd, "opportunityId");
    if (opportunityId) await linkOpportunityQuote(ctx, opportunityId, id);
  });
  if (res?.error) return res;
  redirect(`/quotes/${id}`);
}

export async function saveTemplateAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await templates.saveTemplateFromQuote(ctx, { quoteId: str(fd, "quoteId"), name: str(fd, "name") ?? "" });
    return "Modèle enregistré";
  });
}

export async function updateTemplateAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => void (await templates.updateTemplate(ctx, { id: str(fd, "id"), name: str(fd, "name") ?? "", title: str(fd, "title"), notes: str(fd, "notes"), lines: parseLines(fd) })));
}

export async function deleteTemplateAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const res = await run(async () => void (await templates.deleteTemplate(ctx, str(fd, "id") ?? "")));
  if (res?.error) return res;
  redirect("/quotes/templates");
}

export async function addStarterTemplatesAction(_: ActionState): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => `${await templates.addStarterTemplates(ctx)} modèle(s) ajouté(s), prix à compléter`);
}

export async function updateQuoteLinesAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => void (await billing.updateQuote(ctx, str(fd, "id") ?? "", { title: str(fd, "title") ?? undefined, notes: str(fd, "notes"), reverseCharge: fd.has("reverseChargeShown") ? fd.get("reverseCharge") === "1" : undefined, lines: parseLines(fd) })));
}

export async function quoteLegalAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const vatCase = str(fd, "vatCase") as "housing" | "other" | null;
    await billing.updateQuote(ctx, str(fd, "id") ?? "", {
      legal: { ...(vatCase ? { vatCase, vatReason: str(fd, "vatReason") } : {}), schedule: str(fd, "schedule"), wasteQuantity: str(fd, "wasteQuantity"), wasteCost: str(fd, "wasteCost"), energy: str(fd, "energy") === "1", subcontractors: str(fd, "subcontractors") },
    });
    return "Mentions enregistrées";
  });
}

export async function quoteDepositAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await billing.updateQuote(ctx, str(fd, "id") ?? "", { depositPercent: num(fd, "depositPercent") ?? 0, ...(fd.has("signingPlace") && { signingPlace: str(fd, "signingPlace") as "home" }) });
    return "Acompte enregistré";
  });
}

export async function quoteStatusAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => void (await billing.setQuoteStatus(ctx, str(fd, "id") ?? "", (str(fd, "status") ?? "sent") as "sent", str(fd, "reason") ?? undefined)));
}

export async function extendQuoteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const q = await billing.extendQuote(ctx, { id: str(fd, "id"), validUntil: str(fd, "validUntil") });
    return `Devis valable jusqu'au ${dateFr(q.validUntil)}`;
  });
}

export async function sendQuoteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await sendQuoteByEmail(ctx, str(fd, "id") ?? "", { to: str(fd, "to") ?? "", message: str(fd, "message") ?? "" });
    return "Devis envoyé au client";
  });
}

export async function sendInvoiceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await sendInvoiceByEmail(ctx, str(fd, "id") ?? "", { to: str(fd, "to") ?? "", message: str(fd, "message") ?? "" });
    return "Facture envoyée au client";
  });
}

export async function createInvoiceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  let id = "";
  const res = await run(async () => {
    id = (await billing.createInvoice(ctx, { clientId: str(fd, "clientId") ?? "", siteId: str(fd, "siteId"), title: str(fd, "title") ?? "", dueDate: str(fd, "dueDate"), notes: str(fd, "notes"), reverseCharge: fd.get("reverseCharge") === "1", lines: parseLines(fd) })).id;
  });
  if (res?.error) return res;
  redirect(`/invoices/${id}`);
}

export async function invoiceFromQuoteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  let id = "";
  const res = await run(async () => {
    id = (await billing.invoiceFromQuote(ctx, str(fd, "quoteId") ?? "", { kind: (str(fd, "kind") ?? "invoice") as "deposit", percent: num(fd, "percent") ?? undefined })).id;
  });
  if (res?.error) return res;
  redirect(`/invoices/${id}`);
}

export async function issueInvoiceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => `Facture ${(await issueInvoiceWithPdf(ctx, str(fd, "id") ?? "", { serviceDate: str(fd, "serviceDate") ?? undefined, category: (str(fd, "category") as "services" | null) ?? undefined })).number} émise`);
}

export async function paymentAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const r = await billing.recordPayment(ctx, str(fd, "id") ?? "", { amountCents: cents(fd, "amount") ?? 0, paidOn: str(fd, "paidOn") ?? undefined, method: str(fd, "method"), reference: str(fd, "reference") });
    return r.status === "paid" ? "Facture soldée" : "Paiement enregistré";
  });
}

export async function creditNoteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  let id = "";
  const res = await run(async () => {
    id = (await billing.createCreditNote(ctx, str(fd, "id") ?? "", { amountHtCents: cents(fd, "amount") ?? undefined, reason: str(fd, "reason") ?? "Correction" })).id;
  });
  if (res?.error) return res;
  redirect(`/invoices/${id}`);
}

export async function deleteDraftInvoiceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const res = await run(async () => void (await billing.deleteDraftInvoice(ctx, str(fd, "id") ?? "")));
  if (res?.error) return res;
  redirect("/invoices");
}

export async function createExpenseAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await finance.createExpense(ctx, { siteId: str(fd, "siteId"), category: (str(fd, "category") ?? "material") as "material", label: str(fd, "label") ?? "", amountHtCents: cents(fd, "amount") ?? 0, vatCents: cents(fd, "vat") ?? 0, spentOn: str(fd, "spentOn") ?? undefined });
    return "Dépense enregistrée";
  });
}

export async function savePriceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await billing.upsertPriceItem(ctx, { kind: (str(fd, "kind") ?? "service") as "service", label: str(fd, "label") ?? "", unit: str(fd, "unit") ?? "u", salePriceCents: cents(fd, "salePrice") ?? 0, purchasePriceCents: cents(fd, "purchasePrice"), vatRate: num(fd, "vatRate") ?? 20, category: str(fd, "category") }, str(fd, "id") ?? undefined);
    return "Prix enregistré";
  });
}

export async function resumeRemindersAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await reminders.resumeReminders(ctx, str(fd, "id") ?? "");
    return "Relances reprises";
  });
}

export async function sendNoticeAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const r = await reminders.sendNotice(ctx, str(fd, "id") ?? "", {
      channel: (str(fd, "channel") ?? "registered") as "registered", deadlineDays: num(fd, "deadlineDays") ?? 15, penalties: fd.get("penalties") === "1", extra: str(fd, "extra"),
      to: str(fd, "to") ?? undefined, sentOn: str(fd, "sentOn") ?? undefined, trackingNumber: str(fd, "trackingNumber"),
    });
    return `Mise en demeure ${r.channel === "email" ? "envoyée" : "enregistrée"}. Le client a jusqu'au ${dateFr(r.deadlineOn)} : vous serez prévenu s'il ne paie pas.`;
  });
}

export async function saveReminderDelaysAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await reminders.saveReminderDelays(ctx, { first: num(fd, "first") ?? 0, second: num(fd, "second") ?? 0, notice: num(fd, "notice") ?? 0, deadline: num(fd, "deadline") ?? 0 });
    return "Étapes enregistrées";
  });
}
