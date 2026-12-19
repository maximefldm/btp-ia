"use server";
import { requireCtx } from "@/server/auth/session";
import { closeMyTicket, createTicket, decideGrant, replyMyTicket } from "@/server/services/support";
import { str, type ActionState } from "@/lib/forms";
import { run } from "./run";

export async function createTicketAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await createTicket(ctx, { subject: str(fd, "subject") ?? "", body: str(fd, "body") ?? "" });
    return "Demande envoyée au support";
  });
}

export async function replyTicketAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await replyMyTicket(ctx, str(fd, "ticketId") ?? "", str(fd, "body") ?? "");
    return "Message envoyé";
  });
}

export async function closeTicketAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await closeMyTicket(ctx, str(fd, "ticketId") ?? "");
    return "Ticket fermé";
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
