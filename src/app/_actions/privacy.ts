"use server";
import { requireCtx, requireCtxEvenLocked } from "@/server/auth/session";
import { rateLimit } from "@/server/lib/rate-limit";
import { cancelClosure, eraseClient, eraseWorker, requestClosure, saveRetention } from "@/server/services/privacy";
import { RETENTION_KEYS } from "@/lib/privacy";
import { dateFr } from "@/lib/format";
import { num, str, type ActionState } from "@/lib/forms";
import { run } from "./run";

export async function saveRetentionAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await saveRetention(ctx, Object.fromEntries(RETENTION_KEYS.map((k) => [k, num(fd, k)])));
    return "Durées enregistrées, appliquées chaque jour";
  });
}

export async function eraseClientAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const r = await eraseClient(ctx, { id: str(fd, "id"), confirm: str(fd, "confirm") ?? "" });
    const kept = r.legalHold ? "Nom et adresse conservés pour la comptabilité et la garantie, le reste est effacé." : "Client effacé.";
    return r.files ? `${kept} Il reste ${r.files} document(s) ou photo(s) sur ses chantiers : supprimez ceux qui le concernent.` : kept;
  });
}

export async function eraseWorkerAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await eraseWorker(ctx, { id: str(fd, "id"), confirm: str(fd, "confirm") ?? "" });
    return "Coordonnées effacées, accès coupé";
  });
}

export async function requestClosureAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtxEvenLocked();
  if (!(await rateLimit(`closure:${ctx.userId}`, 5, 60 * 60_000))) return { error: "Trop de tentatives. Réessayez plus tard." };
  return run(async () => `Toutes les données seront effacées le ${dateFr(await requestClosure(ctx, { password: str(fd, "password") ?? "", confirm: str(fd, "confirm") ?? "" }))}. Vous pouvez annuler jusque-là.`);
}

export async function cancelClosureAction(_: ActionState): Promise<ActionState> {
  const ctx = await requireCtxEvenLocked();
  return run(async () => {
    await cancelClosure(ctx);
    return "Fermeture annulée";
  });
}
