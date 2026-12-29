import Link from "@/components/link";
import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { listSites } from "@/server/services/sites";
import { agencyChoices } from "@/server/services/agencies";
import { SiteMap } from "@/components/site-map";
import { Badge, Card, Empty, LinkButton, PageHeader } from "@/components/ui";
import { SITE_STATUS, datesFr } from "@/lib/format";

export const metadata = { title: "Carte des chantiers" };

export default async function SitesMapPage({ searchParams }: { searchParams: Promise<{ agence?: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  const { agence } = await searchParams;
  const [found, agencies] = await Promise.all([listSites(ctx, { agencyId: agence }), agencyChoices(ctx)]);
  const all = found.filter((s) => s.status !== "completed");
  const placed = all.filter((s) => s.latitude != null && s.longitude != null);
  const missing = all.filter((s) => s.latitude == null);
  return (
    <>
      <PageHeader title="Carte des chantiers" subtitle={`${placed.length} chantier${placed.length > 1 ? "s" : ""} en cours ou à venir`} actions={<LinkButton href="/sites">Liste des chantiers</LinkButton>} />
      {agencies.length > 0 && ctx.role !== "subcontractor" && (
        <nav aria-label="Établissement" className="mb-3 flex flex-wrap gap-1.5 text-sm">
          {[{ id: "", name: "Tous" }, ...agencies].map((a) => <Link key={a.id} href={a.id ? `/sites/map?agence=${a.id}` : "/sites/map"} className={`rounded-lg px-3 py-1.5 ${(agence ?? "") === a.id ? "bg-brand text-white" : "border border-line bg-paper"}`}>{a.name}</Link>)}
        </nav>
      )}
      {placed.length ? (
        <SiteMap className="h-[62vh] min-h-80" points={placed.map((s) => ({ id: s.id, name: s.name, lat: s.latitude!, lon: s.longitude!, href: `/sites/${s.id}`, detail: `${SITE_STATUS[s.status]?.label} · ${datesFr(s.startDate, s.endDate)} · ${s.progress} %`, tone: SITE_STATUS[s.status]?.tone }))} />
      ) : (
        <Card><Empty>Aucun chantier avec une adresse reconnue.</Empty></Card>
      )}
      {missing.length > 0 && (
        <Card title="Sans position sur la carte" count={missing.length} className="mt-4">
          <ul className="space-y-1.5 text-sm">
            {missing.map((s) => <li key={s.id} className="flex items-center gap-2"><Badge tone={SITE_STATUS[s.status]?.tone}>{SITE_STATUS[s.status]?.label}</Badge><Link href={`/sites/${s.id}`} className="font-medium hover:underline">{s.name}</Link><span className="text-muted">{s.address ? "adresse à vérifier" : "adresse à compléter"}</span></li>)}
          </ul>
        </Card>
      )}
    </>
  );
}
