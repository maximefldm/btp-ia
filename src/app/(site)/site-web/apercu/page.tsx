import { notFound, redirect } from "next/navigation";
import { LiveSite } from "@/components/artisan-site/live";
import { requireCtx } from "@/server/auth/session";
import { nativeApp } from "@/server/lib/native";
import { canWebsite, previewWebsite } from "@/server/services/websites";

export const metadata = { title: "Aperçu de mon site", robots: { index: false } };

export default async function PreviewPage() {
  const ctx = await requireCtx();
  if (!canWebsite(ctx) || (await nativeApp())) notFound();
  const site = await previewWebsite(ctx);
  if (!site) redirect("/site-web");
  return <LiveSite site={site} note="Aperçu : rien n'est envoyé. En ligne, la demande arrivera dans Prospection." />;
}
