"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { requireCtx, requirePlatformAdmin } from "@/server/auth/session";
import { AppError } from "@/server/lib/errors";
import { clientIp } from "@/server/lib/limits";
import { rateLimit } from "@/server/lib/rate-limit";
import * as pay from "@/server/services/invoice-payments";
import { saveSaleSettings } from "@/server/services/sale-settings";
import { cents, str, type ActionState } from "@/lib/forms";
import { euros } from "@/lib/format";
import { run } from "./run";

export async function linkAccountAction(): Promise<ActionState> {
  const ctx = await requireCtx();
  let url = "";
  const res = await run(async () => { url = await pay.startOnboarding(ctx); });
  if (res?.error) return res;
  redirect(url);
}

export async function savePaymentSetupAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const f = fd.get("logo");
    const file = f instanceof File && f.size ? f : null;
    if (file && file.size > 4_000_000) throw new AppError("Logo trop lourd : 4 Mo au plus", "invalid");
    if (str(fd, "maxCard") && cents(fd, "maxCard") == null) throw new AppError("Montant illisible", "invalid");
    await pay.savePaymentSetup(ctx, { enabled: str(fd, "enabled") === "1", maxCardCents: cents(fd, "maxCard") }, file ? { bytes: Buffer.from(await file.arrayBuffer()) } : str(fd, "removeLogo") ? "remove" : undefined);
    return "Réglages enregistrés";
  });
}

export async function refundCreditNoteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => `${euros(await pay.refundCreditNote(ctx, str(fd, "id") ?? ""))} rendus au client. Comptez 5 à 10 jours avant de les voir sur son compte.`);
}
export async function refundExcessAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => `${euros(await pay.refundExcess(ctx, str(fd, "id") ?? ""))} rendus au client.`);
}

export async function saveSubscriptionSaleAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requirePlatformAdmin();
  return run(async () => { await saveSaleSettings(admin, "subscription", { salesOpen: str(fd, "salesOpen") === "1", sellerName: str(fd, "sellerName"), sellerSiret: str(fd, "sellerSiret"), termsUrl: str(fd, "termsUrl") }); return "Réglages enregistrés"; });
}

/* ---------- Client de l'entreprise, sans compte : le lien personnel sert d'accès ---------- */

const visitor = async () => clientIp(await headers());

export async function payInvoiceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  let url = "";
  const res = await run(async () => {
    if (!(await rateLimit(`pay:${await visitor()}`, 15, 600_000))) throw new AppError("Trop d'essais, patientez quelques minutes", "limit");
    url = await pay.startInvoicePayment(str(fd, "token") ?? "");
  });
  if (res?.error) return res;
  redirect(url);
}

/** Lu toutes les deux secondes pendant la vérification. */
export async function payStateAction(token: string) {
  if (!(await rateLimit(`paystate:${await visitor()}`, 90, 60_000))) return null;
  return pay.payState(String(token)).catch(() => null);
}

export async function findInvoiceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  let token = "";
  const res = await run(async () => { token = await pay.findInvoice(str(fd, "slug") ?? "", { number: str(fd, "number") ?? "", amountCents: cents(fd, "amount") }, await visitor()); });
  if (res?.error) return res;
  redirect(`/payer/${token}`);
}
