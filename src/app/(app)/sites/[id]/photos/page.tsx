import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { orNotFound } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { siteMedia } from "@/server/services/media";
import { getSite360 } from "@/server/services/sites";
import { PhotoGallery } from "@/components/photo-gallery";
import { UploadStatus } from "@/components/photo-uploads";
import { LinkButton, PageHeader } from "@/components/ui";

export const metadata = { title: "Photos" };

export default async function PhotosPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; photo?: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  const { id } = await params;
  const { tab, photo } = await searchParams;
  const [{ site }, media] = await Promise.all([orNotFound(getSite360(ctx, id)), orNotFound(siteMedia(ctx, id))]);
  const videos = media.items.filter((i) => i.kind === "video").length, photos = media.items.length - videos;
  const count = !photos && !videos ? "aucune photo" : [photos && `${photos} photo${photos > 1 ? "s" : ""}`, videos && `${videos} vidéo${videos > 1 ? "s" : ""}`].filter(Boolean).join(", ");
  return (
    <>
      <PageHeader title="Photos" subtitle={`${site.name} · ${count}`} actions={<LinkButton href={`/sites/${id}`}>Retour au chantier</LinkButton>} />
      <UploadStatus siteId={id} />
      <PhotoGallery siteId={id} siteName={site.name} media={media} tab={tab === "endroits" || tab === "videos" ? tab : "jours"} open={photo} can={{ write: can(ctx, "documents.write"), remove: can(ctx, "documents.delete"), share: can(ctx, "documents.write") && ctx.role !== "subcontractor" }} />
    </>
  );
}
