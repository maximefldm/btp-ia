"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import * as ads from "@/server/services/ads";
import { connectLeadEmails, selectAdAccount } from "@/server/services/connections";
import { submitLeadForm } from "@/server/services/leads";
import { AppError } from "@/server/lib/errors";
import { clientIp } from "@/server/lib/limits";
import { rateLimit } from "@/server/lib/rate-limit";
import { cents, num, str, type ActionState } from "@/lib/forms";
import { run } from "./run";

const id = (fd: FormData) => str(fd, "id") ?? "";

export async function saveAdAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  let saved = "";
  const res = await run(async () => {
    const a = await ads.saveAd(ctx, {
      id: str(fd, "id"),
      channel: str(fd, "channel") as ads.AdChannel,
      name: str(fd, "name") ?? "",
      headline: str(fd, "headline") ?? "",
      body: str(fd, "body") ?? "",
      keywords: (str(fd, "keywords") ?? "").split("\n").map((k) => k.trim()).filter(Boolean),
      photoIds: [...new Set([str(fd, "photo1"), str(fd, "photo2")].filter((x) => x !== null))],
      city: str(fd, "city"),
      radiusKm: num(fd, "radiusKm") ?? undefined,
      budgetCents: cents(fd, "budget") ?? 0,
      days: num(fd, "days") ?? undefined,
      landingUrl: str(fd, "landingUrl"),
    });
    saved = a.id;
  });
  if (res?.error || str(fd, "id")) return res;
  redirect(`/prospects/ads/${saved}`);
}

export async function launchAdAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    if (str(fd, "confirm") !== "1") throw new AppError("Cochez la case pour confirmer la dépense", "invalid");
    await ads.launchAd(ctx, id(fd));
    return "Publicité en ligne";
  });
}

export async function pauseAdAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const on = str(fd, "on") === "1";
    await ads.setAdRunning(ctx, id(fd), on);
    return on ? "Publicité relancée" : "Publicité en pause";
  });
}

export async function publishedAdAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await ads.markPublished(ctx, id(fd), str(fd, "url"));
    return "Annonce notée comme en ligne";
  });
}

export async function deleteAdAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const res = await run(() => ads.deleteAd(ctx, id(fd)));
  if (res?.error) return res;
  redirect("/prospects/ads");
}

export async function adsCapAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const c = cents(fd, "cap");
    if (c == null) throw new AppError("Indiquez un montant", "invalid");
    await ads.setAdsCap(ctx, c);
    return "Plafond enregistré";
  });
}

export async function selectAdAccountAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(() => selectAdAccount(ctx, { provider: str(fd, "provider"), accountId: str(fd, "accountId"), pageId: str(fd, "pageId") }));
}

export async function connectLeadEmailsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await connectLeadEmails(ctx, { provider: str(fd, "provider"), domains: (str(fd, "domains") ?? "").split(/[\s,;]+/).map((d) => d.replace(/^.*@/, "")).filter(Boolean) });
    return "Relié";
  });
}

/** Page publique : aucune session, donc limite par adresse et champ piège contre les robots. */
export async function submitLeadAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const done = "Votre demande est envoyée. L'entreprise vous recontacte rapidement.";
    if (str(fd, "website")) return done;
    if (!(await rateLimit(`lead:${clientIp(await headers())}`, 6, 600_000))) throw new AppError("Trop de demandes, réessayez dans quelques minutes", "limit");
    await submitLeadForm(str(fd, "token") ?? "", { name: str(fd, "name") ?? "", phone: str(fd, "phone"), email: str(fd, "email"), city: str(fd, "city"), message: str(fd, "message") ?? "", optIn: str(fd, "optIn") === "1", source: str(fd, "source") ?? "website", adId: str(fd, "adId") });
    return done;
  });
}
