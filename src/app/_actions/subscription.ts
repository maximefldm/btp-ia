"use server";
import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { openBillingPortal, startCheckout } from "@/server/services/subscription-billing";
import { str, type ActionState } from "@/lib/forms";
import { run } from "./run";

export async function checkoutAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  let url = "";
  const res = await run(async () => {
    url = await startCheckout(ctx, str(fd, "planId") ?? "");
  });
  if (res?.error) return res;
  redirect(url);
}

export async function billingPortalAction(): Promise<ActionState> {
  const ctx = await requireCtx();
  let url = "";
  const res = await run(async () => {
    url = await openBillingPortal(ctx);
  });
  if (res?.error) return res;
  redirect(url);
}
