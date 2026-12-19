"use server";
import { requireCtx } from "@/server/auth/session";
import * as ob from "@/server/services/onboarding";
import { updateCompanySettings } from "@/server/services/accounts";
import { str, type ActionState } from "@/lib/forms";
import { AppError } from "@/server/lib/errors";
import { run } from "./run";

export async function importCsvAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const kind = str(fd, "kind") === "workers" ? "workers" : "clients";
  const file = fd.get("file");
  return run(async () => {
    if (!(file instanceof File) || !file.size) throw new AppError("Choisissez un fichier CSV", "invalid");
    if (file.size > 2_000_000) throw new AppError("Fichier trop volumineux (2 Mo maximum)", "limit");
    const buf = new Uint8Array(await file.arrayBuffer());
    // Excel enregistre souvent en Windows-1252 : on bascule si l'UTF-8 n'est pas valide.
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(buf);
    } catch {
      text = new TextDecoder("windows-1252").decode(buf);
    }
    const r = await ob.importCsv(ctx, kind, text);
    const parts = [`${r.created} ${kind === "clients" ? "client(s)" : "fiche(s)"} créé(s)`];
    if (r.skipped.length) parts.push(`${r.skipped.length} ignoré(s) (${r.skipped.slice(0, 3).map((s) => `ligne ${s.line} : ${s.reason}`).join(" ; ")}${r.skipped.length > 3 ? "…" : ""})`);
    if (r.errors.length) parts.push(`${r.errors.length} en erreur (${r.errors.slice(0, 3).map((s) => `ligne ${s.line} : ${s.reason}`).join(" ; ")}${r.errors.length > 3 ? "…" : ""})`);
    if (r.unmappedColumns.length) parts.push(`colonnes non reprises : ${r.unmappedColumns.join(", ")}`);
    return parts.join(" · ");
  });
}

export async function saveTradesAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const trades = (str(fd, "trades") ?? "").split(/[,;\n]/).map((t) => t.trim()).filter(Boolean);
    await updateCompanySettings(ctx, { trades });
  });
}

export async function completeOnboardingAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await ob.completeOnboarding(ctx, str(fd, "completed") !== "0");
    return "C'est noté. Vous pourrez revenir ici à tout moment.";
  });
}

export async function saveSiteSetupAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const answers = Object.fromEntries(ob.SITE_SETUP_QUESTIONS.map((q) => [q.key, (fd.get(q.key) as string | null)?.trim() ?? ""]));
  return run(async () => {
    const r = await ob.saveSiteSetup(ctx, { siteId: str(fd, "siteId"), answers });
    return `${r.answered}/${r.total} points renseignés`;
  });
}
