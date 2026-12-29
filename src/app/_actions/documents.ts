"use server";
import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import * as docs from "@/server/services/documents";
import { str, type ActionState } from "@/lib/forms";
import { AppError } from "@/server/lib/errors";
import { run } from "./run";

const MAX_FILES = 20;
const uploadFields = (fd: FormData) => ({ siteId: str(fd, "siteId"), clientId: str(fd, "clientId"), kind: str(fd, "kind") ?? undefined, folderId: str(fd, "folderId"), visibility: str(fd, "visibility") ?? undefined, description: str(fd, "description") });

export async function uploadDocumentsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const files = fd.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  return run(async () => {
    if (!files.length) throw new AppError("Choisissez au moins un fichier", "invalid");
    if (files.length > MAX_FILES) throw new AppError(`${MAX_FILES} fichiers maximum par envoi`, "limit");
    const meta = uploadFields(fd);
    for (const f of files) {
      if (f.size > docs.MAX_UPLOAD_BYTES) throw new AppError(`« ${f.name} » dépasse 25 Mo`, "limit");
      await docs.uploadDocument(ctx, meta, { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
    }
    return files.length > 1 ? `${files.length} fichiers ajoutés` : "Fichier ajouté";
  });
}

/** Envoi direct au stockage : null si le stockage ne le permet pas (l'envoi normal prend le relais). */
export async function startUploadAction(input: { siteId: string | null; size: number }): Promise<{ error?: string; upload?: Awaited<ReturnType<typeof docs.startDirectUpload>> }> {
  const ctx = await requireCtx();
  let upload: Awaited<ReturnType<typeof docs.startDirectUpload>> = null;
  const res = await run(async () => {
    upload = await docs.startDirectUpload(ctx, input);
  });
  return { error: res?.error, upload };
}

export async function finishUploadAction(up: { key: string; until: number; ticket: string; name: string }, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const preview = fd.get("preview"), media = str(fd, "media");
    await docs.finishDirectUpload(ctx, uploadFields(fd), up, preview instanceof File && preview.size && preview.size < 4_000_000 && media ? { bytes: new Uint8Array(await preview.arrayBuffer()), info: JSON.parse(media) } : undefined);
  });
}

export async function createFolderAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await docs.createFolder(ctx, { siteId: str(fd, "siteId"), name: str(fd, "name") ?? "" });
    return "Dossier créé";
  });
}

export async function updateDocumentAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await docs.updateDocument(ctx, {
      id: str(fd, "id"),
      name: str(fd, "name") ?? undefined,
      folderId: fd.has("folderId") ? str(fd, "folderId") : undefined,
      clientId: fd.has("clientId") ? str(fd, "clientId") : undefined,
      kind: str(fd, "kind") ?? undefined,
      visibility: str(fd, "visibility") ?? undefined,
      description: fd.has("description") ? str(fd, "description") : undefined,
    });
  });
}

export async function deleteDocumentAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  let back = "/documents";
  const res = await run(async () => {
    const r = await docs.deleteDocument(ctx, str(fd, "id") ?? "");
    if (r.siteId) back = `/sites/${r.siteId}`;
  });
  if (res?.error) return res;
  redirect(back);
}

export async function commentDocumentAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await docs.addDocumentComment(ctx, { documentId: str(fd, "documentId"), body: str(fd, "body") ?? "", visibility: str(fd, "visibility") ?? undefined });
    return "Commentaire ajouté";
  });
}

export async function addVersionAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  let id = "";
  const res = await run(async () => {
    const f = fd.get("file");
    if (!(f instanceof File) || !f.size) throw new AppError("Choisissez le nouveau fichier", "invalid");
    if (f.size > docs.MAX_UPLOAD_BYTES) throw new AppError("Fichier trop volumineux", "limit");
    id = (await docs.addDocumentVersion(ctx, str(fd, "id") ?? "", { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })).id;
  });
  if (res?.error) return res;
  redirect(`/documents/${id}`);
}

/** Enregistre la version annotée d'une photo (PNG dessiné dans le navigateur). */
export async function saveAnnotationAction(fd: FormData): Promise<ActionState & { id?: string }> {
  const ctx = await requireCtx();
  const file = fd.get("image");
  let newId: string | undefined;
  const r = await run(async () => {
    if (!(file instanceof File) || !file.size) throw new AppError("Image manquante", "invalid");
    if (file.size > docs.MAX_UPLOAD_BYTES) throw new AppError("Image trop volumineuse", "limit");
    let annotations: unknown[] = [];
    try {
      const parsed = JSON.parse(str(fd, "annotations") ?? "[]");
      if (Array.isArray(parsed)) annotations = parsed;
    } catch {
      throw new AppError("Annotations illisibles");
    }
    const d = await docs.saveAnnotatedPhoto(ctx, str(fd, "id") ?? "", new Uint8Array(await file.arrayBuffer()), annotations, str(fd, "replace") === "1");
    newId = d.id;
    return "Version annotée enregistrée";
  });
  return { ...r, id: newId };
}
