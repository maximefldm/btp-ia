import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { activeSiteNames } from "@/server/services/sites";
import { RoomScan } from "@/components/room-survey";
import { PageHeader } from "@/components/ui";

export const metadata = { title: "Scanner une pièce" };

export default async function RoomScanPage({ searchParams }: { searchParams: Promise<{ siteId?: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  requirePage(ctx, "documents.write");
  const [{ siteId }, sites] = await Promise.all([searchParams, activeSiteNames(ctx)]);
  return (
    <>
      <PageHeader title="Scanner une pièce" subtitle="La caméra relève la pièce, BTP IA en fait un plan et une 3D." />
      <RoomScan sites={sites.map((s) => ({ id: s.id, name: s.name }))} siteId={sites.find((s) => s.id === siteId)?.id ?? null} />
    </>
  );
}
