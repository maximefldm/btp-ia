"use server";
import { requireCtx } from "@/server/auth/session";
import { saveMemberOverrides, saveRoleMatrix } from "@/server/services/permissions-admin";
import { str, type ActionState } from "@/lib/forms";
import { run } from "./run";

const values = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([k, v]) => k.startsWith("p:") && typeof v === "string").map(([k, v]) => [k.slice(2), v]));

export async function saveRoleMatrixAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const n = await saveRoleMatrix(ctx, str(fd, "role") ?? "", values(fd));
    return n ? `${n} droit(s) modifié(s)` : "Aucun changement";
  });
}

export async function saveMemberOverridesAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const n = await saveMemberOverrides(ctx, str(fd, "membershipId") ?? "", values(fd));
    return n ? `${n} exception(s) modifiée(s)` : "Aucun changement";
  });
}
