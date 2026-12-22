"use server";
import { requireCtx } from "@/server/auth/session";
import * as jobs from "@/server/services/job-ads";
import { AppError } from "@/server/lib/errors";
import { str, type ActionState } from "@/lib/forms";
import { run } from "./run";

const id = (fd: FormData) => str(fd, "id") ?? "";
const words = (v: string | null, sep: RegExp) => (v ?? "").split(sep).map((x) => x.trim()).filter(Boolean);

export async function saveJobSearchAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await jobs.saveJobSearch(ctx, { keywords: words(str(fd, "keywords"), /[,;\n]+/), departments: words(str(fd, "departments"), /[\s,;]+/), tenders: str(fd, "tenders") === "1", autoReply: str(fd, "autoReply") === "1", template: str(fd, "template") ?? "" });
  });
}

export async function searchNowAction(): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const n = await jobs.searchNow(ctx);
    return n ? `${n} nouvelle(s) annonce(s)` : "Rien de nouveau pour vos mots-clés";
  });
}

/** Un seul formulaire par annonce : le bouton cliqué dit quoi faire du texte. */
export async function jobAdAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const text = str(fd, "reply");
    switch (str(fd, "do")) {
      case "send":
        await jobs.sendJobAdReply(ctx, id(fd), text ?? "");
        return "Réponse envoyée";
      case "answered":
        await jobs.markJobAdAnswered(ctx, id(fd), text);
        return "Noté : l'annonce est suivie dans vos prospects";
      case "draft":
        await jobs.draftJobAdReply(ctx, id(fd));
        return "Texte proposé : relisez-le";
      case "save":
        await jobs.saveJobAdReply(ctx, id(fd), text ?? "");
        return "Texte enregistré";
      case "dismiss":
        await jobs.setJobAdDismissed(ctx, id(fd), true);
        return "Annonce écartée";
      case "restore":
        await jobs.setJobAdDismissed(ctx, id(fd), false);
        return "Annonce remise dans la liste";
      default:
        throw new AppError("Action inconnue", "invalid");
    }
  });
}
