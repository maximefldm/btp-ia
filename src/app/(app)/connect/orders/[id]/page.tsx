import { ExternalLink } from "lucide-react";
import { connectPage } from "@/server/lib/connect-page";
import { orNotFound } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { getOrder, getProduct } from "@/server/services/connect";
import { moveOrderAction } from "@/app/_actions/connect";
import { ActionForm } from "@/components/action-form";
import { DeviceIcon, ProductImage } from "@/components/connect-parts";
import { Badge, Card, Field, LinkButton, PageHeader } from "@/components/ui";
import { ORDER_STATUS } from "@/lib/connect";
import { AVAILABILITY } from "@/lib/connect-catalog";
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

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx } = await connectPage("purchasing.request");
  const { o, siteName, by } = await orNotFound(getOrder(ctx, (await params).id));
  const p = await getProduct(ctx, o.productKey);
  const buys = can(ctx, "purchasing.order");
  const st = ORDER_STATUS[o.status];
  return (
    <>
      <PageHeader title={`${o.productName}${o.quantity > 1 ? ` × ${o.quantity}` : ""}`} subtitle={<span className="flex flex-wrap items-center gap-2"><Badge tone={st.tone}>{st.label}</Badge>{siteName ?? "Toute l'entreprise"} · demandé par {by ?? "un ancien membre"} le {dateFr(o.createdAt)}</span>} actions={<LinkButton href="/connect/orders">Toutes les commandes</LinkButton>} />
      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <div className="space-y-4">
          {o.status === "waiting" && <Card title="Votre intérêt est noté"><p className="text-sm">{p.linkText} Aucun achat n&apos;est engagé. Cette page indiquera quand le produit sera en vente.</p>{p.link !== "soon" && p.offer.availability !== "preorder" && <div className="mt-3"><LinkButton href={`/connect/products/${p.key}`} variant="primary">Il est disponible : commander</LinkButton></div>}</Card>}
          {o.status === "requested" && (
            <Card title={can(ctx, "purchasing.approve") ? "À valider" : "En attente de votre responsable"}>
              {o.reason && <p className="mb-3 text-sm">Motif : {o.reason}</p>}
              {can(ctx, "purchasing.approve") ? <div className="flex flex-wrap gap-3"><Step id={o.id} to="approved" label="Accepter" /><Step id={o.id} to="refused" label="Refuser" variant="danger" /></div> : <p className="text-sm text-muted">Il a été prévenu.</p>}
            </Card>
          )}
          {o.status === "approved" && (buys ? (
            <>
              <Card title="1. Commander chez le vendeur">
                <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
                  <div><dt className="text-xs text-muted">Vendu et livré par</dt><dd className="text-base font-semibold">{p.offer.seller}</dd></div>
                  <div><dt className="text-xs text-muted">Prix à l&apos;unité</dt><dd className="text-base font-semibold">{p.offer.priceCents != null ? `${euros(p.offer.priceCents)}${p.offer.vat ? ` ${p.offer.vat.toUpperCase()}` : ""}` : "Chez le vendeur"}</dd></div>
                  <div><dt className="text-xs text-muted">Disponibilité le {dateFr(p.offer.checkedOn)}</dt><dd className="text-base font-semibold">{AVAILABILITY[p.offer.availability].label}</dd></div>
                </dl>
                <p className="mt-3 text-sm">Le prix, la livraison, le retour et la garantie sont ceux du vendeur : vérifiez-les chez lui avant de payer.</p>
                {p.offer.partner && <p className="mt-2 text-sm font-medium">Lien commercial : BTP IA touche une commission de {p.offer.seller} sur cet achat.</p>}
                <a href={p.offer.url} target="_blank" rel={`noopener noreferrer${p.offer.partner ? " sponsored" : ""}`} className="press mt-4 inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2.5 text-sm font-medium text-white hover:opacity-90">Ouvrir le site de {p.offer.seller}<ExternalLink size={16} aria-hidden /></a>
              </Card>
              <Card title="2. Confirmer que c'est commandé">
                <Step id={o.id} to="ordered" label="C'est commandé"><Field label="Total payé hors taxes (facultatif)" name="paid" inputMode="decimal" placeholder="479,90" hint={can(ctx, "expenses.write") ? "Ajouté aux dépenses." : undefined} className="max-w-xs" /></Step>
              </Card>
            </>
          ) : <Card title="Demande acceptée"><p className="text-sm">Votre responsable passe la commande.</p></Card>)}
          {o.status === "ordered" && (
            <Card title="En cours de livraison">
              <p className="mb-3 text-sm">Commandé le {dateFr(o.orderedAt)}{o.seller && ` chez ${o.seller}`}{o.paidHtCents ? `, ${euros(o.paidHtCents)} HT` : ""}. Pour suivre le colis ou le retourner, adressez-vous au vendeur.</p>
              {buys && <Step id={o.id} to="received" label="Je l'ai reçu"><p className="text-sm text-muted">{o.quantity > 1 ? `Les ${o.quantity} appareils entreront` : "L'appareil entrera"} dans « Mes appareils ».</p></Step>}
            </Card>
          )}
          {o.status === "received" && <Card title="Reçu, à relier"><p className="mb-3 text-sm">Reçu le {dateFr(o.receivedAt)}. {p.linkText}</p>{can(ctx, "devices.read") && <LinkButton href="/connect/devices" variant="primary">Voir mes appareils</LinkButton>}</Card>}
          {(o.status === "refused" || o.status === "cancelled") && <Card title={st.label}><p className="text-sm">Dernier changement le {dateTimeFr(o.updatedAt)}.</p></Card>}
        </div>
        <div className="space-y-4">
          <Card title="Produit" icon={<DeviceIcon category={p.category} product={p.key} size={17} />}><ProductImage p={p} className="mb-3 aspect-[4/3] w-full rounded-xl" /><p className="text-sm">{p.tagline}</p><div className="mt-3"><LinkButton href={`/connect/products/${p.key}`}>Voir la fiche</LinkButton></div></Card>
          {(["waiting", "requested", "approved"].includes(o.status) || (o.status === "ordered" && buys)) && (
            <Card title="Annuler">{o.status === "ordered" && <p className="mb-2 text-sm">Annulez aussi chez le vendeur : BTP IA ne le prévient pas.</p>}<Step id={o.id} to="cancelled" label="Annuler" variant="danger" /></Card>
          )}
        </div>
      </div>
    </>
  );
}
