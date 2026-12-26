import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { orNotFound } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { getPurchaseOrder } from "@/server/services/stock";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, PageHeader, Table, Td } from "@/components/ui";
import { purchaseOrderStatusAction, receivePurchaseOrderAction } from "@/app/_actions/stock";
import { PO_STATUS_LABEL, dateFr, qtyFr, euros } from "@/lib/format";

export const metadata = { title: "Commande" };

export default async function PurchaseOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  const { id } = await params;
  const { po, canOpenSite, supplier, siteName, lines } = await orNotFound(getPurchaseOrder(ctx, id));
  const st = PO_STATUS_LABEL[po.status];
  const actions: { status: string; label: string; show: boolean; variant?: "secondary" | "danger"; hint?: string }[] = [
    { status: "approved", label: "Valider la demande", show: po.status === "requested" && can(ctx, "purchasing.approve") },
    { status: "send", label: "Envoyer au fournisseur par email", show: po.status === "approved" && can(ctx, "purchasing.order") && !!supplier.email },
    { status: "ordered", label: "Marquer comme commandée", show: po.status === "approved" && can(ctx, "purchasing.order"), variant: "secondary" },
    { status: "cancelled", label: "Annuler", show: ["draft", "requested", "approved", "ordered"].includes(po.status) && can(ctx, "purchasing.approve"), variant: "danger" },
    { status: "closed", label: "Clôturer sans attendre le reste", show: po.status === "partially_delivered" && can(ctx, "purchasing.approve"), variant: "secondary", hint: `Reste non livré : ${lines.filter((l) => l.quantity > l.receivedQuantity).map((l) => `${qtyFr(l.quantity - l.receivedQuantity)} ${l.unit} ${l.label}`).join(", ")}. Ce qui est reçu est gardé, et la commande ne sera plus signalée en retard.` },
    { status: "partially_delivered", label: "Rouvrir la commande", show: po.status === "closed" && can(ctx, "purchasing.approve"), variant: "secondary", hint: "Si le fournisseur livre finalement le reste." },
  ];
  const receivable = ["approved", "ordered", "partially_delivered"].includes(po.status) && can(ctx, "stock.write");
  return (
    <>
      <PageHeader
        title={`Commande ${po.number}`}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={st?.tone}>{st?.label ?? po.status}</Badge>
            {supplier.name}
            {canOpenSite ? (
              <Link href={`/sites/${po.siteId}`} className="hover:underline">
                · {siteName}
              </Link>
            ) : (
              po.siteId ? `· ${siteName}` : " · dépôt"
            )}
            {po.expectedDate && ` · livraison prévue le ${dateFr(po.expectedDate)}`}
          </span>
        }
      />
      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <Card title="Lignes">
          <ActionForm action={receivePurchaseOrderAction} submit="Enregistrer la réception" hideSubmit={!receivable}>
            <input type="hidden" name="id" value={po.id} />
            <Table head={["Désignation", "Commandé", "Reçu", "PU HT", "Total HT", ...(receivable ? ["Reçu maintenant"] : [])]}>
              {lines.map((l) => (
                <tr key={l.id}>
                  <Td>
                    {l.stockItemId ? (
                      <Link href={`/stock/${l.stockItemId}`} className="hover:underline">
                        {l.label}
                      </Link>
                    ) : (
                      l.label
                    )}
                  </Td>
                  <Td>
                    {qtyFr(l.quantity)} {l.unit}
                  </Td>
                  <Td>{qtyFr(l.receivedQuantity)}</Td>
                  <Td>{euros(l.unitPriceCents)}</Td>
                  <Td>{l.unitPriceCents == null ? "—" : euros(Math.round(l.quantity * l.unitPriceCents))}</Td>
                  {receivable && (
                    <Td>
                      <input
                        name={`recv_${l.id}`}
                        inputMode="decimal"
                        defaultValue={String(Math.max(0, l.quantity - l.receivedQuantity))}
                        aria-label={`Quantité reçue pour ${l.label}`}
                        className="w-20 rounded-lg border border-line bg-paper px-2 py-1 text-sm"
                      />
                    </Td>
                  )}
                </tr>
              ))}
            </Table>
            {po.totalHtCents != null && <p className="mt-3 text-sm font-medium">Total : {euros(po.totalHtCents)} HT{["partially_delivered", "closed"].includes(po.status) && ` · reçu : ${euros(lines.reduce((s, l) => s + Math.round(l.receivedQuantity * (l.unitPriceCents ?? 0)), 0))} HT`}</p>}
            {receivable && <p className="mt-1 text-xs text-muted">Les articles suivis en stock y entrent ; le reste devient une dépense du chantier.</p>}
          </ActionForm>
          {po.notes && <p className="mt-3 whitespace-pre-wrap text-sm text-muted">{po.notes}</p>}
        </Card>
        {actions.some((a) => a.show) && (
          <Card title="Actions">
            <div className="space-y-2">
              {actions
                .filter((a) => a.show)
                .map((a) => (
                  <ActionForm key={a.status} action={purchaseOrderStatusAction} submit={a.label} variant={a.variant}>
                    <input type="hidden" name="id" value={po.id} />
                    <input type="hidden" name="status" value={a.status} />
                    {a.hint && <p className="text-sm text-muted">{a.hint}</p>}
                  </ActionForm>
                ))}
            </div>
          </Card>
        )}
      </div>
    </>
  );
}
