"use server";
import { requireCtx } from "@/server/auth/session";
import * as ob from "@/server/services/onboarding";
import { saveProfile, updateCompanySettings } from "@/server/services/accounts";
import { parseNum, str, type ActionState } from "@/lib/forms";
import { AppError } from "@/server/lib/errors";
import { upsertPriceItem } from "@/server/services/billing";
import { createClient } from "@/server/services/clients";
import { createWorker } from "@/server/services/workers";
import { readCsvFile } from "@/server/lib/csv-file";
import { run } from "./run";

export async function importCsvAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const kind = str(fd, "kind") === "workers" ? "workers" : "clients";
  const file = fd.get("file");
  return run(async () => {
    const text = await readCsvFile(file);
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

export async function saveProfileAction(key: string, values: string[]): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await saveProfile(ctx, { [key]: values });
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

/** Une réponse de la configuration guidée : seuls ces champs changent, le reste des réglages est gardé. */
export async function saveSetupAction(step: string, a: Record<string, string>, rows: Record<string, string>[] = []): Promise<ActionState> {
  const ctx = await requireCtx();
  const t = (k: string) => String(a[k] ?? "").trim() || null;
  const money = (v: string | undefined) => { const n = parseNum(String(v ?? "")); return v?.trim() && Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null; };
  const legal = (more: Record<string, string | null>) => updateCompanySettings(ctx, { legal: { ...ctx.settings.legal, ...Object.fromEntries(Object.entries(more).filter(([, v]) => v)) } });
  return run(async () => {
    const filled = rows.slice(0, 20).filter((r) => String(r.name ?? "").trim());
    switch (step) {
      case "contact": await updateCompanySettings(ctx, { ...(t("phone") && { phone: t("phone") }), ...(t("email") && { email: t("email") }) }); break;
      case "identity": await updateCompanySettings(ctx, { ...(t("siret") && { siret: t("siret")!.replace(/\s/g, "") }), ...(t("address") && { address: t("address") }) }); break;
      case "form": await legal({ legalForm: t("legalForm"), rcs: t("rcs") }); break;
      case "insurance": await legal({ insurer: t("insurer"), insurancePolicy: t("insurancePolicy") }); break;
      case "iban": await legal({ iban: t("iban") }); break;
      case "cost": { const c = money(a.cost); if (c) await updateCompanySettings(ctx, { laborHourlyCostCents: c }); break; }
      case "team":
        for (const r of filled) {
          const [firstName, ...last] = r.name.trim().split(/\s+/);
          await createWorker(ctx, { firstName, lastName: last.join(" "), jobTitle: r.job?.trim() || null, phone: r.phone?.trim() || null });
        }
        break;
      case "clients": for (const r of filled) await createClient(ctx, { name: r.name, phone: r.phone?.trim() || null, city: r.city?.trim() || null }); break;
      case "prices": {
        for (const r of filled) if (money(r.price) == null) throw new AppError(`Indiquez le prix de « ${r.name} »`, "invalid");
        for (const r of filled) await upsertPriceItem(ctx, { label: r.name, unit: r.unit?.trim() || "u", salePriceCents: money(r.price)!, vatRate: ctx.settings.defaultVatRate ?? 20 });
        break;
      }
      case "end": await ob.completeOnboarding(ctx, true); break;
      default: throw new AppError("Question inconnue", "invalid");
    }
  });
}
