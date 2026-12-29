"use server";
import { requireCtx } from "@/server/auth/session";
import { writeSocialPosts } from "@/server/ai/social";
import { AppError } from "@/server/lib/errors";
import { uploadDocument } from "@/server/services/documents";
import { redirect } from "next/navigation";
import * as social from "@/server/services/social";
import { str, type ActionState } from "@/lib/forms";
import { dateTimeFr } from "@/lib/format";
import { NETWORK_LABEL, type Network, type TargetStatus } from "@/lib/social";
import { run } from "./run";

const names = (l: { network: Network }[]) => l.map((t) => NETWORK_LABEL[t.network]).join(", ");

export async function saveSocialAction(input: social.SocialInput): Promise<{ error?: string; ok?: string; id?: string }> {
  const ctx = await requireCtx();
  let id: string | undefined;
  const r = await run(async () => {
    const p = await social.saveSocialPost(ctx, input);
    id = p.id;
    if (input.mode === "draft") return "Brouillon enregistré";
    if (input.mode === "schedule") return `Programmé pour le ${dateTimeFr(p.scheduledAt!)}`;
    const is = (...s: TargetStatus[]) => p.targets.filter((t) => s.includes(t.status));
    return [
      is("published").length && `En ligne sur ${names(is("published"))}`,
      is("todo").length && `À publier vous-même sur ${names(is("todo"))}`,
      is("waiting", "sending", "posting").length && `Envoi en cours sur ${names(is("waiting", "sending", "posting"))}`,
      is("failed", "check").length && `À vérifier sur ${names(is("failed", "check"))}`,
    ].filter(Boolean).join(". ");
  });
  return { error: r?.error, ok: r?.ok, id };
}

/** Photo prise dans l'appareil, déjà allégée : rangée dans les documents, puis choisie. */
export async function addSocialPhotoAction(fd: FormData): Promise<{ error?: string; photo?: { id: string; name: string; siteId: string | null; siteName: null } }> {
  const ctx = await requireCtx();
  let photo;
  const r = await run(async () => {
    const f = fd.get("file");
    if (!(f instanceof File) || !f.type.startsWith("image/")) throw new AppError("Photo attendue", "invalid");
    const d = await uploadDocument(ctx, { kind: "photo", siteId: str(fd, "siteId") }, { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
    photo = { id: d.id, name: d.name, siteId: d.siteId, siteName: null };
  });
  return r?.error ? { error: r.error } : { photo };
}

export async function writeSocialAction(input: unknown): Promise<{ error?: string; result?: Awaited<ReturnType<typeof writeSocialPosts>> }> {
  const ctx = await requireCtx();
  let result;
  const r = await run(async () => { result = await writeSocialPosts(ctx, input); });
  return r?.error ? { error: r.error } : { result };
}

export async function socialPostAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const id = str(fd, "id") ?? "", what = str(fd, "do");
  const r = await run(async () => {
    if (what === "delete") return void (await social.deleteSocialPost(ctx, id));
    if (what !== "unschedule") throw new AppError("Action inconnue", "invalid");
    await social.unscheduleSocialPost(ctx, id);
    return "Programmation annulée, le texte reste en brouillon";
  });
  if (what === "delete" && !r?.error) redirect("/publications");
  return r;
}

export async function socialTargetAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const what = str(fd, "do");
    const t = await social.resolveSocialTarget(ctx, { id: str(fd, "id"), do: what, url: str(fd, "url") });
    if (what === "published") return "Noté comme publié";
    if (what === "skip") return "Laissé de côté";
    if (t?.status === "published") return "En ligne";
    if (t && t.status !== "waiting") throw new AppError(t.lastError ?? "L'envoi a échoué", "invalid");
    return "Envoi en cours";
  });
}

export async function socialPageAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await social.selectSocialPage(ctx, { provider: str(fd, "provider"), pageId: str(fd, "pageId") });
    return "Page choisie";
  });
}
