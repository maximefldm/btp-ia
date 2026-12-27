"use server";
import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { updateCompanySettings } from "@/server/services/accounts";
import * as findings from "@/server/services/findings";
import * as memory from "@/server/services/memory-bank";
import { applyForm } from "@/server/services/offline-ops";
import { str, type ActionState } from "@/lib/forms";
import { run } from "./run";

/** Contrôle des chantiers, travaux supplémentaires, mémoire de l'entreprise et simulateurs. */

/** Mêmes règles avec ou sans réseau : ces formulaires sont décrits dans offline-ops.ts. */
async function form(name: string, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const fields = Object.fromEntries([...fd].filter((x): x is [string, string] => typeof x[1] === "string"));
  return run(() => applyForm(ctx, name, fields));
}

export async function checkSiteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return form("site_check", fd);
}

export async function reviewSiteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return form("site_review", fd);
}

export async function decideFindingAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return form("finding_decide", fd);
}

export async function planFindingAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return form("finding_plan", fd);
}

export async function reportExtraAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return form("extra_report", fd);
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
  return form("lesson_save", fd);
}

export async function removeLessonAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => { await memory.removeLesson(ctx, str(fd, "id") ?? ""); return "Retirée"; });
}

export async function savePresignAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return form("presign_save", fd);
}
export async function saveFinanceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return form("finance_save", fd);
}
