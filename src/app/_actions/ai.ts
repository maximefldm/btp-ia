"use server";
import { requireCtx } from "@/server/auth/session";
import { decidePendingAction } from "@/server/ai/executor";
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
