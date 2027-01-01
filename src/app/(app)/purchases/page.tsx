import Link from "@/components/link";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { canSource } from "@/server/services/sourcing";
import { listPurchaseOrders, listStock, listSuppliers } from "@/server/services/stock";
import { listSites } from "@/server/services/sites";
import { Asks } from "@/components/asks";
import { asButtons, dayChoices } from "@/lib/ask-quick";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, Empty, Field, PageHeader, Select, Table, Td, TextArea, LinkButton } from "@/components/ui";
import { createPurchaseOrderAction, saveSupplierAction } from "@/app/_actions/stock";
import { PO_STATUS_LABEL, dateFr, euros } from "@/lib/format";

export const metadata = { title: "Commandes fournisseurs" };

export default async function PurchasesPage({ searchParams }: { searchParams: Promise<{ site?: string }> }) {
  const ctx = await requireCtx();
  const { site } = await searchParams;
  if (!can(ctx, "stock.read")) return <PageHeader title="Commandes" subtitle="Vous n'avez pas accès aux achats." />;
  const [orders, suppliers] = await Promise.all([listPurchaseOrders(ctx), listSuppliers(ctx)]);
  const canRequest = can(ctx, "purchasing.request");
  const [items, sites] = canRequest ? await Promise.all([listStock(ctx, { kind: "consumable" }), can(ctx, "sites.read") ? listSites(ctx, {}) : Promise.resolve([])]) : [[], []];
  const siteOpts = sites.filter((s) => !["completed", "archived"].includes(s.status)).map((s) => ({ value: s.id, label: s.name }));
  const itemOpts = [{ value: "", label: "Hors stock" }, ...items.map(({ item }) => ({ value: item.id, label: item.name }))];

  const orderLine = (i: number) => (
    <div key={i} className="grid grid-cols-3 gap-2 border-b border-line pb-2 sm:grid-cols-[1.2fr_1.6fr_0.6fr_0.5fr_0.8fr] sm:border-0 sm:pb-0">
      <select name={`l${i}_item`} aria-label={`Article ligne ${i + 1}`} className="col-span-3 sm:col-span-1 rounded-lg border border-line bg-paper px-2 py-1.5 text-sm">
        {itemOpts.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <input name={`l${i}_label`} placeholder="Désignation" aria-label={`Désignation ligne ${i + 1}`} maxLength={300} className="col-span-3 rounded-lg sm:col-span-1 border border-line bg-paper px-2 py-1.5 text-sm" />
      <input name={`l${i}_qty`} placeholder="Qté" inputMode="decimal" aria-label={`Quantité ligne ${i + 1}`} className="rounded-lg border border-line bg-paper px-2 py-1.5 text-sm" />
      <input name={`l${i}_unit`} placeholder="u" aria-label={`Unité ligne ${i + 1}`} maxLength={20} className="rounded-lg border border-line bg-paper px-2 py-1.5 text-sm" />
      <input name={`l${i}_price`} placeholder="PU HT €" inputMode="decimal" aria-label={`Prix unitaire ligne ${i + 1}`} className="rounded-lg border border-line bg-paper px-2 py-1.5 text-sm" />
    </div>
  );
  return (
    <>
      <PageHeader title="Commandes fournisseurs" actions={canSource(ctx) && <LinkButton href="/purchases/comparer">Comparer les fournisseurs</LinkButton>} subtitle={can(ctx, "purchasing.approve") ? "Vos commandes sont validées directement ; les demandes de l'équipe attendent votre accord." : "Vos demandes sont validées par un responsable."} />
      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <div className="space-y-4">
          <Card title={`Commandes (${orders.length})`}>
            {orders.length === 0 ? (
              <Empty>Aucune commande.</Empty>
            ) : (
              <Table head={["N°", "Fournisseur", "Chantier", "Livraison prévue", "Montant HT", "Statut"]}>
                {orders.map(({ po, supplierName, siteName }) => (
                  <tr key={po.id}>
                    <Td>
                      <Link href={`/purchases/${po.id}`} className="font-medium hover:underline">
                        {po.number}
                      </Link>
                    </Td>
                    <Td>{supplierName}</Td>
                    <Td>{siteName ?? "Dépôt"}</Td>
                    <Td>{dateFr(po.expectedDate)}</Td>
                    <Td>{euros(po.totalHtCents)}</Td>
                    <Td>
                      <Badge tone={PO_STATUS_LABEL[po.status]?.tone}>{PO_STATUS_LABEL[po.status]?.label ?? po.status}</Badge>
                    </Td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
          {canRequest && suppliers.length > 0 && (
            <div id="nouvelle" className="scroll-mt-24"><Card title="Nouvelle commande">
              <ActionForm action={createPurchaseOrderAction} hideSubmit>
                <Asks submit={can(ctx, "purchasing.approve") ? "Créer la commande" : "Envoyer la demande"} asks={[
                  { q: "Chez quel fournisseur ?", bare: true, quick: [asButtons("supplierId", suppliers.map((s) => ({ value: s.id, label: s.name })), 6)], fields: <Select label="Fournisseur" name="supplierId" options={suppliers.map((s) => ({ value: s.id, label: s.name }))} /> },
                  { q: "Que faut-il commander ?", any: { in: "[name$='_item'], [name$='_label']", say: "Écrivez au moins un produit." }, why: "Laissez vides les lignes qui ne servent pas.", fields: <div className="space-y-2 sm:col-span-2">{[0, 1, 2].map(orderLine)}<details><summary className="cursor-pointer text-[15px] text-accent">Plus de lignes</summary><div className="mt-2 space-y-2">{[3, 4, 5, 6, 7].map(orderLine)}</div></details></div> },
                  { q: "Où et quand le livrer ?", quick: [{ name: "expectedDate", options: dayChoices().slice(1) }], fields: <><Select label="Chantier" name="siteId" defaultValue={site} options={[...(ctx.grants.get("purchasing.request")?.scope === "all" ? [{ value: "", label: "Dépôt" }] : []), ...siteOpts]} /><Field label="Livraison souhaitée" name="expectedDate" type="date" /></> },
                  { q: "Un mot pour le fournisseur ?", why: "Rien n'est obligatoire.", bare: true, fields: <TextArea label="Notes pour le fournisseur" name="notes" rows={2} maxLength={2000} /> },
                ]} />
              </ActionForm>
            </Card></div>
          )}
        </div>
        <Card title={`Fournisseurs (${suppliers.length})`}>
          <ul className="mb-4 space-y-1.5 text-sm">
            {suppliers.map((s) => (
              <li key={s.id} className="flex items-center gap-2">
                {canSource(ctx) ? <Link href={`/purchases/fournisseurs/${s.id}`} className="flex-1 font-medium hover:underline">{s.name}</Link> : <span className="flex-1">{s.name}</span>}
                {s.preferred && <Badge tone="blue">Préféré</Badge>}
                {s.deliveryDays != null && <span className="text-xs text-muted">J+{s.deliveryDays}</span>}
              </li>
            ))}
          </ul>
          {can(ctx, "purchasing.order") && (
            <details>
              <summary className="cursor-pointer text-sm font-medium">Ajouter un fournisseur</summary>
              <ActionForm action={saveSupplierAction} className="mt-2 space-y-2">
                <Field label="Nom" name="name" required maxLength={200} />
                <Field label="Contact" name="contactName" maxLength={200} />
                <Field label="Email" name="email" type="email" maxLength={200} />
                <Field label="Téléphone" name="phone" maxLength={40} />
                <Field label="Délai de livraison (jours)" name="deliveryDays" type="number" min={0} max={365} />
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="preferred" value="1" /> Fournisseur préféré
                </label>
              </ActionForm>
            </details>
          )}
        </Card>
      </div>
    </>
  );
}
