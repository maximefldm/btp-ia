import Link from "@/components/link";
import { redirect } from "next/navigation";
import { Check as Tick, Info } from "lucide-react";
import { connectPage } from "@/server/lib/connect-page";
import { orNotFound } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { getProduct, isWaiting, listProducts } from "@/server/services/connect";
import { activeSiteNames } from "@/server/services/sites";
import { requestOrderAction } from "@/app/_actions/connect";
import { ActionForm } from "@/components/action-form";
import { ProductImage } from "@/components/connect-parts";
import { Badge, Card, Field, LinkButton, PageHeader, Select } from "@/components/ui";
import { AVAILABILITY, cheaperThan, LINK_LEVEL } from "@/lib/connect-catalog";
import { euros } from "@/lib/format";

export const metadata = { title: "Produit" };

export default async function ProductPage({ params }: { params: Promise<{ key: string }> }) {
  const { ctx, see, shop } = await connectPage();
  if (!shop) redirect("/connect");
  const p = await orNotFound(getProduct((await params).key));
  const all = await listProducts();
  const cheaper = cheaperThan(p, all), original = all.find((x) => x.key === p.insteadOf);
  const others = cheaper.length ? cheaper : original ? [original] : [];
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
          {p.photo?.illustration && <p className="text-xs text-muted">Illustration faite par BTP IA. La forme et les couleurs du vrai produit peuvent être différentes.</p>}
          {p.photo?.credit && <p className="text-xs text-muted">Photo : {p.photo.source ? <a href={p.photo.source} target="_blank" rel="noopener noreferrer" className="underline">{p.photo.credit}</a> : p.photo.credit}</p>}
          <Card title="Avec BTP IA" actions={<Badge tone={LINK_LEVEL[p.link].tone}>{LINK_LEVEL[p.link].label}</Badge>}><p className="text-sm">{p.linkText}</p></Card>
          <Card title="À savoir avant de choisir" icon={<Info size={17} />}><ul className="space-y-2 text-sm">{p.limits.map((l) => <li key={l} className="flex gap-2.5"><Info size={16} className="mt-0.5 shrink-0 text-muted" aria-hidden />{l}</li>)}</ul></Card>
          {others.length > 0 && (
            <Card title={cheaper.length ? "Il existe moins cher" : "À comparer avec"}>
              <ul className="divide-y divide-line">
                {others.map((o) => (
                  <li key={o.key}>
                    <Link href={`/connect/products/${o.key}`} className="flex items-center gap-3 py-3 hover:text-accent">
                      <ProductImage p={o} small className="h-14 w-16 shrink-0 rounded-lg" />
                      <span className="min-w-0 flex-1"><span className="block font-medium">{o.name}</span><span className="block text-sm text-muted">{o.tagline}</span></span>
                      <span className="shrink-0 text-sm font-semibold tabular-nums">{o.link === "soon" ? "Bientôt" : o.price ? `${euros(o.price.htCents)} HT` : "Sur demande"}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
        <Card title={waiting ? "Être prévenu" : "Commander"} className="self-start">
          <div className="mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="text-2xl font-semibold tabular-nums">{p.link === "soon" ? "Pas encore en vente" : p.price ? `${euros(p.price.htCents)} HT` : "Prix sur demande"}</span>
            <Badge tone={AVAILABILITY[p.availability].tone}>{AVAILABILITY[p.availability].label}</Badge>
            {p.price && p.link !== "soon" && <p className="w-full text-xs text-muted">{euros(p.price.ttcCents)} TTC. Le prix définitif s&apos;affiche avant de payer.</p>}
          </div>
          {!see.orders || p.hidden ? (
            <p className="text-sm text-muted">{p.hidden ? "Ce produit n'est plus proposé." : "Demandez à votre responsable de le commander."}</p>
          ) : (
            <ActionForm action={requestOrderAction} submit={waiting ? "Je suis intéressé" : can(ctx, "purchasing.approve") ? "Commander" : "Demander à mon responsable"} className="space-y-3">
              <input type="hidden" name="productKey" value={p.key} />
              <Field label="Quantité" name="quantity" type="number" min={1} max={50} defaultValue={1} required />
              {sites.length > 0 && <Select label="Pour un chantier (facultatif)" name="siteId" options={[{ value: "", label: "Toute l'entreprise" }, ...sites.map((s) => ({ value: s.id, label: s.name }))]} />}
              <Field label="Pour quoi faire (facultatif)" name="reason" maxLength={500} />
              <p className="text-xs text-muted">{waiting ? "Aucun achat : votre intérêt est noté dans vos commandes." : "Rien n'est payé à cette étape."}</p>
            </ActionForm>
          )}
        </Card>
      </div>
    </>
  );
}
