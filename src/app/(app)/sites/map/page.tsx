import Link from "@/components/link";
import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { listSites } from "@/server/services/sites";
import { agencyChoices } from "@/server/services/agencies";
import { can } from "@/server/permissions";
import { SitesBoard } from "@/components/sites-board";
import { LinkButton, PageHeader } from "@/components/ui";
import { SITE_STATUS, datesFr } from "@/lib/format";

export const metadata = { title: "Carte des chantiers" };

export default async function SitesMapPage({ searchParams }: { searchParams: Promise<{ agence?: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  const { agence } = await searchParams;
  const [found, agencies] = await Promise.all([listSites(ctx, { agencyId: agence }), agencyChoices(ctx)]);
  const all = found.filter((s) => s.status !== "completed");
  const placed = all.filter((s) => s.latitude != null && s.longitude != null);
  return (
    <>
      <PageHeader title="Carte des chantiers" subtitle={`${placed.length} chantier${placed.length > 1 ? "s" : ""} en cours ou à venir`} actions={<LinkButton href="/sites">Liste des chantiers</LinkButton>} />
      {agencies.length > 0 && ctx.role !== "subcontractor" && (
        <nav aria-label="Établissement" className="mb-3 flex flex-wrap gap-1.5 text-sm">
          {[{ id: "", name: "Tous" }, ...agencies].map((a) => <Link key={a.id} href={a.id ? `/sites/map?agence=${a.id}` : "/sites/map"} className={`rounded-lg px-3 py-1.5 ${(agence ?? "") === a.id ? "bg-brand text-white" : "border border-line bg-paper"}`}>{a.name}</Link>)}
        </nav>
      )}
      <SitesBoard
        canPlace={can(ctx, "sites.write")}
        points={placed.map((s) => ({ id: s.id, name: s.name, lat: s.latitude!, lon: s.longitude!, href: `/sites/${s.id}`, status: SITE_STATUS[s.status]?.label, tone: SITE_STATUS[s.status]?.tone, progress: s.progress, detail: [s.city, datesFr(s.startDate, s.endDate)].filter(Boolean).join(" · ") }))}
        missing={all.filter((s) => s.latitude == null || s.longitude == null).map((s) => ({ id: s.id, name: s.name, address: s.address }))}
      />
    </>
  );
}
