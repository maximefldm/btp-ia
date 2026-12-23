import { redirect } from "next/navigation";
import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { PAGE_SIZE } from "@/server/services/_base";
import { can } from "@/server/permissions";
import { listQuotes } from "@/server/services/billing";
import { Badge, Card, Empty, LinkButton, PageHeader, Pager, Table, Td } from "@/components/ui";
import { QUOTE_STATUS, dateFr, euros } from "@/lib/format";

export const metadata = { title: "Devis" };

export default async function QuotesPage({ searchParams }: { searchParams: Promise<{ status?: string; q?: string; page?: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  requirePage(ctx, "quotes.read");
  const { status, q, page: pageParam } = await searchParams;
  const page = Math.max(1, Math.trunc(Number(pageParam)) || 1);
  const found = await listQuotes(ctx, { status, q, page });
  const rows = found.slice(0, PAGE_SIZE);
  return (
    <>
      <PageHeader title="Devis" actions={can(ctx, "quotes.write") ? (<><LinkButton href="/quotes/takeoffs">Métrés</LinkButton><LinkButton href="/quotes/prices">Base de prix</LinkButton><LinkButton href="/quotes/new" variant="primary">Nouveau devis</LinkButton></>) : null} />
      <Card>
        <form className="mb-4 flex flex-wrap gap-2">
          <input name="q" type="search" aria-label="Rechercher un devis" defaultValue={q} placeholder="Numéro, titre, client" className="min-w-60 flex-1 rounded-lg border border-line px-3 py-2 text-sm" />
          <select name="status" defaultValue={status ?? ""} className="rounded-lg border border-line px-3 py-2 text-sm" aria-label="Statut">
            <option value="">Tous</option>
            {Object.entries(QUOTE_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
          <button className="press rounded-lg border border-line px-3 py-2 text-sm">Filtrer</button>
        </form>
        {rows.length ? (
          <Table head={["Numéro", "Objet", "Client", "Chantier", "Date", "Total HT", "Statut"]}>
            {rows.map(({ quote: qt, clientName, siteName }) => (
              <tr key={qt.id} className="hover:bg-soft">
                <Td><Link href={`/quotes/${qt.id}`} className="font-medium hover:underline">{qt.number}</Link></Td>
                <Td>{qt.title}{qt.variantLabel && <span className="text-muted"> · {qt.variantLabel}</span>}</Td>
                <Td>{clientName}</Td>
                <Td>{siteName ?? "—"}</Td>
                <Td>{dateFr(qt.issueDate)}</Td>
                <Td className="tabular-nums">{euros(qt.totalHtCents)}</Td>
                <Td><Badge tone={QUOTE_STATUS[qt.status]?.tone}>{QUOTE_STATUS[qt.status]?.label}</Badge></Td>
              </tr>
            ))}
          </Table>
        ) : <Empty>Aucun devis.</Empty>}
        <Pager path="/quotes" params={{ status, q }} page={page} more={found.length > PAGE_SIZE} />
      </Card>
    </>
  );
}
