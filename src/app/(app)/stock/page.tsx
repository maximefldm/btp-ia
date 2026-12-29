import Link from "@/components/link";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { listStock, listSuppliers } from "@/server/services/stock";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, Empty, Field, LinkButton, PageHeader, Select, Table, Td } from "@/components/ui";
import { saveStockItemAction } from "@/app/_actions/stock";
import { euros } from "@/lib/format";
import { PALETTE, Progress } from "@/components/charts";

export const metadata = { title: "Stock et matériel" };

export default async function StockPage({ searchParams }: { searchParams: Promise<{ q?: string; low?: string; kind?: string }> }) {
  const ctx = await requireCtx();
  if (!can(ctx, "stock.read")) return <PageHeader title="Stock" subtitle="Vous n'avez pas accès au stock." />;
  const sp = await searchParams;
  const q = sp.q?.slice(0, 100);
  const kind = sp.kind === "equipment" || sp.kind === "consumable" ? sp.kind : undefined;
  const [items, suppliers] = await Promise.all([listStock(ctx, { q, kind, low: sp.low === "1" }), listSuppliers(ctx)]);
  const manager = ctx.grants.get("stock.write")?.scope === "all";
  const lowCount = items.filter((i) => i.low).length;
  return (
    <>
      <PageHeader
        title="Stock et matériel"
        subtitle={lowCount ? `${lowCount} article(s) sous le seuil` : "Consommables et équipements"}
        actions={
          <>
            <LinkButton href="/stock/scan">Scanner</LinkButton>
            {can(ctx, "purchasing.request") && <LinkButton href="/purchases">Commandes</LinkButton>}
          </>
        }
      />
      <form className="mb-4 flex flex-wrap items-center gap-2" role="search">
        <input name="q" defaultValue={q} placeholder="Rechercher un article" aria-label="Rechercher un article" className="w-64 rounded-lg border border-line bg-paper px-3 py-2 text-sm" />
        <select name="kind" defaultValue={kind ?? ""} aria-label="Type" className="rounded-lg border border-line bg-paper px-3 py-2 text-sm">
          <option value="">Tout</option>
          <option value="consumable">Consommables</option>
          <option value="equipment">Équipements</option>
        </select>
        <label className="flex items-center gap-1.5 text-sm">
          <input type="checkbox" name="low" value="1" defaultChecked={sp.low === "1"} /> Sous le seuil
        </label>
        <button className="press rounded-lg border border-line bg-paper px-3 py-2 text-sm">Filtrer</button>
      </form>
      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <Card>
          {items.length === 0 ? (
            <Empty>Aucun article.</Empty>
          ) : (
            <Table head={["Article", "Quantité", "Emplacement", "Fournisseur", "Coût unitaire"]}>
              {items.map(({ item, supplierName, siteName, low }) => (
                <tr key={item.id}>
                  <Td>
                    <Link href={`/stock/${item.id}`} className="font-medium hover:underline">
                      {item.name}
                    </Link>
                    {item.kind === "equipment" && <span className="ml-2 text-xs text-muted">{item.qrCode}</span>}
                  </Td>
                  <Td>
                    {item.kind === "equipment" ? "—" : (
                      <>
                        <span className="whitespace-nowrap">{`${item.quantity} ${item.unit}`} {low && <Badge tone="amber">Bas</Badge>}</span>
                        {item.minQuantity ? (
                          <>
                            <Progress value={(item.quantity / (item.minQuantity * 2)) * 100} color={low ? PALETTE.danger : PALETTE.ok} className="mt-1.5 w-28" label={`Stock ${item.quantity}, seuil ${item.minQuantity}`} />
                            <span className="whitespace-nowrap text-xs text-muted">seuil {item.minQuantity}</span>
                          </>
                        ) : null}
                      </>
                    )}
                  </Td>
                  <Td>{item.kind === "equipment" ? (siteName ?? "Au dépôt") : (item.location ?? "—")}</Td>
                  <Td>{supplierName ?? "—"}</Td>
                  <Td>{item.unitCostCents != null ? euros(item.unitCostCents) : "—"}</Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
        {manager && (
          <Card title="Nouvel article">
            <ActionForm action={saveStockItemAction} className="space-y-2">
              <Select label="Type" name="kind" options={[{ value: "consumable", label: "Consommable" }, { value: "equipment", label: "Équipement (avec QR code)" }]} />
              <Field label="Nom" name="name" required maxLength={200} />
              <div className="grid grid-cols-2 gap-2">
                <Field label="Référence" name="sku" maxLength={60} />
                <Field label="Unité" name="unit" defaultValue="u" maxLength={20} />
                <Field label="Quantité initiale" name="quantity" inputMode="decimal" defaultValue="0" />
                <Field label="Seuil d'alerte" name="minQuantity" inputMode="decimal" />
                <Field label="Coût unitaire HT (€)" name="unitCost" inputMode="decimal" />
                <Field label="Emplacement" name="location" maxLength={120} />
              </div>
              {suppliers.length > 0 && <Select label="Fournisseur" name="supplierId" options={[{ value: "", label: "—" }, ...suppliers.map((s) => ({ value: s.id, label: s.name }))]} />}
            </ActionForm>
          </Card>
        )}
      </div>
    </>
  );
}
