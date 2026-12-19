"use server";
import { requireCtx } from "@/server/auth/session";
import { createAutomation, updateAutomation } from "@/server/services/automations";
import { TOOL_MAP } from "@/server/ai/tools";
import { can } from "@/server/permissions";
import { AppError } from "@/server/lib/errors";
import type { ActionState } from "@/lib/forms";
import { run } from "./run";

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
      if (!t || t.kind === "read") throw new AppError(`Action inconnue : ${s.tool ?? "—"}`);
      if (t.permission && !can(ctx, t.permission)) throw new AppError(`Vous n'avez pas le droit d'utiliser l'action « ${t.name} »`, "forbidden");
    }
    const input = { name: d.name, description: d.description || null, trigger: d.trigger, enabled: !!d.enabled, conditions: (d.conditions ?? []) as never, steps: d.steps as never };
    if (d.id) await updateAutomation(ctx, d.id, input);
    else await createAutomation(ctx, input);
    return "Automatisation enregistrée";
  });
}
