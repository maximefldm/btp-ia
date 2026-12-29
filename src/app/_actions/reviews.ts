"use server";
import { requireCtx } from "@/server/auth/session";
import * as reviews from "@/server/services/reviews";
import { AppError } from "@/server/lib/errors";
import { list, str, type ActionState } from "@/lib/forms";
import { run } from "./run";

export async function saveReviewSettingsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await reviews.saveReviewSettings(ctx, { selected: list(fd, "selected"), auto: str(fd, "auto") ?? "off", consent: str(fd, "consent") === "1", signature: str(fd, "signature"), guidance: str(fd, "guidance") });
  });
}

export async function syncReviewsAction(): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await reviews.syncReviewsNow(ctx);
    return "Avis à jour";
  });
}

/** Un seul formulaire par avis : le bouton cliqué dit quoi faire du texte. */
export async function reviewAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const id = str(fd, "id") ?? "";
  return run(async () => {
    const text = str(fd, "reply") ?? "";
    switch (str(fd, "do")) {
      case "publish":
        await reviews.publishReviewReply(ctx, id, text);
        return "Réponse envoyée à Google, qui la vérifie avant de l'afficher";
      case "draft":
        await reviews.draftReviewReply(ctx, id);
        return "Texte proposé : relisez-le";
      case "save":
        await reviews.saveReviewDraft(ctx, id, text);
        return "Texte enregistré";
      case "delete":
        await reviews.deleteReviewReply(ctx, id);
        return "Réponse supprimée de Google";
      case "dismiss":
        await reviews.setReviewDismissed(ctx, id, true);
        return "Avis classé";
      case "restore":
        await reviews.setReviewDismissed(ctx, id, false);
        return "Avis remis dans la liste";
      default:
        throw new AppError("Action inconnue", "invalid");
    }
  });
}
