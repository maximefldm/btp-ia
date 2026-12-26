"use server";
import { requireCtx } from "@/server/auth/session";
import * as crm from "@/server/services/crm";
import { cents, num, str, type ActionState } from "@/lib/forms";
import { run } from "./run";

export async function addClientNoteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await crm.addClientNote(ctx, { clientId: str(fd, "clientId"), kind: str(fd, "kind") ?? undefined, body: str(fd, "body") ?? "", date: str(fd, "date") });
    return "Échange ajouté";
  });
}

export async function deleteClientNoteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => void (await crm.deleteClientNote(ctx, str(fd, "id") ?? "")));
}

export async function saveOpportunityAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await crm.saveOpportunity(
      ctx,
      { clientId: str(fd, "clientId"), title: str(fd, "title") ?? "", stage: str(fd, "stage") ?? undefined, amountCents: cents(fd, "amount"), probability: num(fd, "probability"), nextAction: str(fd, "nextAction"), nextActionOn: str(fd, "nextActionOn"), lostReason: str(fd, "lostReason") },
      str(fd, "id"),
    );
    return "Opportunité enregistrée";
  });
}

/** Changement d'étape seul, depuis le tableau. */
export async function moveOpportunityAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => void (await crm.saveOpportunity(ctx, { stage: str(fd, "stage") }, str(fd, "id"))));
}

export async function deleteOpportunityAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => void (await crm.deleteOpportunity(ctx, str(fd, "id") ?? "")));
}
