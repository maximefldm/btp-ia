"use server";
import { and, eq, isNull } from "drizzle-orm";
import { requireCtx } from "@/server/auth/session";
import { updateAutomation } from "@/server/services/automations";
import { DASHBOARD_WIDGETS, inviteMember, saveDashboardLayout, updateCompanySettings } from "@/server/services/accounts";
import { CORE_MODULES, MODULES, ROLE_LABELS } from "@/server/permissions/catalog";
import { mutate } from "@/server/services/_base";
import { aiMemories, notifications } from "@/server/db/schema";
import { requirePerm } from "@/server/permissions";
import { record } from "@/server/events/record";
import { list, num, str, type ActionState } from "@/lib/forms";
import { run } from "./run";
import { setJob } from "@/server/services/jobs";

export async function toggleAutomationAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => void (await updateAutomation(ctx, str(fd, "id") ?? "", { enabled: str(fd, "enabled") === "1" })));
}

export async function markNotificationsReadAction(_: ActionState): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => void (await mutate(ctx, (tx) => tx.update(notifications).set({ readAt: new Date() }).where(and(eq(notifications.userId, ctx.userId), isNull(notifications.readAt))))));
}

export async function saveSettingsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await updateCompanySettings(ctx, {
      name: str(fd, "name") ?? undefined,
      siret: str(fd, "siret"),
      vatNumber: str(fd, "vatNumber"),
      address: str(fd, "address"),
      phone: str(fd, "phone"),
      email: str(fd, "email"),
      defaultVatRate: num(fd, "defaultVatRate") ?? 20,
      paymentTermsDays: num(fd, "paymentTermsDays") ?? 30,
      dailyBriefHour: num(fd, "dailyBriefHour") ?? 7,
      laborHourlyCostCents: num(fd, "laborHourlyCost") != null ? Math.round(num(fd, "laborHourlyCost")! * 100) : undefined,
    });
  });
}

export async function saveLegalAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await updateCompanySettings(ctx, {
      legal: {
        legalForm: str(fd, "legalForm"),
        capital: str(fd, "capital"),
        rcs: str(fd, "rcs"),
        insurer: str(fd, "insurer"),
        insurancePolicy: str(fd, "insurancePolicy"),
        insuranceCoverage: str(fd, "insuranceCoverage"),
        iban: str(fd, "iban"),
        latePenaltyRate: str(fd, "latePenaltyRate"),
        vatExempt: str(fd, "vatExempt") === "1",
      },
    });
  });
}

export async function saveAutonomyAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  requirePerm(ctx, "ai.configure");
  return run(async () => {
    const level = (k: string) => Math.min(3, Math.max(1, num(fd, k) ?? 2)) as 1 | 2 | 3;
    const pick = (keys: string[], prefix = "") => Object.fromEntries(keys.filter((k) => fd.has(prefix + k)).map((k) => [k, level(prefix + k)])) as Record<string, 1 | 2 | 3>;
    await updateCompanySettings(ctx, {
      autonomy: { ...ctx.settings.autonomy, ...pick(["chat", "clients", "planning", "team", "billing", "finance", "stock", "messaging", "documents", "sales", "ai"]) },
      autonomyRoles: { ...(ctx.settings.autonomyRoles as Record<string, 1 | 2 | 3> | undefined), ...pick(Object.keys(ROLE_LABELS), "role_") },
      ...(fd.has("autoReviewShown") ? { autoReviewSites: fd.has("autoReviewSites") } : {}),
    });
  });
}

export async function inviteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const r = await inviteMember(ctx, { email: str(fd, "email") ?? "", role: (str(fd, "role") ?? "worker") as "worker", siteIds: list(fd, "siteIds") });
    return `Invitation créée. Lien à transmettre (valable 7 jours) : ${r.link}`;
  });
}

export async function deleteMemoryAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  requirePerm(ctx, "ai.use");
  return run(async () =>
    void (await mutate(ctx, async (tx) => {
      const id = str(fd, "id") ?? "";
      const active = str(fd, "active");
      if (active != null) await tx.update(aiMemories).set({ active: active === "1" }).where(eq(aiMemories.id, id));
      else await tx.delete(aiMemories).where(eq(aiMemories.id, id));
      await record(tx, ctx, { type: active != null ? "ai.memory_toggled" : "ai.memory_deleted", entityType: "ai_memory", entityId: id });
    })),
  );
}

export async function saveAgentsSettingsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  requirePerm(ctx, "ai.configure");
  return run(async () => {
    await updateCompanySettings(ctx, { agents: { enabled: str(fd, "enabled") === "1", dailyLimit: Math.min(500, Math.max(0, num(fd, "dailyLimit") ?? 20)) } });
  });
}

/** Modules désactivés pour l'entreprise : masqués et refusés côté serveur, sans perte de données. */
export async function saveModulesAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  requirePerm(ctx, "admin.settings");
  return run(async () => {
    const enabled = new Set(list(fd, "modules"));
    const disabledModules = MODULES.filter((m) => !CORE_MODULES.includes(m.key) && !enabled.has(m.key)).map((m) => m.key);
    await updateCompanySettings(ctx, { disabledModules });
    return disabledModules.length ? `${disabledModules.length} module(s) masqué(s)` : "Tous les modules sont actifs";
  });
}

export async function saveDashboardLayoutAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const shown = new Set(list(fd, "widgets"));
    await saveDashboardLayout(ctx, DASHBOARD_WIDGETS.filter((w) => !shown.has(w.key)).map((w) => w.key));
    return "Tableau de bord enregistré";
  });
}

export async function saveJobAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await setJob(ctx, str(fd, "kind") ?? "", str(fd, "enabled") === "1", num(fd, "hour"));
    return "Tâche programmée enregistrée";
  });
}
