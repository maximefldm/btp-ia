import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { PAGE_SIZE } from "@/server/services/_base";
import { can } from "@/server/permissions";
import { clientSites, listClients } from "@/server/services/clients";
import { seesOpportunities } from "@/server/services/crm";
import { PhotoCard, PhotoGrid, PhotoIntro, PhotoTag } from "@/components/photo-card";
import { siteCovers } from "@/server/services/documents";
import { photoFor } from "@/lib/modules";
import { Empty, LinkButton, PageHeader, Pager } from "@/components/ui";

export const metadata = { title: "Clients" };

export default async function ClientsPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string }> }) {
  const ctx = await requireCtx();
  requirePage(ctx, "clients.read");
  const { q, status, page: pageParam } = await searchParams;
  const page = Math.max(1, Math.trunc(Number(pageParam)) || 1);
  const found = await listClients(ctx, { q, status, page });
  const rows = found.slice(0, PAGE_SIZE);
  const work = await clientSites(ctx, rows.map((c) => c.id));
  const covers = await siteCovers(ctx, [...work.values()].map((w) => w.id));
  return (
    <>
      <PageHeader title="Clients et prospects" actions={<>{seesOpportunities(ctx) && <LinkButton href="/clients/opportunities">Opportunités</LinkButton>}{can(ctx, "clients.write") && <LinkButton href="/clients/new" variant="primary">Nouveau client</LinkButton>}</>} />
      <div>
        <form className="mb-4 flex flex-wrap gap-2">
          <input name="q" type="search" aria-label="Rechercher un client" defaultValue={q} placeholder="Nom, email, téléphone, ville" className="min-w-60 flex-1 rounded-lg border border-line px-3 py-2 text-sm" />
          <select name="status" defaultValue={status ?? ""} className="rounded-lg border border-line px-3 py-2 text-sm" aria-label="Type">
            <option value="">Tous</option>
            <option value="client">Clients</option>
            <option value="prospect">Prospects</option>
          </select>
          <button className="press rounded-lg border border-line px-3 py-2 text-sm">Filtrer</button>
        </form>
        {rows.length ? (
          <PhotoGrid>
            {rows.map((c) => {
              const w = work.get(c.id);
              return (
                <li key={c.id}>
                  <PhotoCard href={`/clients/${c.id}`} photo={(w && covers.get(w.id)) ?? photoFor(w?.name, c.name)} title={c.name} subtitle={c.city ?? undefined} tag={c.status === "prospect" ? <PhotoTag tone="amber">Prospect</PhotoTag> : undefined}>
                    <span className="truncate font-medium">{w ? w.name : "Pas encore de chantier"}{w && w.n > 1 && <span className="font-normal text-ink-2"> et {w.n - 1} autre{w.n > 2 ? "s" : ""}</span>}</span>
                    <span className="mt-1 truncate text-sm text-ink-2">{[c.contactName, c.phone ?? c.email].filter(Boolean).join(" · ") || "Aucun numéro enregistré"}</span>
                  </PhotoCard>
                </li>
              );
            })}
          </PhotoGrid>
        ) : (
          q || status ? <Empty>Aucun client ne correspond.</Empty> : <PhotoIntro photo="/site-artisan/maison.webp" title="Vos clients, tous ici" text="Ajoutez-en un, ou faites un devis : la fiche du client se crée en même temps.">{can(ctx, "clients.write") && <><LinkButton href="/clients/new" variant="primary">Ajouter un client</LinkButton><LinkButton href="/setup?vue=liste#import">Importer ma liste</LinkButton></>}</PhotoIntro>
        )}
        <Pager path="/clients" params={{ q, status }} page={page} more={found.length > PAGE_SIZE} />
      </div>
    </>
  );
}
