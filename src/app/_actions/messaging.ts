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
    const files = fd.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
    if (files.length) {
      const read = await Promise.all(files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })));
      await msg.postFiles(ctx, { channelId: str(fd, "channelId") ?? "", body: str(fd, "body") ?? "", clientMutationId: str(fd, "cmid"), replyToId: str(fd, "replyToId") }, read);
      return "";
    }
    await msg.postMessage(ctx, { channelId: str(fd, "channelId") ?? "", body: str(fd, "body") ?? "", documentIds: list(fd, "documentIds"), clientMutationId: str(fd, "cmid"), replyToId: str(fd, "replyToId") });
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

export async function createTopicAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  let id = "";
  const res = await run(async () => {
    id = (await msg.createTopic(ctx, { name: str(fd, "name") ?? "", siteId: str(fd, "siteId"), audience: list(fd, "audience"), readOnly: fd.get("readOnly") === "on" })).id;
  });
  if (res?.error) return res;
  redirect(`/messages/${id}`);
}

export async function updateChannelAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await msg.updateChannel(ctx, {
      channelId: str(fd, "channelId"),
      name: fd.has("name") ? str(fd, "name") : undefined,
      ...(fd.has("rules") ? { audience: list(fd, "audience"), restricted: fd.get("restricted") === "yes", readOnly: fd.get("readOnly") === "on" } : {}),
    });
  });
}

export async function addMembersAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const membershipIds = list(fd, "membershipIds");
    if (!membershipIds.length) throw new AppError("Choisissez au moins une personne", "invalid");
    await msg.addChannelMembers(ctx, { channelId: str(fd, "channelId"), membershipIds });
    return "Ajouté au groupe";
  });
}

export async function removeMemberAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  let self = false;
  const res = await run(async () => {
    self = (await msg.removeChannelMember(ctx, { channelId: str(fd, "channelId"), membershipId: str(fd, "membershipId") })).self;
  });
  if (res?.error || !self) return res;
  redirect("/messages");
}

export async function archiveChannelAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const res = await run(async () => void (await msg.archiveChannel(ctx, str(fd, "channelId") ?? "")));
  if (res?.error) return res;
  redirect("/messages");
}

export async function postVoiceMessageAction(fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const f = fd.get("audio");
    if (!(f instanceof File) || !f.size) throw new AppError("Enregistrement vide", "invalid");
    if (f.size > 10_000_000) throw new AppError("Message vocal trop long (10 Mo maximum)", "limit");
    const peaks = (str(fd, "peaks") ?? "").split(",").filter(Boolean).map(Number);
    await msg.postVoiceMessage(ctx, { channelId: str(fd, "channelId"), clientMutationId: str(fd, "cmid"), replyToId: str(fd, "replyToId"), seconds: Number(str(fd, "seconds") ?? 0), peaks }, { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
    return "Message vocal envoyé";
  });
}

export async function reactAction(id: string, emoji: string): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => void (await msg.reactToMessage(ctx, { id, emoji })));
}

/** Messages plus anciens, chargés en remontant la conversation. */
export async function olderMessagesAction(channelId: string, before: string) {
  const ctx = await requireCtx();
  const at = new Date(before);
  if (Number.isNaN(at.getTime())) return { messages: [], more: false };
  const { messages, more } = await msg.conversationView(ctx, channelId, { before: at });
  return { messages, more };
}
