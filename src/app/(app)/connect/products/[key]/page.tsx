import { Check as Tick, Info } from "lucide-react";
import { connectPage } from "@/server/lib/connect-page";
import { orNotFound } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { getProduct, isWaiting } from "@/server/services/connect";
import { activeSiteNames } from "@/server/services/sites";
import { requestOrderAction } from "@/app/_actions/connect";
import { ActionForm } from "@/components/action-form";
import { ProductImage } from "@/components/connect-parts";
import { Badge, Card, Field, LinkButton, PageHeader, Select } from "@/components/ui";
import { AVAILABILITY, LINK_LEVEL } from "@/lib/connect-catalog";
import { dateFr, euros } from "@/lib/format";

export const metadata = { title: "Produit" };

export default async function ProductPage({ params }: { params: Promise<{ key: string }> }) {
  const { ctx, see } = await connectPage();
  const p = await orNotFound(getProduct(ctx, (await params).key));
  const sites = see.orders && can(ctx, "sites.read") ? await activeSiteNames(ctx) : [];
  const waiting = isWaiting(p);
  return (
    <>
      <PageHeader title={p.name} subtitle={p.tagline} actions={<LinkButton href="/connect">Tout le catalogue</LinkButton>} />
      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <div className="space-y-4">
          <section className="card grid items-center overflow-hidden p-0 sm:grid-cols-2">
            <ProductImage p={p} priority className="aspect-[4/3] h-full w-full" />
            <ul className="space-y-2.5 p-5 sm:p-7">
              {p.uses.map((u) => <li key={u} className="flex gap-2.5"><Tick size={18} className="mt-0.5 shrink-0 text-ok" aria-hidden />{u}</li>)}
            </ul>
          </section>
          {p.photo?.illustration && <p className="text-xs text-muted">Illustration faite par BTP IA. La forme et les couleurs du vrai produit peuvent être différentes : regardez ses photos chez le vendeur avant de payer.</p>}
          {p.photo?.credit && <p className="text-xs text-muted">Photo : {p.photo.source ? <a href={p.photo.source} target="_blank" rel="noopener noreferrer" className="underline">{p.photo.credit}</a> : p.photo.credit}</p>}
          <Card title="Avec BTP IA" actions={<Badge tone={LINK_LEVEL[p.link].tone}>{LINK_LEVEL[p.link].label}</Badge>}><p className="text-sm">{p.linkText}</p></Card>
          <Card title="À savoir avant de choisir" icon={<Info size={17} />}><ul className="space-y-2 text-sm">{p.limits.map((l) => <li key={l} className="flex gap-2.5"><Info size={16} className="mt-0.5 shrink-0 text-muted" aria-hidden />{l}</li>)}</ul></Card>
        </div>
        <Card title={waiting ? "Être prévenu" : "Commander"} className="self-start">
          <div className="mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="text-2xl font-semibold tabular-nums">{p.offer.priceCents != null ? euros(p.offer.priceCents) : waiting ? "Pas encore en vente" : "Prix à la commande"}</span>
            <Badge tone={AVAILABILITY[p.offer.availability].tone}>{AVAILABILITY[p.offer.availability].label}</Badge>
            {p.offer.priceCents != null && <p className="w-full text-xs text-muted">{p.offer.vat ? p.offer.vat.toUpperCase() : "Taxe à vérifier"}, relevé le {dateFr(p.offer.checkedOn)}. Il peut avoir changé.</p>}
          </div>
          {!see.orders || p.hidden ? (
            <p className="text-sm text-muted">{p.hidden ? "Ce produit n'est plus proposé." : "Demandez à votre responsable de le commander."}</p>
          ) : (
            <ActionForm action={requestOrderAction} submit={waiting ? "Je suis intéressé" : can(ctx, "purchasing.approve") ? "Commander" : "Demander à mon responsable"} className="space-y-3">
              <input type="hidden" name="productKey" value={p.key} />
              <Field label="Quantité" name="quantity" type="number" min={1} max={50} defaultValue={1} required />
              {sites.length > 0 && <Select label="Pour un chantier (facultatif)" name="siteId" options={[{ value: "", label: "Toute l'entreprise" }, ...sites.map((s) => ({ value: s.id, label: s.name }))]} />}
              <Field label="Pour quoi faire (facultatif)" name="reason" maxLength={500} />
              <p className="text-xs text-muted">{waiting ? "Aucun achat : votre intérêt est noté dans vos commandes." : "Rien n'est payé ici. L'étape suivante montre qui vend et livre le produit."}</p>
            </ActionForm>
          )}
        </Card>
      </div>
    </>
  );
}
