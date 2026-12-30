"use server";
import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { AppError } from "@/server/lib/errors";
import { importStatement } from "@/server/services/bank";
import { confirmCash, saveCashSettings } from "@/server/services/cash";
import { readCsvFile } from "@/server/lib/csv-file";
import { createSituation, setRetentionDate } from "@/server/services/progress-billing";
import { readReceipt, saveReceiptExpense, type ReceiptDraft } from "@/server/ai/receipt";
import { MAX_UPLOAD_BYTES } from "@/server/services/documents";
import { cents, num, parseNum, str, type ActionState } from "@/lib/forms";
import { run } from "./run";

export async function saveCashAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const balanceCents = cents(fd, "balance");
    if (balanceCents == null) throw new AppError("Indiquez le solde de votre compte", "invalid");
    const amounts = fd.getAll("fixedAmount").map(String), days = fd.getAll("fixedDay").map(String);
    const fixed = fd.getAll("fixedLabel").map((l, i) => {
      const n = parseNum(amounts[i] ?? "");
      if (!Number.isFinite(n) || n <= 0) throw new AppError(`Montant illisible pour « ${String(l)} »`, "invalid");
      return { label: String(l), cents: Math.round(n * 100), day: Number(days[i]) };
    });
    await saveCashSettings(ctx, { balanceCents, balanceOn: str(fd, "balanceOn") ?? "", payrollCents: cents(fd, "payroll"), fixed, vat: (str(fd, "vatMode") ?? "monthly") as "monthly" });
    return "Prévision recalculée";
  });
}

/** Relevé déposé dans la trésorerie : solde, salaires et charges en sont tirés. */
export async function cashStatementAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const r = await importStatement(ctx, await readCsvFile(fd.get("file"), 5_000_000));
    const n = r.imported === 1 ? "1 opération lue" : `${r.imported} opérations lues`;
    const paid = r.autoMatched ? ` ${r.autoMatched === 1 ? "Une facture payée a été reconnue et enregistrée." : `${r.autoMatched} factures payées ont été reconnues et enregistrées.`}` : "";
    return `${n}.${paid} ${r.balance ? "Votre solde est à jour." : "Ce relevé ne donne pas votre solde : il reste à l'écrire."}`;
  });
}
export async function confirmCashAction(): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => { await confirmCash(ctx); return "C'est noté"; });
}

export async function createSituationAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  let id = "";
  const res = await run(async () => {
    let percents: Record<string, number>;
    try {
      percents = JSON.parse(str(fd, "percents") ?? "{}");
    } catch {
      throw new AppError("Avancement illisible", "invalid");
    }
    id = (await createSituation(ctx, { quoteId: str(fd, "quoteId") ?? "", percents, retentionRate: num(fd, "retentionRate") ?? 0 })).id;
  });
  if (res?.error) return res;
  redirect(`/invoices/${id}`);
}

export async function retentionDateAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const r = await setRetentionDate(ctx, str(fd, "quoteId") ?? "", str(fd, "mode") === "release" ? { releasedOn: str(fd, "date") } : { receivedOn: str(fd, "date") });
    return `Retenue de garantie à réclamer le ${r.dueDate.split("-").reverse().join("/")}`;
  });
}

export type ReceiptState = { error?: string; draft?: ReceiptDraft } | null;
export async function readReceiptAction(fd: FormData): Promise<ReceiptState> {
  const ctx = await requireCtx();
  let draft: ReceiptDraft | undefined;
  const res = await run(async () => {
    const f = fd.get("file");
    if (!(f instanceof File) || !f.size) throw new AppError("Choisissez une photo ou un PDF", "invalid");
    if (f.size > MAX_UPLOAD_BYTES) throw new AppError("Fichier trop volumineux", "limit");
    draft = await readReceipt(ctx, { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }, str(fd, "siteId"));
  });
  return res?.error ? { error: res.error } : { draft };
}

export async function saveReceiptAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const amountHtCents = cents(fd, "amount");
    if (amountHtCents == null) throw new AppError("Indiquez le montant HT", "invalid");
    // Ticket photographié sans réseau : le justificatif arrive avec la dépense, remplie à la main.
    const f = fd.get("file");
    const file = f instanceof File && f.size ? { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) } : null;
    await saveReceiptExpense(ctx, { documentId: str(fd, "documentId"), supplierId: str(fd, "supplierId"), siteId: str(fd, "siteId"), category: (str(fd, "category") ?? "material") as "material", label: str(fd, "label") ?? "", amountHtCents, vatCents: cents(fd, "vat") ?? 0, spentOn: str(fd, "spentOn") ?? undefined }, fd.get("confirmDuplicate") === "on", file);
    return "Dépense enregistrée";
  });
}
