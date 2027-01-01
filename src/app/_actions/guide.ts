"use server";
import { requireCtx } from "@/server/auth/session";
import { answerGuide, answerMany, askGuide, finishGuide, type GuideAnswer } from "@/server/services/guide";
import type { ActionState } from "@/lib/forms";
import { saveSetupAction } from "./onboarding";
import { run } from "./run";

/** Questions sur l'entreprise : même enregistrement que la configuration. */
const SETUP: Record<string, string> = { identity: "identity", contact: "contact", form: "form", insurance: "insurance", iban: "iban", margin: "cost", team: "team", own_clients: "clients", prices: "prices" };

export async function answerGuideAction(id: string, a: GuideAnswer, label: string): Promise<ActionState> {
  if (SETUP[id] && !a.later && (a.fields || a.rows)) {
    const r = await saveSetupAction(SETUP[id], a.fields ?? {}, a.rows ?? []);
    if (r?.error) return r;
  }
  return run(async () => answerGuide(await requireCtx(), id, a, label));
}
export async function answerManyAction(list: { id: string; value?: string; label: string }[]): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(() => answerMany(ctx, list));
}
export async function finishGuideAction(): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(() => finishGuide(ctx));
}
export async function askGuideAction(q: string): Promise<string | null> {
  return askGuide(await requireCtx(), String(q).slice(0, 300));
}
