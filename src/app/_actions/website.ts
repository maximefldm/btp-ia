"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { requireCtx, requirePlatformAdmin } from "@/server/auth/session";
import { writeWebsite } from "@/server/ai/website";
import { AppError } from "@/server/lib/errors";
import { clientIp } from "@/server/lib/limits";
import { nativeApp } from "@/server/lib/native";
import { rateLimit } from "@/server/lib/rate-limit";
import * as websites from "@/server/services/websites";
import type { QuoteRequest } from "@/components/artisan-site/site";
import { str, type ActionState } from "@/lib/forms";
import { run } from "./run";

export async function createWebsiteAction(): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => { await websites.createWebsite(ctx); return "Votre site est prêt à être relu"; });
}

export async function saveWebsiteAction(content: websites.WebsiteInput): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => { await websites.saveWebsite(ctx, content); return "Site enregistré"; });
}

export async function writeWebsiteAction(about: string): Promise<{ error?: string; texts?: Awaited<ReturnType<typeof writeWebsite>> }> {
  const ctx = await requireCtx();
  let texts;
  const res = await run(async () => { texts = await writeWebsite(ctx, String(about)); });
  return res?.error ? { error: res.error } : { texts };
}

export async function publishWebsiteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const on = str(fd, "on") === "1";
  return run(async () => { await websites.publishWebsite(ctx, on); return on ? "Votre site est en ligne" : "Votre site n'est plus visible"; });
}

export async function buyWebsiteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  let url = "";
  const res = await run(async () => {
    // Règle 3.1.1 d'Apple, politique Paiements de Google : rien ne se vend dans l'application.
    if (await nativeApp()) throw new AppError("Ouvrez BTP IA dans un navigateur", "forbidden");
    url = await websites.buyWebsite(ctx, str(fd, "terms") === "1");
  });
  if (res?.error) return res;
  redirect(url);
}

/** Demande de devis faite par un visiteur, sans compte. */
export async function websiteQuoteAction(slug: string, r: QuoteRequest): Promise<{ ok: boolean; message: string }> {
  const done = "Votre demande est envoyée. On vous recontacte rapidement.";
  if (r?.trap) return { ok: true, message: done };
  const res = await run(async () => {
    if (!(await rateLimit(`lead:${clientIp(await headers())}`, 6, 600_000))) throw new AppError("Trop de demandes, réessayez dans quelques minutes", "limit");
    await websites.websiteLead(String(slug), r);
    return done;
  });
  return res?.error ? { ok: false, message: res.error } : { ok: true, message: done };
}

export async function saveWebsiteSettingsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requirePlatformAdmin();
  return run(async () => { await websites.saveWebsiteSettings(admin, { salesOpen: str(fd, "salesOpen") === "1", sellerName: str(fd, "sellerName"), sellerSiret: str(fd, "sellerSiret"), termsUrl: str(fd, "termsUrl") }); return "Réglages enregistrés"; });
}
export async function websiteDomainAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requirePlatformAdmin();
  return run(async () => { await websites.setWebsiteDomain(admin, { id: str(fd, "id") ?? "", domain: str(fd, "domain") }); return "Adresse enregistrée"; });
}
