import { z } from "zod";
import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { socialSetup } from "@/server/services/social";
import { SocialForm } from "@/components/social-form";
import { LinkButton, PageHeader } from "@/components/ui";

export const metadata = { title: "Nouvelle publication" };
// Publier maintenant ou rédiger avec l'IA peut prendre une à deux minutes.
export const maxDuration = 120;

export default async function NewSocialPostPage({ searchParams }: { searchParams: Promise<{ site?: string }> }) {
  const ctx = await requireCtx();
  requirePage(ctx, "prospects.write");
  const site = z.uuid().safeParse((await searchParams).site).data;
  return (
    <>
      <PageHeader title="Nouvelle publication" actions={<LinkButton href="/publications">Réseaux sociaux</LinkButton>} />
      <SocialForm ctx={ctx} setup={await socialSetup(ctx)} siteId={site} />
    </>
  );
}
