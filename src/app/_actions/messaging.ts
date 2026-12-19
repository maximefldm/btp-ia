"use server";
import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import * as msg from "@/server/services/messaging";
import { list, str, type ActionState } from "@/lib/forms";
import { run } from "./run";
import { AppError } from "@/server/lib/errors";

export async function postMessageAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await msg.postMessage(ctx, { channelId: str(fd, "channelId") ?? "", body: str(fd, "body") ?? "", documentIds: list(fd, "documentIds"), clientMutationId: str(fd, "cmid") });
    return "";
  });
}

export async function deleteMessageAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await msg.deleteMessage(ctx, str(fd, "id") ?? "");
    return "Message retiré";
  });
}

export async function openSiteChannelAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  let id = "";
  const res = await run(async () => {
    id = (await msg.ensureSiteChannel(ctx, str(fd, "siteId") ?? "", (str(fd, "kind") ?? "site") as "site")).id;
  });
  if (res?.error) return res;
  redirect(`/messages/${id}`);
}

export async function newConversationAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  let id = "";
  const res = await run(async () => {
    id = (await msg.createConversation(ctx, { membershipIds: list(fd, "membershipIds"), name: str(fd, "name") })).id;
  });
  if (res?.error) return res;
  redirect(`/messages/${id}`);
}

export async function postVoiceMessageAction(fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const f = fd.get("audio");
    if (!(f instanceof File) || !f.size) throw new AppError("Enregistrement vide", "invalid");
    if (f.size > 10_000_000) throw new AppError("Message vocal trop long (10 Mo maximum)", "limit");
    await msg.postVoiceMessage(ctx, str(fd, "channelId") ?? "", { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }, str(fd, "cmid"));
    return "Message vocal envoyé";
  });
}
