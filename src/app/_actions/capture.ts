"use server";
import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { understandCapture } from "@/server/ai/understand";
import * as captures from "@/server/services/captures";
import { str, type ActionState } from "@/lib/forms";
import { run } from "./run";

/** Fiches « Montrer et dire ». La création passe par la file de l'appareil (offline-ops.ts). */
const id = (fd: FormData) => str(fd, "id") ?? "";

export async function understandAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => (await understandCapture(ctx, id(fd)), "Analyse prête"));
}
export async function editCaptureAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => (await captures.editCaptureText(ctx, { id: id(fd), text: str(fd, "text") }), "Texte corrigé"));
}
export async function captureReportAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => (await captures.fileCaptureReport(ctx, id(fd)), "Compte rendu rangé dans les documents du chantier"));
}
export async function deleteCaptureAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const r = await run(async () => void (await captures.deleteCapture(ctx, id(fd))));
  if (!r?.error) redirect("/capture");
  return r;
}
