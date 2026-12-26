"use server";
import { requireCtx } from "@/server/auth/session";
import * as planning from "@/server/services/planning";
import { updateTask } from "@/server/services/tasks";
import { str, type ActionState } from "@/lib/forms";
import { dateFr } from "@/lib/format";
import { run } from "./run";

export type Undo = Awaited<ReturnType<typeof planning.placeTask>>["before"];
export type PlaceState = { error?: string; ok?: string; warnings?: string[]; undo?: Undo };

const movedText = (n: number) => (n > 1 ? `Tâche déplacée, avec ${n - 1} autre${n > 2 ? "s" : ""} qui l'attend${n > 2 ? "ent" : ""}` : "Tâche déplacée");

export async function placeTaskAction(input: { id: string; startDate: string; dueDate: string; version: number }): Promise<PlaceState> {
  const ctx = await requireCtx();
  let extra: Pick<PlaceState, "warnings" | "undo"> = {};
  const r = await run(async () => {
    const p = await planning.placeTask(ctx, input);
    extra = { warnings: p.warnings, undo: p.before };
    return movedText(p.moved);
  });
  return { ...r, ...extra };
}

export async function undoPlaceAction(undo: Undo): Promise<PlaceState> {
  const ctx = await requireCtx();
  return (await run(async () => {
    await planning.restoreDates(ctx, undo);
    return "Déplacement annulé";
  })) ?? {};
}

/** Fiche ouverte depuis le planning : dates, tâches à attendre, travail dehors. */
export async function savePlanTaskAction(input: { id: string; version: number; startDate: string; dueDate: string; moved: boolean; dependsOnIds: string[]; outdoor: boolean | null }): Promise<PlaceState> {
  const ctx = await requireCtx();
  let extra: Pick<PlaceState, "warnings" | "undo"> = {};
  const r = await run(async () => {
    const t = await updateTask(ctx, input.id, { expectedVersion: input.version, dependsOnIds: input.dependsOnIds, outdoor: input.outdoor });
    if (!input.moved) return "Tâche enregistrée";
    const p = await planning.placeTask(ctx, { id: input.id, startDate: input.startDate, dueDate: input.dueDate, version: t.version });
    extra = { warnings: p.warnings, undo: p.before };
    return movedText(p.moved);
  });
  return { ...r, ...extra };
}

export async function applyReplanAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const r = await planning.applyReplan(ctx, { siteId: str(fd, "siteId"), signature: str(fd, "signature") });
    return [`${r.changes.length} tâche${r.changes.length > 1 ? "s replacées" : " replacée"}`, ...r.late.map((l) => `« ${l.name} » finirait le ${dateFr(l.newEnd)} : prévenez le client`)].join(". ");
  });
}

export async function chainTasksAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const r = await planning.chainTasks(ctx, str(fd, "siteId") ?? "");
    return `${r.links} tâche${r.links > 1 ? "s reliées" : " reliée"} à la précédente`;
  });
}
