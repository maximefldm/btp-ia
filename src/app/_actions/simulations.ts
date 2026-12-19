"use server";
import { requireCtx } from "@/server/auth/session";
import { deleteScenario, runSimulation, saveScenario, type SimResult } from "@/server/services/simulations";
import { AppError } from "@/server/lib/errors";
import { cents, num, str, type ActionState } from "@/lib/forms";
import { run } from "./run";

export type SimState = { error?: string; result?: SimResult; inputs?: Record<string, unknown>; kind?: string } | null;

function inputsFrom(kind: string, fd: FormData): Record<string, unknown> {
  const clean = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined));
  if (kind === "hire")
    return clean({ count: num(fd, "count"), hourlyCostCents: cents(fd, "hourlyCost"), hourlySaleCents: cents(fd, "hourlySale"), billableRate: num(fd, "billableRate") != null ? num(fd, "billableRate")! / 100 : null, rampUpMonths: num(fd, "rampUpMonths") });
  if (kind === "new_site")
    return clean({
      label: str(fd, "label"),
      count: num(fd, "count"),
      revenueHtCents: cents(fd, "revenue"),
      materialCostCents: cents(fd, "materialCost"),
      subcontractCostCents: cents(fd, "subcontractCost"),
      laborHours: num(fd, "laborHours"),
      startDate: str(fd, "startDate"),
      durationDays: num(fd, "durationDays"),
      workersNeeded: num(fd, "workersNeeded"),
      depositPercent: num(fd, "depositPercent"),
    });
  return clean({
    label: str(fd, "label"),
    priceCents: cents(fd, "price"),
    financingMonths: num(fd, "financingMonths"),
    annualRatePercent: num(fd, "annualRate"),
    monthlySavingsCents: cents(fd, "monthlySavings"),
    monthlyExtraRevenueCents: cents(fd, "monthlyExtraRevenue"),
    monthlyUpkeepCents: cents(fd, "monthlyUpkeep"),
    lifetimeMonths: num(fd, "lifetimeMonths"),
  });
}

export async function simulateAction(_: SimState, fd: FormData): Promise<SimState> {
  const ctx = await requireCtx();
  const kind = str(fd, "kind") ?? "";
  const inputs = inputsFrom(kind, fd);
  try {
    return { result: await runSimulation(ctx, kind, inputs), inputs, kind };
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    console.error(e);
    return { error: "Erreur technique. Réessayez." };
  }
}

export async function saveScenarioAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    let inputs: Record<string, unknown>;
    try {
      inputs = JSON.parse(str(fd, "inputs") ?? "{}");
    } catch {
      throw new AppError("Scénario invalide", "invalid");
    }
    await saveScenario(ctx, { name: str(fd, "name") ?? "", kind: (str(fd, "kind") ?? "") as "hire", inputs });
    return "Scénario enregistré";
  });
}

export async function deleteScenarioAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => void (await deleteScenario(ctx, str(fd, "id") ?? "")));
}
