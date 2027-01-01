import Link from "@/components/link";
import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { searchPrices } from "@/server/services/billing";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, Empty, Field, PageHeader, Select, Table, Td } from "@/components/ui";
import { euros } from "@/lib/format";
import { savePriceAction } from "@/app/_actions/billing";

export const metadata = { title: "Base de prix" };
const KIND: Record<string, string> = { service: "Prestation", work: "Ouvrage", material: "Matériau", labor: "Main-d'œuvre" };

export default async function PricesPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const ctx = await requireCtx();
  requirePage(ctx, "quotes.read");
  const { q } = await searchParams;
  const rows = await searchPrices(ctx, q, 500);
  return (
    <>
      <PageHeader title="Base de prix" subtitle="Utilisée par les devis et par l'assistant (prix confirmés)." actions={can(ctx, "prices.write") ? <Link href="/quotes/prices/suppliers" className="press rounded-lg border border-line px-3 py-2 text-sm">Tarifs fournisseurs</Link> : null} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <form className="mb-4 flex gap-2"><input name="q" type="search" aria-label="Rechercher un prix" defaultValue={q} placeholder="Rechercher" className="flex-1 rounded-lg border border-line px-3 py-2 text-sm" /><button className="press rounded-lg border border-line px-3 py-2 text-sm">OK</button></form>
          {rows.length ? (
            <Table head={["Libellé", "Type", "Unité", "Achat HT", "Vente HT", "TVA", "Marge"]}>
              {rows.map((p) => (
                <tr key={p.id}>
                  <Td>{p.label}<div className="text-xs text-muted">{p.category}</div></Td>
                  <Td>{KIND[p.kind]}</Td>
                  <Td>{p.unit}</Td>
                  <Td className="tabular-nums">{euros(p.purchasePriceCents)}</Td>
                  <Td className="tabular-nums">{euros(p.salePriceCents)}</Td>
                  <Td>{p.vatRate} %</Td>
                  <Td>{p.purchasePriceCents != null && p.salePriceCents ? <Badge tone="green">{Math.round(((p.salePriceCents - p.purchasePriceCents) / p.salePriceCents) * 100)} %</Badge> : "—"}</Td>
                </tr>
              ))}
            </Table>
          ) : <Empty>Base vide.</Empty>}
        </Card>
        {can(ctx, "prices.write") && (
          <Card title="Ajouter un prix">
            <ActionForm action={savePriceAction} className="space-y-2">
              <Field label="Libellé" name="label" required />
              <Select label="Type" name="kind" options={Object.entries(KIND).map(([value, label]) => ({ value, label }))} />
              <Field label="Catégorie" name="category" />
              <div className="grid grid-cols-2 gap-2">
                <Field label="Unité" name="unit" defaultValue="u" />
                <Field label="TVA %" name="vatRate" defaultValue="20" />
                <Field label="Achat HT (€)" name="purchasePrice" inputMode="decimal" />
                <Field label="Vente HT (€)" name="salePrice" inputMode="decimal" required />
              </div>
            </ActionForm>
          </Card>
        )}
      </div>
    </>
  );
}
