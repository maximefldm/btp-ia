import Link from "@/components/link";
import { connectPage } from "@/server/lib/connect-page";
import { orNotFound } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { getOrder, getProduct, isWaiting } from "@/server/services/connect";
import { canPay, deliveryDefaults } from "@/server/services/connect-sales";
import { storefront, withVat } from "@/server/services/connect-shop";
import { moveOrderAction, payOrderAction } from "@/app/_actions/connect";
import { ActionForm } from "@/components/action-form";
import { Check } from "@/components/check";
import { DeviceIcon, ProductImage } from "@/components/connect-parts";
import { Badge, Card, Field, LinkButton, PageHeader } from "@/components/ui";
import { ORDER_STATUS } from "@/lib/connect";
import { dateFr, dateTimeFr, euros } from "@/lib/format";

export const metadata = { title: "Commande Connect" };

function Step({ id, to, label, variant, children }: { id: string; to: string; label: string; variant?: "primary" | "secondary" | "danger"; children?: React.ReactNode }) {
  return (
    <ActionForm action={moveOrderAction} submit={label} variant={variant}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="to" value={to} />
      {children}
    </ActionForm>
  );
}

export default async function OrderPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ paiement?: string }> }) {
  const { ctx } = await connectPage("purchasing.request");
  const { o, siteName, by } = await orNotFound(getOrder(ctx, (await params).id));
  const p = await getProduct(o.productKey);
  const buys = canPay(ctx), back = (await searchParams).paiement;
  const paying = o.status === "approved" && buys;
  const [shop, to] = paying ? await Promise.all([storefront(), deliveryDefaults(ctx, o.siteId)]) : [null, null];
  // Avant le paiement, le prix du jour. Après, le prix payé.
  const unit = o.paidAt ? o.unitHtCents : (p.price?.htCents ?? null), ht = unit == null ? null : unit * o.quantity;
  const payable = !!shop?.open && ht != null && !p.hidden && !isWaiting(p);
  const st = ORDER_STATUS[o.status];
  return (
    <>
      <PageHeader title={`${o.productName}${o.quantity > 1 ? ` × ${o.quantity}` : ""}`} subtitle={<span className="flex flex-wrap items-center gap-2"><Badge tone={st.tone}>{st.label}</Badge>{siteName ?? "Toute l'entreprise"} · demandé par {by ?? "un ancien membre"} le {dateFr(o.createdAt)}</span>} actions={<LinkButton href="/connect/orders">Toutes les commandes</LinkButton>} />
      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <div className="space-y-4">
          {o.status === "waiting" && <Card title="Votre intérêt est noté"><p className="text-sm">{p.linkText} Aucun achat n&apos;est engagé. Cette page indiquera quand le produit sera en vente.</p>{!isWaiting(p) && !p.hidden && <div className="mt-3"><LinkButton href={`/connect/products/${p.key}`} variant="primary">Il est disponible : commander</LinkButton></div>}</Card>}
          {o.status === "requested" && (
            <Card title={can(ctx, "purchasing.approve") ? "À valider" : "En attente de votre responsable"}>
              {o.reason && <p className="mb-3 text-sm">Motif : {o.reason}</p>}
              {can(ctx, "purchasing.approve") ? <div className="flex flex-wrap gap-3"><Step id={o.id} to="approved" label="Accepter" /><Step id={o.id} to="refused" label="Refuser" variant="danger" /></div> : <p className="text-sm text-muted">Il a été prévenu.</p>}
            </Card>
          )}
          {back === "annule" && o.status === "approved" && <p role="status" className="card p-4 text-sm">Paiement abandonné : rien n&apos;a été débité.</p>}
          {o.status === "approved" && back === "ok" ? (
            <Card title="Paiement envoyé"><p className="text-sm">Votre banque le confirme, en général en moins d&apos;une minute. Rechargez ensuite cette page, sans payer une deuxième fois.</p><div className="mt-3"><LinkButton href={`/connect/orders/${o.id}?paiement=ok`} variant="primary">Actualiser</LinkButton></div></Card>
          ) : o.status === "approved" && (buys ? (
            <Card title="Payer la commande">
              {ht != null ? (
                <dl className="max-w-sm space-y-1.5 text-sm tabular-nums">
                  <div className="flex justify-between gap-4"><dt>{o.quantity} × {euros(unit)} HT</dt><dd>{euros(ht)}</dd></div>
                  <div className="flex justify-between gap-4"><dt>TVA 20 %</dt><dd>{euros(withVat(ht) - ht)}</dd></div>
                  <div className="flex justify-between gap-4 border-t border-line pt-1.5 text-base font-semibold"><dt>Total TTC, livraison comprise</dt><dd>{euros(withVat(ht))}</dd></div>
                </dl>
              ) : <p className="text-sm">Nous vérifions le prix de ce produit. Il s&apos;affichera ici.</p>}
              {payable ? (
                <ActionForm action={payOrderAction} submit={`Payer ${euros(withVat(ht!))}`} className="mt-5 space-y-3">
                  <input type="hidden" name="id" value={o.id} />
                  <Field label="Adresse de livraison" name="address" required maxLength={300} defaultValue={o.deliveryAddress ?? to!.address} placeholder="12 rue des Lilas, 69003 Lyon" autoComplete="street-address" />
                  <Field label="Téléphone pour le livreur" name="phone" type="tel" required maxLength={30} defaultValue={o.deliveryPhone ?? to!.phone} className="max-w-xs" />
                  <Check name="terms" value="1" label={<>J&apos;accepte les <a href={shop!.termsUrl!} target="_blank" rel="noopener noreferrer" className="underline">conditions de vente</a></>} />
                  <p className="text-xs text-muted">Vendu par {shop!.sellerName}, SIRET {shop!.sellerSiret}. Paiement chez Stripe : BTP IA ne voit pas votre carte. Votre adresse et votre téléphone servent à la livraison : ils sont donnés au fournisseur et au transporteur.</p>
                </ActionForm>
              ) : (
                <p className="mt-4 rounded-lg bg-canvas p-3 text-sm">{shop!.open ? "Ce produit ne peut pas être payé pour l'instant : nous vérifions son prix et son stock." : "Le paiement n'est pas encore ouvert. Votre demande est gardée et vous ne devez rien."}</p>
              )}
            </Card>
          ) : <Card title="Demande acceptée"><p className="text-sm">Votre responsable s&apos;occupe du paiement.</p></Card>)}
          {o.status === "paid" && <Card title="Payé, en préparation"><p className="text-sm">{euros(o.paidHtCents)} HT payés le {dateFr(o.paidAt)}. BTP IA prépare l&apos;envoi à cette adresse : {o.deliveryAddress}. La facture arrive par email.</p></Card>}
          {o.status === "ordered" && (
            <Card title="En cours de livraison">
              <p className="mb-3 text-sm">Envoi lancé le {dateFr(o.orderedAt)} vers : {o.deliveryAddress}.{o.tracking && ` Suivi du colis : ${o.tracking}.`} Un problème de livraison, une panne ou un retour ? <Link href="/settings/support" className="underline">Écrivez-nous</Link>.</p>
              {buys && <Step id={o.id} to="received" label="Je l'ai reçu"><p className="text-sm text-muted">{o.quantity > 1 ? `Les ${o.quantity} appareils entreront` : "L'appareil entrera"} dans « Mes appareils ».</p></Step>}
            </Card>
          )}
          {o.status === "received" && <Card title="Reçu, à relier"><p className="mb-3 text-sm">Reçu le {dateFr(o.receivedAt)}. {p.linkText}</p>{can(ctx, "devices.read") && <LinkButton href="/connect/devices" variant="primary">Voir mes appareils</LinkButton>}</Card>}
          {["refused", "cancelled", "refunded"].includes(o.status) && <Card title={st.label}><p className="text-sm">Dernier changement le {dateTimeFr(o.updatedAt)}.</p></Card>}
        </div>
        <div className="space-y-4">
          <Card title="Produit" icon={<DeviceIcon category={p.category} product={p.key} size={17} />}><ProductImage p={p} className="mb-3 aspect-[4/3] w-full rounded-xl" /><p className="text-sm">{p.tagline}</p><div className="mt-3"><LinkButton href={`/connect/products/${p.key}`}>Voir la fiche</LinkButton></div></Card>
          {["waiting", "requested", "approved"].includes(o.status) && back !== "ok" && (
            <Card title="Annuler"><Step id={o.id} to="cancelled" label="Annuler" variant="danger" /></Card>
          )}
        </div>
      </div>
    </>
  );
}
