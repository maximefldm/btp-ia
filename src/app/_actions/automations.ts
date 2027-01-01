"use server";
import { requireCtx } from "@/server/auth/session";
import { createAutomation, updateAutomation } from "@/server/services/automations";
import { undoRun } from "@/server/ai/undo";
import { TOOL_MAP } from "@/server/ai/tools";
import { AUTOMATION_READS } from "@/lib/automation-triggers";
import { can } from "@/server/permissions";
import { AppError } from "@/server/lib/errors";
import { cents, num, str, type ActionState } from "@/lib/forms";
import { saveAutoSend, sendClientUpdate, setClientUpdates } from "@/server/services/auto-send";
import { run } from "./run";

/** Défait ce qu'une exécution a fait, avec les droits de la personne qui le demande. */
export async function undoRunAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const n = await undoRun(ctx, String(fd.get("id") ?? ""));
    return n > 1 ? `${n} actions défaites` : "Action défaite";
  });
}

/** Enregistre une automatisation construite dans l'éditeur visuel (création ou modification). */
export async function saveAutomationAction(json: string): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    if (json.length > 100_000) throw new AppError("Automatisation trop volumineuse", "limit");
    let d: { id?: string; name: string; description?: string; trigger: string; enabled: boolean; conditions: unknown[]; steps: { type: string; tool?: string }[] };
    try {
      d = JSON.parse(json);
    } catch {
      throw new AppError("Données illisibles");
    }
    // Une automatisation ne peut appeler que des actions que son auteur a le droit de faire.
    for (const s of d.steps ?? []) {
      if (s.type !== "action") continue;
      const t = s.tool ? TOOL_MAP.get(s.tool) : undefined;
      if (!t || (t.kind === "read" && !AUTOMATION_READS.includes(t.name))) throw new AppError(`Action inconnue : ${s.tool ?? "—"}`);
      if (t.permission && !can(ctx, t.permission)) throw new AppError(`Vous n'avez pas le droit d'utiliser l'action « ${t.name} »`, "forbidden");
    }
    const input = { name: d.name, description: d.description || null, trigger: d.trigger, enabled: !!d.enabled, conditions: (d.conditions ?? []) as never, steps: d.steps as never };
    if (d.id) await updateAutomation(ctx, d.id, input);
    else await createAutomation(ctx, input);
    return "Automatisation enregistrée";
  });
}

export async function saveAutoSendAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const on = (k: string) => fd.get(k) != null;
  return run(async () => {
    await saveAutoSend(ctx, {
      order: { on: on("order"), capCents: cents(fd, "orderCap") ?? 0, monthCents: cents(fd, "orderMonth") ?? 0 },
      weekly: { on: on("weekly"), day: num(fd, "weeklyDay") ?? 5, hour: num(fd, "weeklyHour") ?? 17 },
      appointment: { on: on("appointment"), hours: num(fd, "appointmentHours") ?? 24, sms: on("appointmentSms") },
      supplier: { on: on("supplier") },
      documents: { on: on("documents") },
    });
  });
}
export async function sendClientUpdateAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await sendClientUpdate(ctx, str(fd, "id") ?? "");
    return "Envoyé au client";
  });
}
export async function setClientUpdatesAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const on = str(fd, "on") === "1";
  return run(async () => {
    await setClientUpdates(ctx, str(fd, "id") ?? "", on);
    return on ? "Point de la semaine repris" : "Point de la semaine arrêté";
  });
}
