import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { AppError } from "@/server/lib/errors";
import { clientIp } from "@/server/lib/limits";
import { rateLimit } from "@/server/lib/rate-limit";
import type { ActionState } from "@/lib/forms";

/** Saisie rejouée depuis la file d'un appareil : les erreurs remontent telles quelles, car une panne se réessaie et un refus non. */
export const replaying = new AsyncLocalStorage<true>();

/** Exécute une mutation et convertit les erreurs métier en message affichable. */
export async function run(fn: () => Promise<string | void>): Promise<ActionState> {
  if (replaying.getStore()) {
    const ok = await fn();
    revalidatePath("/", "layout");
    return { ok: ok ?? "Enregistré" };
  }
  try {
    if (!(await rateLimit(`action:${clientIp(await headers())}`, 240, 60_000))) return { error: "Trop de demandes, patientez une minute." };
    const ok = await fn();
    revalidatePath("/", "layout");
    return { ok: ok ?? "Enregistré" };
  } catch (e) {
    unstable_rethrow(e);
    if (e instanceof AppError) return { error: e.message };
    console.error(e);
    return { error: "Erreur technique. Réessayez." };
  }
}
