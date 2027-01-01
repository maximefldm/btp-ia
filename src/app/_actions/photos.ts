"use server";
import { requireCtx } from "@/server/auth/session";
import { deleteDocument, updateDocument } from "@/server/services/documents";
import { setPhotoZone } from "@/server/services/quality";
import type { ActionState } from "@/lib/forms";
import { AppError } from "@/server/lib/errors";
import { run } from "./run";

/** Gestes sur une ou plusieurs photos : page Photos d'un chantier et plein écran. Les droits sont contrôlés par les services. */
const some = (ids: string[]) => {
  if (!ids.length || ids.length > 60) throw new AppError("Choisissez entre 1 et 60 photos", "invalid");
  return ids;
};
const n = (k: number, one: string, many: string) => `${k} ${k > 1 ? many : one}`;

export async function deletePhotosAction(ids: string[]): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    for (const id of some(ids)) await deleteDocument(ctx, id);
    return n(ids.length, "photo supprimée", "photos supprimées");
  });
}

/** Montrée ou retirée de l'espace client. */
export async function showToClientAction(ids: string[], on: boolean): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    for (const id of some(ids)) await updateDocument(ctx, { id, visibility: on ? "client" : "internal" });
    return on ? n(ids.length, "photo visible dans l'espace du client", "photos visibles dans l'espace du client") : "Retirée de l'espace du client";
  });
}

export async function movePhotosAction(siteId: string, ids: string[], zoneId: string | null): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => n(await setPhotoZone(ctx, { siteId, photoIds: some(ids), zoneId }), "photo rangée", "photos rangées"));
}

export async function captionPhotoAction(id: string, description: string): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await updateDocument(ctx, { id, description: description.trim() || null });
    return "Légende enregistrée";
  });
}
