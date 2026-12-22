"use server";
import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { createQuoteVariant } from "@/server/services/billing";
import * as takeoffs from "@/server/services/takeoffs";
import * as quality from "@/server/services/quality";
import { autoPlanSite } from "@/server/services/forecast";
import { updateCompanySettings } from "@/server/services/accounts";
import { inspectPhoto } from "@/server/ai/inspect";
import { AppError } from "@/server/lib/errors";
import { num, str, type ActionState } from "@/lib/forms";
import { dateFr } from "@/lib/format";
import { run } from "./run";

/** Outils par métier : métreur, planificateur, contrôleur qualité. */

export async function createVariantAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  let id = "";
  const res = await run(async () => {
    id = (await createQuoteVariant(ctx, str(fd, "quoteId") ?? "", str(fd, "label") ?? "")).id;
  });
  if (res?.error) return res;
  redirect(`/quotes/${id}`);
}

export async function saveTakeoffAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const id = str(fd, "id") ?? undefined;
  let saved = "";
  const res = await run(async () => {
    let items: never;
    try {
      items = JSON.parse(str(fd, "items") ?? "[]") as never;
    } catch {
      throw new AppError("Métré illisible", "invalid");
    }
    saved = (await takeoffs.saveTakeoff(ctx, { name: str(fd, "name") ?? "", siteId: str(fd, "siteId"), notes: str(fd, "notes"), items }, id)).id;
    return "Métré enregistré";
  });
  if (res?.error || id) return res;
  redirect(`/quotes/takeoffs/${saved}`);
}

export async function deleteTakeoffAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const res = await run(() => takeoffs.deleteTakeoff(ctx, str(fd, "id") ?? ""));
  if (res?.error) return res;
  redirect("/quotes/takeoffs");
}

export async function takeoffToQuoteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  let id = "";
  const res = await run(async () => {
    id = (await takeoffs.takeoffToQuote(ctx, str(fd, "id") ?? "", { clientId: str(fd, "clientId"), quoteId: str(fd, "quoteId"), title: str(fd, "title") })).quoteId;
  });
  if (res?.error) return res;
  redirect(`/quotes/${id}`);
}

export async function autoPlanAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const r = await autoPlanSite(ctx, str(fd, "siteId") ?? "");
    return [
      `${r.tasks.length} tâche(s) datée(s), fin le ${dateFr(r.end)}.`,
      r.exceedsEnd ? `Attention : la fin prévue du chantier est le ${dateFr(r.siteEnd)}.` : "",
      r.withoutEstimate ? `${r.withoutEstimate} sans heures estimées, comptée(s) pour une journée.` : "",
    ].filter(Boolean).join(" ");
  });
}

export async function createDefectAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await quality.createDefect(ctx, { siteId: str(fd, "siteId") ?? "", documentId: str(fd, "documentId"), title: str(fd, "title") ?? "", description: str(fd, "description"), location: str(fd, "location"), severity: num(fd, "severity") ?? 2, dueDate: str(fd, "dueDate") });
    return "Défaut signalé";
  });
}

export async function decideDefectAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => void (await quality.decideDefect(ctx, { id: str(fd, "id") ?? "", action: (str(fd, "action") ?? "") as "confirm", workerId: str(fd, "workerId"), dueDate: str(fd, "dueDate") })));
}

export async function planRepairAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await quality.planRepair(ctx, { id: str(fd, "id") ?? "", workerId: str(fd, "workerId"), dueDate: str(fd, "dueDate") });
    return "Tâche de reprise créée";
  });
}

export async function inspectPhotoAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const r = await inspectPhoto(ctx, str(fd, "documentId") ?? "");
    return r.count ? `${r.count} défaut(s) à confirmer` : "Aucun défaut visible repéré";
  });
}

export async function autoInspectAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await updateCompanySettings(ctx, { autoInspectPhotos: fd.get("enabled") === "on" });
  });
}
