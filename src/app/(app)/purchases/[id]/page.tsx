import Link from "@/components/link";
import { requireCtx } from "@/server/auth/session";
import { orNotFound } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { getPurchaseOrder } from "@/server/services/stock";
import { orderReminders } from "@/server/services/auto-send";
import { orderReview } from "@/server/services/sourcing";
import { reviewDeliveryAction } from "@/app/_actions/followup";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, Field, PageHeader, Select, Table, Td } from "@/components/ui";
import { purchaseOrderStatusAction, receivePurchaseOrderAction, setExpectedDateAction } from "@/app/_actions/stock";
import { PO_STATUS_LABEL, dateFr, dateTimeFr, qtyFr, euros } from "@/lib/format";

const MARKS = [5, 4, 3, 2, 1].map((n) => ({ value: String(n), label: `${n} sur 5` }));
export const metadata = { title: "Commande" };

export default async function PurchaseOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  const { id } = await params;
  const { po, canOpenSite, supplier, siteName, lines } = await orNotFound(getPurchaseOrder(ctx, id));
  const received = ["partially_delivered", "delivered", "closed"].includes(po.status);
  const review = received && can(ctx, "stock.write") ? await orderReview(ctx, po.id) : null;
  const waiting = ["requested", "approved", "ordered", "partially_delivered"].includes(po.status);
  const canDate = waiting && can(ctx, "purchasing.order");
  const reminders = await orderReminders(ctx, po.id);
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
            {po.automatic && <Badge tone="blue">Envoyée automatiquement</Badge>}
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
        {received && can(ctx, "stock.write") && (
          <Card title={review ? "Votre avis sur la livraison" : "Noter cette livraison"}>
            <ActionForm action={reviewDeliveryAction} variant="secondary" className="space-y-2">
              <input type="hidden" name="id" value={po.id} />
              <div className="grid grid-cols-2 gap-2">
                <Select label="Qualité" name="quality" defaultValue={String(review?.quality ?? 4)} options={MARKS} />
                <Select label="Service" name="service" defaultValue={String(review?.service ?? 4)} options={MARKS} />
              </div>
              <Field label="Remarque" name="comment" maxLength={1000} defaultValue={review?.comment ?? ""} />
            </ActionForm>
          </Card>
        )}
        {(canDate || reminders.length > 0) && (
          <Card title="Livraison">
            {canDate && (
              <ActionForm action={setExpectedDateAction} variant="secondary" className="space-y-2">
                <input type="hidden" name="id" value={po.id} />
                <Field label={po.expectedDate ? "Nouvelle date annoncée" : "Date annoncée"} name="date" type="date" required defaultValue={po.expectedDate ?? ""} />
              </ActionForm>
            )}
            {reminders.length > 0 && (
              <ul className="mt-3 space-y-1 text-sm">
                {reminders.map((r) => <li key={r.id}>{r.status === "failed" ? <span className="text-danger">Relance non partie le {dateTimeFr(r.createdAt)} : {r.error}</span> : <>Fournisseur relancé le {dateTimeFr(r.createdAt)}</>}</li>)}
              </ul>
            )}
          </Card>
        )}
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
