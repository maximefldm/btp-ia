"use server";
import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { deleteCallNote, retryCallNote, saveCallNotesSetting } from "@/server/services/call-notes";
import { str, type ActionState } from "@/lib/forms";
import { run } from "./run";

export async function deleteCallNoteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const r = await run(async () => {
    await deleteCallNote(ctx, str(fd, "id") ?? "");
    return "Effacé";
  });
  if (!r?.error) redirect("/messages/appels");
  return r;
}
export async function retryCallNoteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => void (await retryCallNote(ctx, str(fd, "id") ?? "")));
}
export async function callNotesSettingAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const on = str(fd, "on") === "yes";
  return run(async () => {
    await saveCallNotesSetting(ctx, on);
    return on ? "Les appels peuvent être écrits, avec l'accord des deux personnes" : "Plus aucun appel ne peut être écrit";
  });
}
