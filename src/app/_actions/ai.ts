"use server";
import type { ShownCard } from "@/lib/assistant-cards";
import { requireCtx } from "@/server/auth/session";
import { decidePendingAction } from "@/server/ai/executor";
import { undoAction } from "@/server/ai/undo";
import { saveAiConsent, saveAssistantTrust } from "@/server/services/accounts";
import { addDevice, removeDevice } from "@/server/services/assistant-devices";
import { listRecipients, sendDirectMessage } from "@/server/services/messaging";
import { TRUST_KEYS } from "@/lib/assistant-trust";
import { run } from "./run";
import type { ActionState } from "@/lib/forms";
import { str } from "@/lib/forms";

export async function decideAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const approve = str(fd, "decision") === "approve";
    const res = await decidePendingAction(ctx, str(fd, "id") ?? "", approve);
    if (!approve) return "Action refusée";
    if (res.status === "executed") return "Action exécutée";
    if (res.status === "error") throw new (await import("@/server/lib/errors")).AppError(res.error);
    return "Traité";
  });
}

/** « Valider » sous une fiche de la conversation : renvoie la fiche telle qu'elle a été enregistrée. */
export async function approveCardAction(id: string): Promise<{ error?: string; card?: ShownCard }> {
  const ctx = await requireCtx();
  let card: ShownCard | undefined;
  const r = await run(async () => {
    const res = await decidePendingAction(ctx, String(id), true);
    if (res.status === "error") throw new (await import("@/server/lib/errors")).AppError(res.error);
    if ("card" in res) card = res.card ?? undefined;
  });
  return r?.error ? { error: r.error } : { card };
}

/** Bouton Annuler sous une action que l'assistant vient de faire. */
export async function undoAssistantAction(conversationId: string, callId: string): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await undoAction(ctx, String(conversationId), String(callId));
    return "Annulé";
  });
}

export async function saveAiConsentAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const yes = str(fd, "consent") === "yes";
  return run(async () => {
    await saveAiConsent(ctx, yes ? "yes" : "no");
    return yes ? "L'assistant IA est autorisé" : "L'assistant IA est coupé pour vous";
  });
}

export async function saveTrustAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await saveAssistantTrust(ctx, Object.fromEntries(TRUST_KEYS.flatMap((k) => (str(fd, k) ? [[k, str(fd, k)]] : []))));
  });
}

/** Note vocale envoyée telle quelle à une personne, quand l'assistant n'est pas disponible. */
export async function noteRecipients() {
  const ctx = await requireCtx();
  return listRecipients(ctx).catch(() => []);
}
export async function sendNoteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const r = await sendDirectMessage(ctx, { to: str(fd, "to") ?? "", body: str(fd, "body") ?? "" });
    return `Envoyé à ${r.to}`;
  });
}

export async function addDeviceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => `Jeton à copier maintenant, il ne sera plus affiché : ${await addDevice(ctx, str(fd, "name"))}`);
}
export async function removeDeviceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await removeDevice(ctx, str(fd, "id") ?? "");
    return "Appareil retiré";
  });
}
