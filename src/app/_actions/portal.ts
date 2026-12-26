"use server";
import { headers } from "next/headers";
import { requireCtx } from "@/server/auth/session";
import { clientDecideQuote } from "@/server/services/portal";
import { requestQuoteRenewal } from "@/server/services/billing";
import { inviteMember } from "@/server/services/accounts";
import { str, type ActionState } from "@/lib/forms";
import { run } from "./run";

export async function decideQuoteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const h = await headers();
  const decision = str(fd, "decision") === "accepted" ? "accepted" : "refused";
  return run(async () => {
    await clientDecideQuote(ctx, str(fd, "id") ?? "", {
      decision,
      signerName: str(fd, "signerName") ?? undefined,
      reason: str(fd, "reason") ?? undefined,
      consent: str(fd, "consent") === "1",
      ip: h.get("x-forwarded-for")?.split(",")[0].trim() ?? h.get("x-real-ip"),
      userAgent: h.get("user-agent"),
    });
    return decision === "accepted" ? "Devis accepté. Merci, l'entreprise est prévenue." : "Refus transmis à l'entreprise.";
  });
}

export async function renewQuoteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await requestQuoteRenewal(ctx, str(fd, "id") ?? "");
    return "Demande transmise. L'entreprise vous répondra.";
  });
}

export async function inviteClientAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const r = await inviteMember(ctx, { email: str(fd, "email") ?? "", role: "client", clientId: str(fd, "clientId") });
    return `Invitation créée. Lien à transmettre au client (valable 7 jours) : ${r.link}`;
  });
}
