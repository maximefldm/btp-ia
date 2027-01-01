"use server";
import { headers } from "next/headers";
import { after } from "next/server";
import { requireCtx } from "@/server/auth/session";
import { closeMyTicket, createTicket, decideGrant, emailTeam, replyMyTicket, reportContent } from "@/server/services/support";
import { nativeApp } from "@/server/lib/native";
import { TICKET_KINDS, type TicketKind } from "@/lib/format";
import { str, type ActionState } from "@/lib/forms";
import { rateLimit } from "@/server/lib/rate-limit";
import { run } from "./run";

export async function createTicketAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  if (!(await rateLimit(`support:${ctx.userId}`, 20, 60 * 60_000))) return { error: "Beaucoup de demandes d'affilée. Réessayez dans une heure." };
  return run(async () => {
    const kind = str(fd, "kind") as TicketKind, page = str(fd, "page"), f = fd.get("file");
    const context = [page?.startsWith("/") && `Page : ${page.slice(0, 200)}`, `${(await nativeApp()) ? "Application" : "Navigateur"} : ${((await headers()).get("user-agent") ?? "inconnu").slice(0, 250)}`].filter(Boolean).join("\n");
    const file = f instanceof File && f.size ? { name: f.name, mime: f.type, bytes: new Uint8Array(await f.arrayBuffer()) } : null;
    const t = await createTicket(ctx, { kind: kind in TICKET_KINDS ? kind : "question", body: str(fd, "body") ?? "", context }, file);
    after(() => emailTeam(ctx, t.id, t.body).catch((e) => console.error("[support]", e)));
    return "Demande envoyée. La réponse arrivera ici et dans vos notifications.";
  });
}

/** Bouton « Signaler » sous une réponse de l'IA ou le message d'un collègue. */
export async function reportContentAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  if (!(await rateLimit(`report:${ctx.userId}`, 20, 60 * 60_000))) return { error: "Trop de signalements. Réessayez plus tard." };
  return run(async () => {
    const kind = str(fd, "kind") === "message" ? "message" : "ai";
    await reportContent(ctx, { kind, id: str(fd, "id") ?? undefined, text: (str(fd, "text") ?? "").slice(0, 4000) || undefined });
    return kind === "ai" ? "Signalé à l'équipe BTP IA" : "Signalé au patron";
  });
}

export async function replyTicketAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  if (!(await rateLimit(`support:${ctx.userId}`, 20, 60 * 60_000))) return { error: "Beaucoup de messages d'affilée. Réessayez dans une heure." };
  return run(async () => {
    const r = await replyMyTicket(ctx, str(fd, "ticketId") ?? "", str(fd, "body") ?? "");
    after(() => emailTeam(ctx, r.id, r.text).catch((e) => console.error("[support]", e)));
    return "Message envoyé";
  });
}

export async function closeTicketAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await closeMyTicket(ctx, str(fd, "ticketId") ?? "");
    return "Demande fermée";
  });
}

export async function decideGrantAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const d = str(fd, "decision");
  const decision = d === "approve" || d === "refuse" || d === "revoke" ? d : null;
  return run(async () => {
    if (!decision) return "Aucune décision";
    await decideGrant(ctx, str(fd, "grantId") ?? "", decision);
    return decision === "approve" ? "Accès accordé" : decision === "refuse" ? "Demande refusée" : "Accès révoqué";
  });
}
