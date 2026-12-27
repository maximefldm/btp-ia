import { connectPage } from "@/server/lib/connect-page";
import { can } from "@/server/permissions";
import { siteMeasures } from "@/server/services/connect";
import { activeSiteNames } from "@/server/services/sites";
import { ConnectTabs } from "@/components/connect-parts";
import { MeasurePad } from "@/components/measure-pad";
import { OfflineBoot } from "@/components/offline-boot";
import { SiteMeasures } from "@/components/site-connect";
import { Card, Empty, LinkButton, PageHeader } from "@/components/ui";

export const metadata = { title: "Prendre des mesures" };

export default async function MeasurePage({ searchParams }: { searchParams: Promise<{ site?: string }> }) {
  const { ctx, see } = await connectPage("documents.write");
  const sites = can(ctx, "sites.read") ? await activeSiteNames(ctx) : [];
  const wanted = (await searchParams).site;
  const site = sites.find((s) => s.id === wanted) ?? sites[0];
  const measures = site && can(ctx, "documents.read") ? await siteMeasures(ctx, site.id) : [];
  return (
    <>
      <OfflineBoot />
      <PageHeader title="Prendre des mesures" subtitle="Chaque cote est gardée sur l'appareil, puis rangée dans le chantier. Sans réseau, elle part au retour." actions={can(ctx, "quotes.write") && <LinkButton href="/quotes/takeoffs/new">Faire un métré</LinkButton>} />
      <ConnectTabs current="/connect/measure" see={see} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Nouvelle cote"><MeasurePad key={site?.id} sites={sites} owner={ctx.membershipId} first={site?.id} /></Card>
        <Card title={site ? `Cotes de ${site.name}` : "Cotes"} icon={null}>
          {sites.length > 1 && (
            <form className="mb-3 flex gap-2"><select name="site" defaultValue={site?.id} aria-label="Voir les cotes du chantier" className="min-w-0 flex-1 rounded-lg border border-line-2 bg-paper px-3 py-2 text-sm">{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select><button className="press rounded-lg border border-line-2 bg-paper px-3 py-2 text-sm">Voir</button></form>
          )}
          {measures.length ? <SiteMeasures rows={measures} edit /> : <Empty>Aucune cote sur ce chantier.</Empty>}
        </Card>
      </div>
    </>
  );
}
