import { requirePlatformAdmin } from "@/server/auth/session";
import { adminSales } from "@/server/services/connect-sales";
import { boughtAction, refundAction } from "@/app/_actions/connect";
import { ActionForm } from "@/components/action-form";
import { Check } from "@/components/check";
import { Badge, Card, Empty, Field, LinkButton, PageHeader } from "@/components/ui";
import { ORDER_STATUS } from "@/lib/connect";
import { dateTimeFr, euros } from "@/lib/format";

export const metadata = { title: "Ventes Connect" };

export default async function AdminSalesPage() {
  await requirePlatformAdmin();
  const sales = await adminSales();
  return (
    <>
      <PageHeader title="Ventes Connect" subtitle="Achetez chez le fournisseur une fois la commande payée, et faites livrer à l'adresse indiquée." actions={<LinkButton href="/admin/connect">Prix et marge</LinkButton>} />
      <div className="space-y-3">
        {sales.length === 0 && <Card><Empty>Aucune vente payée pour l&apos;instant.</Empty></Card>}
        {sales.map(({ s, status, address, phone, tracking }) => {
          const gain = s.boughtHtCents ?? s.expectedHtCents;
          return (
            <Card key={s.checkoutId} title={`${s.productName}${s.quantity > 1 ? ` × ${s.quantity}` : ""}`} actions={<Badge tone={s.refundedAt ? "gray" : s.refundDue ? "red" : s.boughtAt ? "blue" : "amber"}>{s.refundedAt ? "Remboursé" : s.refundDue ? "À rembourser" : s.boughtAt ? (status ? ORDER_STATUS[status].label : "Acheté") : "À acheter"}</Badge>}>
              <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-4">
                <div><dt className="text-xs text-muted">Client</dt><dd className="font-medium">{s.buyer}</dd></div>
                <div><dt className="text-xs text-muted">Payé le {dateTimeFr(s.paidAt)}</dt><dd className="font-medium tabular-nums">{euros(s.soldHtCents)} HT, {euros(s.paidTtcCents)} TTC</dd></div>
                <div><dt className="text-xs text-muted">Fournisseur</dt><dd className="font-medium">{s.seller ?? "Inconnu"}</dd></div>
                <div><dt className="text-xs text-muted">{s.boughtHtCents != null ? "Marge réelle" : "Marge prévue"}, avant frais</dt><dd className="font-medium tabular-nums">{gain != null ? euros(s.soldHtCents - gain) : "Inconnue"}</dd></div>
              </dl>
              {!s.refundDue && !s.refundedAt && address && <p className="mt-3 text-sm">Livrer à : <span className="font-medium">{address}</span>, téléphone {phone}</p>}
              {s.refundDue && !s.refundedAt && <p className="mt-3 text-sm font-medium">Payé deux fois ou après une annulation : n&apos;achetez rien et remboursez.</p>}
              {!s.refundedAt && (
                <div className="mt-4 grid gap-5 border-t border-line pt-4 lg:grid-cols-[1fr_260px]">
                  {!s.refundDue ? (
                    <ActionForm action={boughtAction} submit={s.boughtAt ? "Mettre à jour" : "C'est acheté"} className="grid gap-3 sm:grid-cols-3">
                      <input type="hidden" name="checkoutId" value={s.checkoutId} />
                      <Field label="Payé au fournisseur (€ HT)" name="bought" inputMode="decimal" required={!s.boughtAt} defaultValue={s.boughtHtCents != null ? String(s.boughtHtCents / 100).replace(".", ",") : ""} hint={s.expectedHtCents != null ? `Prévu : ${euros(s.expectedHtCents)}` : undefined} />
                      <Field label="N° de commande fournisseur" name="supplierRef" maxLength={120} defaultValue={s.supplierRef ?? ""} hint="Jamais montré au client" />
                      <Field label="Suivi du colis" name="tracking" maxLength={300} defaultValue={tracking ?? ""} hint="Montré au client" />
                    </ActionForm>
                  ) : <span />}
                  <ActionForm action={refundAction} submit="Rembourser" variant="danger" className="space-y-3">
                    <input type="hidden" name="checkoutId" value={s.checkoutId} />
                    <Check name="confirm" value="1" label={`Rendre ${euros(s.paidTtcCents)} au client`} />
                  </ActionForm>
                </div>
              )}
            </Card>
          );
        })}
      </div>
    </>
  );
}
