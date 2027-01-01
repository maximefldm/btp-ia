"use server";
import { requireCtx } from "@/server/auth/session";
import { inviteMember } from "@/server/services/accounts";
import { str, type ActionState } from "@/lib/forms";
import { run } from "./run";

export async function inviteClientAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const r = await inviteMember(ctx, { email: str(fd, "email") ?? "", role: "client", clientId: str(fd, "clientId") });
    return `Invitation créée. Lien à transmettre au client (valable 7 jours) : ${r.link}`;
  });
}
