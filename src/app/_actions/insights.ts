"use server";
import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { reviewSite } from "@/server/ai/site-review";
import { AppError } from "@/server/lib/errors";
import { updateCompanySettings } from "@/server/services/accounts";
import * as findings from "@/server/services/findings";
import * as memory from "@/server/services/memory-bank";
import { savePresign } from "@/server/services/presign";
import { saveFinance } from "@/server/services/finance-sim";
import { str, type ActionState } from "@/lib/forms";
import { run } from "./run";

/** Contrôle des chantiers, travaux supplémentaires, mémoire de l'entreprise et simulateurs. */

export async function checkSiteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const r = await findings.checkSiteNow(ctx, str(fd, "siteId") ?? "");
    return r.fresh ? `${r.fresh} nouveau${r.fresh > 1 ? "x" : ""} point${r.fresh > 1 ? "s" : ""}` : "Contrôle fait, rien de nouveau";
  });
}

export async function reviewSiteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const r = await reviewSite(ctx, str(fd, "siteId") ?? "");
    return [r.found ? `${r.found} point${r.found > 1 ? "s" : ""} à vérifier` : "Rien de nouveau repéré", `${r.documents} document${r.documents > 1 ? "s" : ""} lu${r.documents > 1 ? "s" : ""}`, r.skipped.length ? `pas lu${r.skipped.length > 1 ? "s" : ""} : ${r.skipped.slice(0, 5).join(", ")}` : ""].filter(Boolean).join(". ");
  });
}

const DONE = { confirm: "Confirmé", dismiss: "Écarté", resolve: "Réglé", reopen: "Rouvert" };
export async function decideFindingAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const action = (str(fd, "action") ?? "") as keyof typeof DONE;
    await findings.decideFinding(ctx, { id: str(fd, "id") ?? "", action, note: str(fd, "note"), remember: fd.get("remember") === "on" });
    return DONE[action];
  });
}

export async function planFindingAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await findings.planFinding(ctx, { id: str(fd, "id") ?? "", workerId: str(fd, "workerId"), dueDate: str(fd, "dueDate") });
    return "Tâche créée";
  });
}

export async function reportExtraAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await findings.reportExtraWork(ctx, { siteId: str(fd, "siteId") ?? "", title: str(fd, "title") ?? "", detail: str(fd, "detail"), requestedBy: str(fd, "requestedBy") });
    return "Ajouté à la liste";
  });
}

export async function quoteFindingAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  let id = "";
  const res = await run(async () => { id = (await findings.findingToQuote(ctx, str(fd, "id") ?? "")).id; });
  if (res?.error) return res;
  redirect(`/quotes/${id}`);
}

export async function autoReviewAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const on = fd.get("enabled") === "on";
    await updateCompanySettings(ctx, { autoReviewSites: on });
    return on ? "Lecture automatique activée" : "Lecture automatique arrêtée";
  });
}

export async function saveLessonAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await memory.saveLesson(ctx, { kind: (str(fd, "kind") ?? "problem") as "problem", title: str(fd, "title") ?? "", problem: str(fd, "problem"), solution: str(fd, "solution") ?? "", workType: str(fd, "workType"), siteId: str(fd, "siteId") });
    return "Gardé en mémoire";
  });
}

export async function removeLessonAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => { await memory.removeLesson(ctx, str(fd, "id") ?? ""); return "Retirée"; });
}

function inputs(fd: FormData): unknown {
  try {
    return JSON.parse(str(fd, "inputs") ?? "{}");
  } catch {
    throw new AppError("Scénario invalide", "invalid");
  }
}
export async function savePresignAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => { await savePresign(ctx, str(fd, "name") ?? "", inputs(fd)); return "Scénario enregistré"; });
}
export async function saveFinanceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => { await saveFinance(ctx, str(fd, "name") ?? "", inputs(fd)); return "Scénario enregistré"; });
}
