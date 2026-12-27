"use server";
import { headers } from "next/headers";
import { getCtx, requireCtx } from "@/server/auth/session";
import { refuseByLink, renewByLink, saveSignSms, sendCode, signQuote, withdraw } from "@/server/services/signing";
import { AppError } from "@/server/lib/errors";
import { visitorOf } from "@/server/lib/limits";
import { rateLimit } from "@/server/lib/rate-limit";
import { str, type ActionState } from "@/lib/forms";
import { run } from "./run";

/** Pages ouvertes sans compte : limite par adresse, en plus de celle de chaque devis. */
async function visitor(kind: string, max: number) {
  const v = visitorOf(await headers());
  if (!(await rateLimit(`sign:${kind}:${v.ip ?? "local"}`, max, 3_600_000))) throw new AppError("Trop de demandes : réessayez dans une heure", "limit");
  return v;
}

export async function sendCodeAction(token: string, channel: string): Promise<ActionState> {
  return run(async () => `Code envoyé à ${await sendCode(token, channel, await visitor("code", 20))}. Il est valable 10 minutes.`);
}

export async function signQuoteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    await signQuote(
      str(fd, "token") ?? "",
      { name: str(fd, "name") ?? "", code: str(fd, "code")?.replace(/\s/g, ""), drawing: str(fd, "drawing"), typed: str(fd, "typed") === "1", consent: (str(fd, "consent") === "1") as true, earlyStart: str(fd, "earlyStart") === "1", sha256: str(fd, "sha256") ?? "" },
      await visitor("sign", 40),
      await getCtx(),
    );
    return "Devis signé.";
  });
}

export async function refuseQuoteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    await visitor("refuse", 20);
    await refuseByLink(str(fd, "token") ?? "", str(fd, "reason"), await getCtx());
    return "Refus transmis à l'entreprise.";
  });
}

export async function renewQuoteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    await visitor("renew", 20);
    await renewByLink(str(fd, "token") ?? "");
    return "Demande transmise. L'entreprise vous répondra.";
  });
}

export async function withdrawQuoteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    await withdraw(str(fd, "token") ?? "", { name: str(fd, "name") ?? "", email: str(fd, "email") ?? "" }, await visitor("withdraw", 20));
    return "Rétractation enregistrée.";
  });
}

export async function saveSignSmsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(() => saveSignSms(ctx, str(fd, "signSms") === "1"));
}
