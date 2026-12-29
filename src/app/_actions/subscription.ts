"use server";
import { redirect } from "next/navigation";
import { requireCtxEvenLocked } from "@/server/auth/session";
import { nativeApp } from "@/server/lib/native";
import { changePlan, openBillingPortal, startCheckout, subscriptionStatus } from "@/server/services/subscription-billing";
import { str, type ActionState } from "@/lib/forms";
import { run } from "./run";

export async function checkoutAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtxEvenLocked();
  if (await nativeApp()) return { error: "Indisponible dans l'application" };
  let url = "";
  const res = await run(async () => {
    url = await startCheckout(ctx, str(fd, "planId") ?? "", str(fd, "terms") === "1");
  });
  if (res?.error) return res;
  redirect(url);
}

export async function changePlanAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtxEvenLocked();
  if (await nativeApp()) return { error: "Indisponible dans l'application" };
  return run(async () => `Vous êtes maintenant sur la formule ${await changePlan(ctx, str(fd, "planId") ?? "")}`);
}

export async function subscriptionStateAction() {
  const ctx = await requireCtxEvenLocked();
  const s = await subscriptionStatus(ctx);
  return s === "active" || s === "trialing" ? "paid" as const : s === "past_due" ? "processing" as const : "open" as const;
}

export async function billingPortalAction(): Promise<ActionState> {
  const ctx = await requireCtxEvenLocked();
  if (await nativeApp()) return { error: "Indisponible dans l'application" };
  let url = "";
  const res = await run(async () => {
    url = await openBillingPortal(ctx);
  });
  if (res?.error) return res;
  redirect(url);
}
