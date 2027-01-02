"use server";
import { requireCtx } from "@/server/auth/session";
import { refuseTip } from "@/server/services/assistant-views";

/** « Pas maintenant » sur une proposition de l'assistant. */
export async function refuseTipAction(keys: string[]) {
  const ctx = await requireCtx();
  for (const k of keys.slice(0, 12)) await refuseTip(ctx, String(k));
}
