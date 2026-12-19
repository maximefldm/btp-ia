import "server-only";
import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { AppError } from "@/server/lib/errors";
import type { ActionState } from "@/lib/forms";

/** Exécute une mutation et convertit les erreurs métier en message affichable. */
export async function run(fn: () => Promise<string | void>): Promise<ActionState> {
  try {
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
