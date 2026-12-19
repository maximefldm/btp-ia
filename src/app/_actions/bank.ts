"use server";
import { requireCtx } from "@/server/auth/session";
import * as bank from "@/server/services/bank";
import { readCsvFile } from "@/server/lib/csv-file";
import { str, type ActionState } from "@/lib/forms";
import { run } from "./run";

export async function importStatementAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const r = await bank.importStatement(ctx, await readCsvFile(fd.get("file"), 5_000_000));
    const parts = [`${r.imported} opération(s) importée(s)`];
    if (r.duplicates) parts.push(`${r.duplicates} déjà présente(s)`);
    if (r.autoMatched) parts.push(`${r.autoMatched} rapprochée(s) automatiquement`);
    if (r.skipped.length) parts.push(`${r.skipped.length} ligne(s) ignorée(s) (${r.skipped.slice(0, 3).map((s) => `ligne ${s.line} : ${s.reason}`).join(" ; ")}${r.skipped.length > 3 ? "…" : ""})`);
    return parts.join(" · ");
  });
}

export async function matchBankLineAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const [kind, id] = (str(fd, "target") ?? "").split(":");
    const l = await bank.matchBankLine(ctx, str(fd, "lineId") ?? "", kind === "invoice" ? { invoiceId: id } : kind === "expense" ? { expenseId: id } : kind === "ignore" ? { ignore: true } : {});
    return l.status === "ignored" ? "Opération écartée" : l.paymentId ? "Paiement enregistré sur la facture" : "Dépense rapprochée";
  });
}

export async function unmatchBankLineAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await bank.unmatchBankLine(ctx, str(fd, "lineId") ?? "");
    return "Opération remise à rapprocher";
  });
}

export async function autoMatchAction(): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const r = await bank.autoMatch(ctx);
    return r.matched ? `${r.matched} opération(s) rapprochée(s)` : "Aucune correspondance sûre trouvée";
  });
}
