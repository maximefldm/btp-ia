import Link from "@/components/link";
import { notFound } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { requirePerm } from "@/server/permissions";
import { AD_CHANNELS, adPhotos, type AdChannel } from "@/server/services/ads";
import { ActionForm } from "@/components/action-form";
import { AdFields } from "@/components/ad-fields";
import { Card, PageHeader } from "@/components/ui";
import { saveAdAction } from "@/app/_actions/ads";
import { AD_CHANNEL } from "@/lib/format";

export const metadata = { title: "Nouvelle publicité" };

export default async function NewAdPage({ searchParams }: { searchParams: Promise<{ channel?: string }> }) {
  const ctx = await requireCtx();
  requirePage(ctx, "prospects.write");
  requirePerm(ctx, "prospects.write");
  const channel = (await searchParams).channel as AdChannel;
  if (!AD_CHANNELS.includes(channel)) notFound();
  const photos = channel === "meta" ? await adPhotos(ctx) : [];
  return (
    <>
      <PageHeader title={`Nouvelle publicité : ${AD_CHANNEL[channel]}`} subtitle={<><Link href="/prospects/ads" className="underline">Publicités</Link> · un brouillon est créé, rien n&apos;est publié ni dépensé.</>} />
      <Card className="max-w-2xl">
        <ActionForm action={saveAdAction} submit="Créer le brouillon">
          <AdFields channel={channel} photos={photos} />
        </ActionForm>
      </Card>
    </>
  );
}
