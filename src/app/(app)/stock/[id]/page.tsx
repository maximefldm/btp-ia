import { requireCtx } from "@/server/auth/session";
import { orNotFound } from "@/server/lib/page";
import { can } from "@/server/permissions";
import QRCode from "qrcode";
import { getStockItem, listSuppliers, qrTarget } from "@/server/services/stock";
import { listSites } from "@/server/services/sites";
import { ActionForm } from "@/components/action-form";
import { Card, Empty, Field, PageHeader, Select, Table, Td } from "@/components/ui";
import { moveStockAction, saveStockItemAction } from "@/app/_actions/stock";
import { dateTimeFr, euros, qtyFr } from "@/lib/format";

export const metadata = { title: "Article" };

const REASON: Record<string, string> = { in: "Entrée", out: "Sortie", return: "Retour au dépôt", adjustment: "Ajustement", delivery: "Livraison", transfer: "Déplacement" };

export default async function StockItemPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  const { id } = await params;
  const { item, supplierName, siteName, moves, onSites } = await orNotFound(getStockItem(ctx, id));
  const sites = can(ctx, "sites.read") ? (await listSites(ctx, {})).filter((s) => !["completed", "archived"].includes(s.status)) : [];
  const manager = ctx.grants.get("stock.write")?.scope === "all";
  const suppliers = manager ? await listSuppliers(ctx) : [];
  const siteOpts = sites.map((s) => ({ value: s.id, label: s.name }));
  const equipment = item.kind === "equipment";
  const qr = equipment && item.qrCode ? await QRCode.toDataURL(qrTarget(item.qrCode), { margin: 1, width: 180 }) : null;
  return (
    <>
      <PageHeader
        title={item.name}
        subtitle={equipment ? `Équipement ${item.qrCode ?? ""} · ${siteName ? `sur « ${siteName} »` : "au dépôt"}` : `${item.quantity} ${item.unit} en stock${item.minQuantity != null ? ` · seuil ${item.minQuantity}` : ""}${supplierName ? ` · ${supplierName}` : ""}`}
      />
      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <Card title="Mouvements">
          {moves.length === 0 ? (
            <Empty>Aucun mouvement.</Empty>
          ) : (
            <Table head={["Date", "Type", "Quantité", "Chantier", "Note"]}>
              {moves.map(({ m, siteName: s }) => (
                <tr key={m.id}>
                  <Td>{dateTimeFr(m.createdAt)}</Td>
                  <Td>{REASON[m.reason] ?? m.reason}</Td>
                  <Td>{m.reason === "transfer" ? "—" : `${m.delta > 0 ? "+" : ""}${m.delta} ${item.unit}`}</Td>
                  <Td>{s ?? (m.reason === "transfer" ? "Dépôt" : "—")}</Td>
                  <Td>{m.note ?? ""}</Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
        <div className="space-y-4">
          {qr && (
            <Card title="Étiquette QR">
              <div className="flex items-center gap-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={qr} alt={`QR code de ${item.name}`} width={120} height={120} className="rounded-md border border-line" />
                <div className="space-y-2 text-sm">
                  <p className="font-mono">{item.qrCode}</p>
                  <a href={`/api/stock/${item.id}/label`} target="_blank" rel="noopener" className="press inline-block rounded-lg border border-line bg-paper px-3 py-2">Étiquette à imprimer</a>
                </div>
              </div>
              <p className="mt-2 text-xs text-muted">Collez l&apos;étiquette sur le matériel. Un scan avec le téléphone ouvre cette fiche.</p>
            </Card>
          )}
          {can(ctx, "stock.write") && (
            <Card title={equipment ? "Déplacer" : "Entrée / sortie"}>
              <ActionForm action={moveStockAction} className="space-y-2">
                <input type="hidden" name="stockItemId" value={item.id} />
                {equipment ? (
                  <>
                    <input type="hidden" name="reason" value="transfer" />
                    <input type="hidden" name="quantity" value="0" />
                    <Select label="Vers" name="siteId" options={[...(manager ? [{ value: "", label: "Retour au dépôt" }] : []), ...siteOpts]} />
                  </>
                ) : (
                  <>
                    <Select
                      label="Type"
                      name="reason"
                      options={[{ value: "out", label: "Sortie vers un chantier" }, ...(manager ? [{ value: "in", label: "Entrée" }, { value: "adjustment", label: "Ajustement d'inventaire (±)" }] : [])]}
                    />
                    <Field label="Quantité" name="quantity" inputMode="decimal" required />
                    <Select label="Chantier" name="siteId" options={[...(manager ? [{ value: "", label: "—" }] : []), ...siteOpts]} />
                  </>
                )}
                <Field label="Note" name="note" maxLength={500} />
              </ActionForm>
              {!equipment && item.unitCostCents != null && <p className="mt-2 text-xs text-muted">Une sortie vers un chantier ajoute son coût ({euros(item.unitCostCents)} / {item.unit}) aux dépenses du chantier.</p>}
            </Card>
          )}
          {onSites.length > 0 && (
            <Card title="Rendre au dépôt">
              <ul className="divide-y divide-line">
                {onSites.map((s) => (
                  <li key={s.siteId} className="py-3 first:pt-0 last:pb-0">
                    <ActionForm action={moveStockAction} submit="Rendre" variant="secondary">
                      <input type="hidden" name="stockItemId" value={item.id} />
                      <input type="hidden" name="reason" value="return" />
                      <input type="hidden" name="siteId" value={s.siteId} />
                      <p className="mb-2 text-sm"><span className="font-medium">{s.siteName}</span> a reçu {qtyFr(s.quantity)} {item.unit}</p>
                      <Field label={`Quantité rendue (${item.unit})`} name="quantity" inputMode="decimal" required />
                    </ActionForm>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-muted">Le coût du matériel rendu est retiré des dépenses du chantier.</p>
            </Card>
          )}
          {manager && (
            <Card title="Modifier l'article">
              <ActionForm action={saveStockItemAction} className="space-y-2">
                <input type="hidden" name="id" value={item.id} />
                <input type="hidden" name="kind" value={item.kind} />
                <Field label="Nom" name="name" defaultValue={item.name} required maxLength={200} />
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Référence" name="sku" defaultValue={item.sku ?? ""} maxLength={60} />
                  <Field label="Unité" name="unit" defaultValue={item.unit} maxLength={20} />
                  <Field label="Seuil d'alerte" name="minQuantity" defaultValue={item.minQuantity?.toString() ?? ""} inputMode="decimal" />
                  <Field label="Coût unitaire HT (€)" name="unitCost" defaultValue={item.unitCostCents != null ? (item.unitCostCents / 100).toString() : ""} inputMode="decimal" />
                  <Field label="Emplacement" name="location" defaultValue={item.location ?? ""} maxLength={120} />
                  {equipment && <Field label="État" name="condition" defaultValue={item.condition ?? ""} maxLength={120} />}
                </div>
                {suppliers.length > 0 && <Select label="Fournisseur" name="supplierId" defaultValue={item.supplierId ?? ""} options={[{ value: "", label: "—" }, ...suppliers.map((s) => ({ value: s.id, label: s.name }))]} />}
              </ActionForm>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
