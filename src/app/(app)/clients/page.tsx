import Link from "@/components/link";
import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { PAGE_SIZE } from "@/server/services/_base";
import { can } from "@/server/permissions";
import { listClients } from "@/server/services/clients";
import { seesOpportunities } from "@/server/services/crm";
import { Badge, Card, Empty, LinkButton, PageHeader, Pager, Table, Td } from "@/components/ui";

export const metadata = { title: "Clients" };

export default async function ClientsPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string }> }) {
  const ctx = await requireCtx();
  requirePage(ctx, "clients.read");
  const { q, status, page: pageParam } = await searchParams;
  const page = Math.max(1, Math.trunc(Number(pageParam)) || 1);
  const found = await listClients(ctx, { q, status, page });
  const rows = found.slice(0, PAGE_SIZE);
  return (
    <>
      <PageHeader title="Clients et prospects" actions={<>{seesOpportunities(ctx) && <LinkButton href="/clients/opportunities">Opportunités</LinkButton>}{can(ctx, "clients.write") && <LinkButton href="/clients/new" variant="primary">Nouveau client</LinkButton>}</>} />
      <Card>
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
          <Table head={["Nom", "Contact", "Téléphone", "Ville", ""]}>
            {rows.map((c) => (
              <tr key={c.id} className="hover:bg-soft">
                <Td>
                  <Link href={`/clients/${c.id}`} className="font-medium hover:underline">
                    {c.name}
                  </Link>
                </Td>
                <Td>{c.contactName ?? c.email ?? "—"}</Td>
                <Td>{c.phone ?? "—"}</Td>
                <Td>{c.city ?? "—"}</Td>
                <Td>{c.status === "prospect" && <Badge tone="amber">Prospect</Badge>}</Td>
              </tr>
            ))}
          </Table>
        ) : (
          <Empty>Aucun client.</Empty>
        )}
        <Pager path="/clients" params={{ q, status }} page={page} more={found.length > PAGE_SIZE} />
      </Card>
    </>
  );
}
