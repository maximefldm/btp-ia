import { redirect } from "next/navigation";
import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { PAGE_SIZE } from "@/server/services/_base";
import { can } from "@/server/permissions";
import { listSites } from "@/server/services/sites";
import { Badge, Card, Empty, LinkButton, PageHeader, Pager, Table, Td } from "@/components/ui";
import { SITE_STATUS, dateFr, datesFr, euros } from "@/lib/format";
import { Progress, siteColor } from "@/components/charts";

export const metadata = { title: "Chantiers" };

export default async function SitesPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  const { q, status, page: pageParam } = await searchParams;
  const page = Math.max(1, Math.trunc(Number(pageParam)) || 1);
  const found = await listSites(ctx, { q, status, page });
  const rows = found.slice(0, PAGE_SIZE);
  return (
    <>
      <PageHeader title="Chantiers" actions={<>{ctx.role !== "subcontractor" && can(ctx, "documents.read") && <LinkButton href="/sites/drawings">Plans dessinés</LinkButton>}{can(ctx, "quotes.read") && <LinkButton href="/sites/land">Études de terrain</LinkButton>}{can(ctx, "sites.write") && ctx.grants.get("sites.write")?.scope === "all" && <LinkButton href="/sites/new" variant="primary">Nouveau chantier</LinkButton>}</>} />
      <Card>
        <form className="mb-4 flex flex-wrap gap-2">
          <input name="q" type="search" aria-label="Rechercher un chantier" defaultValue={q} placeholder="Rechercher (nom, client, ville, référence)" className="min-w-60 flex-1 rounded-lg border border-line px-3 py-2 text-sm" />
          <select name="status" defaultValue={status ?? ""} className="rounded-lg border border-line px-3 py-2 text-sm" aria-label="Statut">
            <option value="">Tous les statuts actifs</option>
            {Object.entries(SITE_STATUS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
          <button className="press rounded-lg border border-line px-3 py-2 text-sm">Filtrer</button>
        </form>
        {rows.length ? (
          <Table head={["Chantier", "Client", "Ville", "Dates", "Avancement", "Budget", "Statut"]}>
            {rows.map((s) => (
              <tr key={s.id} className="hover:bg-soft">
                <Td>
                  <Link href={`/sites/${s.id}`} className="font-medium hover:underline">
                    {s.name}
                  </Link>
                  <div className="text-xs text-muted">{s.reference}</div>
                </Td>
                <Td>{s.clientName ?? "—"}</Td>
                <Td>{s.city ?? "—"}</Td>
                <Td className="whitespace-nowrap text-xs">
                  {datesFr(s.startDate, s.endDate)}
                </Td>
                <Td><span className="flex items-center gap-1.5 whitespace-nowrap text-xs tabular-nums"><Progress value={s.progress} color={siteColor(s)} className="w-16" />{s.progress} %</span></Td>
                <Td>{euros(s.budgetCents)}</Td>
                <Td>
                  <Badge tone={SITE_STATUS[s.status]?.tone}>{SITE_STATUS[s.status]?.label ?? s.status}</Badge>
                </Td>
              </tr>
            ))}
          </Table>
        ) : (
          <Empty>Aucun chantier. Créez-en un ou demandez à l&apos;assistant.</Empty>
        )}
        <Pager path="/sites" params={{ q, status }} page={page} more={found.length > PAGE_SIZE} />
      </Card>
    </>
  );
}
