"use server";
import { requireCtx } from "@/server/auth/session";
import { savePreferences } from "@/server/services/notification-prefs";
import { NOTIFICATION_CATEGORIES } from "@/lib/notification-types";
import { num, type ActionState } from "@/lib/forms";
import { run } from "./run";

export async function savePreferencesAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await savePreferences(ctx, {
      categories: NOTIFICATION_CATEGORIES.map((c) => ({ key: c.key, inApp: fd.get(`app:${c.key}`) === "1", email: fd.get(`email:${c.key}`) === "1", push: fd.get(`push:${c.key}`) === "1" })),
      quietFrom: num(fd, "quietFrom"),
      quietTo: num(fd, "quietTo"),
    });
    return "Préférences enregistrées";
  });
}
