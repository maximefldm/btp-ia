"use server";
import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { MAX_UPLOAD_BYTES } from "@/server/services/documents";
import * as tasks from "@/server/services/tasks";
import { AppError } from "@/server/lib/errors";
import { list, num, str, type ActionState } from "@/lib/forms";
import { run } from "./run";

export async function updateTaskAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await tasks.updateTask(ctx, str(fd, "id") ?? "", {
      expectedVersion: num(fd, "version") ?? undefined,
      title: str(fd, "title") ?? "",
      description: str(fd, "description"),
      startDate: str(fd, "startDate"),
      dueDate: str(fd, "dueDate"),
      priority: num(fd, "priority") ?? 2,
      estimatedHours: num(fd, "estimatedHours"),
      requiresValidation: fd.get("requiresValidation") === "on",
      requiresProof: fd.get("requiresProof") === "on",
      // Sans l'accès aux équipes ou aux autres tâches, ces champs ne sont pas affichés : on n'y touche pas.
      ...(fd.has("teamShown") ? { assigneeIds: list(fd, "assigneeIds"), leadWorkerId: str(fd, "leadWorkerId") } : {}),
      ...(fd.has("depsShown") ? { dependsOnIds: list(fd, "dependsOnIds") } : {}),
    });
  });
}

export async function commentTaskAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await tasks.addTaskComment(ctx, { taskId: str(fd, "taskId"), body: str(fd, "body") ?? "" });
    return "Commentaire ajouté";
  });
}

export async function returnTaskAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await tasks.returnTask(ctx, { taskId: str(fd, "taskId"), body: str(fd, "body") ?? "" });
    return "Tâche renvoyée, l'équipe est prévenue";
  });
}

export async function attachToTaskAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const files = fd.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
    if (!files.length) throw new AppError("Choisissez au moins un fichier", "invalid");
    if (files.length > 10) throw new AppError("10 fichiers maximum par envoi", "limit");
    if (files.some((f) => f.size > MAX_UPLOAD_BYTES)) throw new AppError("Fichier trop volumineux", "limit");
    const proof = fd.get("proof") === "on";
    await tasks.attachToTask(ctx, { taskId: str(fd, "taskId"), proof, description: str(fd, "description") }, await Promise.all(files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }))));
    return proof ? "Preuve ajoutée" : files.length > 1 ? "Fichiers ajoutés" : "Fichier ajouté";
  });
}

export async function deleteTaskAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const res = await run(async () => void (await tasks.deleteTask(ctx, str(fd, "id") ?? "")));
  if (res?.error) return res;
  redirect("/planning");
}
