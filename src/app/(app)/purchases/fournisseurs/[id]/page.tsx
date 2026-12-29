import Link from "@/components/link";
import { notFound } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { orNotFound } from "@/server/lib/page";
import { canSource, supplierSheet } from "@/server/services/sourcing";
import { ActionForm } from "@/components/action-form";
import { Card, Empty, Field, LinkButton, PageHeader, Stat, TextArea } from "@/components/ui";
import { Check } from "@/components/check";
import { saveSupplierAction } from "@/app/_actions/stock";
import { dateFr, euros } from "@/lib/format";

export const metadata = { title: "Fournisseur" };
const money = (c: number | null) => (c == null ? "" : (c / 100).toFixed(2).replace(".", ","));

export default async function SupplierPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  if (!canSource(ctx)) notFound();
  const { supplier: s, record: r, reviews, average } = await orNotFound(supplierSheet(ctx, (await params).id));
  return (
    <>
      <PageHeader title={s.name} subtitle={[s.contactName, s.phone, s.email].filter(Boolean).join(" · ")} actions={<LinkButton href="/purchases">Commandes</LinkButton>}
        stats={<>
          <Stat label="Livraisons à l'heure" value={r?.onTimeRate != null ? `${Math.round(r.onTimeRate * 100)} %` : "Pas connu"} hint={r?.dated ? `sur ${r.dated}` : "aucune livraison datée"} tone={r?.onTimeRate != null && r.onTimeRate < 0.7 ? "danger" : undefined} />
          <Stat label="Retard moyen" value={r?.lateDays != null ? `${r.lateDays.toLocaleString("fr-FR")} j` : "Pas connu"} />
          <Stat label="Qualité" value={average ? `${average.toLocaleString("fr-FR", { maximumFractionDigits: 1 })}/5` : "Pas notée"} hint={`${reviews.length} avis`} />
          <Stat label="Commandes livrées" value={r?.orders ?? 0} hint={r?.cents ? `${euros(r.cents)} sur 3 ans` : undefined} />
        </>} />
      <div className="grid items-start gap-4 lg:grid-cols-[1fr_360px]">
        <Card title="Avis de l'équipe">
          {reviews.length ? <ul className="divide-y divide-line">{reviews.map(({ r: x, author, order }) => <li key={x.id} className="py-3 text-sm first:pt-0"><b className="font-semibold">Qualité {x.quality}/5{x.service ? `, service ${x.service}/5` : ""}</b><span className="text-ink-2"> · {author ?? "Compte supprimé"}, {dateFr(x.createdAt)}{order && <> · <Link href={`/purchases/${x.purchaseOrderId}`} className="hover:underline">{order}</Link></>}</span>{x.comment && <p className="mt-1">{x.comment}</p>}</li>)}</ul> : <Empty>Aucun avis. Il se donne sur une commande reçue.</Empty>}
        </Card>
        {can(ctx, "purchasing.order") && (
          <Card title="Conditions">
            <ActionForm action={saveSupplierAction} className="space-y-2">
              <input type="hidden" name="id" value={s.id} />
              <Field label="Nom" name="name" required maxLength={200} defaultValue={s.name} />
              <div className="grid grid-cols-2 gap-2">
                <Field label="Email" name="email" type="email" defaultValue={s.email ?? ""} />
                <Field label="Téléphone" name="phone" defaultValue={s.phone ?? ""} />
                <Field label="Transport (€ HT)" name="transport" inputMode="decimal" defaultValue={money(s.transportCents)} />
                <Field label="Offert dès (€ HT)" name="freeShipping" inputMode="decimal" defaultValue={money(s.freeShippingCents)} />
                <Field label="Minimum (€ HT)" name="minOrder" inputMode="decimal" defaultValue={money(s.minOrderCents)} />
                <Field label="Délai (jours)" name="deliveryDays" inputMode="numeric" defaultValue={s.deliveryDays ?? ""} />
                <Field label="Paiement (jours)" name="paymentDays" inputMode="numeric" defaultValue={s.paymentDays ?? ""} />
                <Field label="Contact" name="contactName" defaultValue={s.contactName ?? ""} />
                <Field label="Adresse" name="address" defaultValue={s.address ?? ""} />
                <Field label="Site web" name="website" defaultValue={s.website ?? ""} />
              </div>
              <TextArea label="Autres conditions" name="terms" rows={2} maxLength={1000} defaultValue={s.terms ?? ""} />
              <TextArea label="Notes" name="notes" rows={2} defaultValue={s.notes ?? ""} />
              <Check name="preferred" label="Fournisseur préféré" defaultChecked={s.preferred} />
            </ActionForm>
          </Card>
        )}
      </div>
    </>
  );
}
