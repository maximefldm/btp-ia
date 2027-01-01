import { redirect } from "next/navigation";
import Link from "@/components/link";
import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { PAGE_SIZE } from "@/server/services/_base";
import { can } from "@/server/permissions";
import { listQuotes, quoteTotals } from "@/server/services/billing";
import { Badge, Card, Empty, LinkButton, PageHeader, Pager, Table, Td } from "@/components/ui";
import { QUOTE_STATUS, quoteStatus, dateFr, euros, euros0 } from "@/lib/format";
import { Breakdown, PALETTE } from "@/components/charts";

export const metadata = { title: "Devis" };

export default async function QuotesPage({ searchParams }: { searchParams: Promise<{ status?: string; q?: string; page?: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  requirePage(ctx, "quotes.read");
  const { status, q, page: pageParam } = await searchParams;
  const page = Math.max(1, Math.trunc(Number(pageParam)) || 1);
  const [found, totals] = await Promise.all([listQuotes(ctx, { status, q, page }), quoteTotals(ctx)]);
  const by = (k: string) => totals.find((t) => t.status === k) ?? { count: 0, htCents: 0 };
  const lost = by("refused").count + by("expired").count;
  const decided = by("accepted").count + lost;
  const parts = ([["sent", "En attente de réponse", PALETTE.expenses], ["accepted", "Acceptés", PALETTE.ok], ["draft", "Brouillons à envoyer", PALETTE.revenue], ["refused", "Refusés", PALETTE.neutral]] as const).map(([k, label, color]) => ({
    label, color, value: by(k).htCents, text: euros0(by(k).htCents), detail: `${by(k).count} devis`, href: status === k ? "/quotes" : `/quotes?status=${k}`, active: status === k,
  }));
  const rows = found.slice(0, PAGE_SIZE);
  return (
    <>
      <PageHeader title="Devis" actions={can(ctx, "quotes.write") ? (<><LinkButton href="/quotes/templates">Modèles</LinkButton><LinkButton href="/quotes/takeoffs">Métrés</LinkButton><LinkButton href="/quotes/prices">Base de prix</LinkButton><LinkButton href="/quotes/new" variant="primary">Nouveau devis</LinkButton></>) : null} />
      {totals.length > 0 && (
        <Card title="Montants HT" icon={null} className="mb-4" actions={decided > 0 && <span className="text-sm text-ink-2"><b className="font-semibold text-ink">{Math.round((by("accepted").count / decided) * 100)} %</b> de devis acceptés sur {decided} réponse{decided > 1 ? "s" : ""}</span>}>
          <Breakdown label="Devis par statut" parts={parts} />
        </Card>
      )}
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
                <Td><Badge tone={quoteStatus(qt).tone}>{quoteStatus(qt).label}</Badge></Td>
              </tr>
            ))}
          </Table>
        ) : <Empty>Aucun devis.</Empty>}
        <Pager path="/quotes" params={{ status, q }} page={page} more={found.length > PAGE_SIZE} />
      </Card>
    </>
  );
}
