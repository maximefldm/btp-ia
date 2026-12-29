import Link from "@/components/link";
import { notFound } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { orNotFound } from "@/server/lib/page";
import { listSites } from "@/server/services/sites";
import { canSource, listComparisons, siteNeeds } from "@/server/services/sourcing";
import { supplierPriceOptions } from "@/server/services/supplier-prices";
import { ActionForm } from "@/components/action-form";
import { SourcingForm } from "@/components/sourcing-form";
import { Badge, Card, Empty, Field, LinkButton, PageHeader, Select, Table, Td } from "@/components/ui";
import { addOfferAction } from "@/app/_actions/followup";
import { AVAILABILITY } from "@/lib/sourcing";
import { dateFr } from "@/lib/format";

export const metadata = { title: "Comparer les fournisseurs" };

export default async function ComparePage({ searchParams }: { searchParams: Promise<{ site?: string }> }) {
  const ctx = await requireCtx();
  if (!canSource(ctx)) notFound();
  const { site } = await searchParams;
  const [past, opts, sites] = await Promise.all([listComparisons(ctx), supplierPriceOptions(ctx), can(ctx, "sites.read") ? listSites(ctx, {}) : []]);
  const needs = site && can(ctx, "quotes.read") ? await orNotFound(siteNeeds(ctx, site)) : [];
  const current = sites.find((s) => s.id === site);
  return (
    <>
      <PageHeader title="Comparer les fournisseurs" subtitle="Prix rendu chantier, délai, ponctualité et qualité." actions={<LinkButton href="/purchases">Commandes</LinkButton>} />
      <div className="grid items-start gap-4 lg:grid-cols-[1fr_360px]">
        <div className="space-y-4">
          <Card title="Votre besoin">
            {sites.length > 0 && (
              <form className="mb-4 flex items-end gap-2">
                <Select label="Chantier" name="site" defaultValue={site ?? ""} className="min-w-0 flex-1" options={[{ value: "", label: "— Sans chantier —" }, ...sites.filter((s) => !["completed", "archived"].includes(s.status)).map((s) => ({ value: s.id, label: s.name }))]} />
                <button className="press rounded-lg border border-line-2 bg-paper px-3.5 py-2 text-sm font-medium">Charger</button>
              </form>
            )}
            {opts.items.length ? <SourcingForm key={site ?? "libre"} items={opts.items} siteId={current?.id ?? null} siteName={current?.name ?? null} needs={needs.map((n) => ({ priceItemId: n.priceItemId!, label: n.label, quantity: n.quantity }))} /> : <Empty>Ajoutez d&apos;abord des articles dans la <Link href="/quotes/prices" className="underline">base de prix</Link>.</Empty>}
          </Card>
          <Card title="Comparaisons passées">
            {past.length ? (
              <Table head={["Besoin", "Chantier", "Conseillé", "Choisi", "Date"]}>
                {past.map((c) => (
                  <tr key={c.id}>
                    <Td><Link href={`/purchases/comparer/${c.id}`} className="font-medium hover:underline">{c.title}</Link></Td>
                    <Td>{c.siteName ?? "—"}</Td>
                    <Td>{c.recommended ?? "—"}</Td>
                    <Td>{c.chosen ? <Badge tone="green">{c.chosen}</Badge> : "—"}</Td>
                    <Td>{dateFr(c.createdAt)}</Td>
                  </tr>
                ))}
              </Table>
            ) : <Empty>Aucune comparaison.</Empty>}
          </Card>
        </div>
        <Card title="Ajouter un prix">
          {opts.suppliers.length && opts.items.length ? (
            <ActionForm action={addOfferAction} submit="Ajouter" className="space-y-2">
              <Select label="Fournisseur" name="supplierId" options={opts.suppliers.map((s) => ({ value: s.id, label: s.name }))} />
              <Select label="Article" name="priceItemId" options={opts.items.map((i) => ({ value: i.id, label: i.label }))} />
              <div className="grid grid-cols-2 gap-2">
                <Field label="Prix HT (€)" name="price" inputMode="decimal" required />
                <Field label="Délai (jours)" name="leadDays" inputMode="numeric" />
                <Select label="Disponibilité" name="availability" options={[{ value: "", label: "Pas connue" }, ...Object.entries(AVAILABILITY).map(([value, a]) => ({ value, label: a.label }))]} />
                <Field label="Quantité en stock" name="availableQuantity" inputMode="decimal" />
              </div>
            </ActionForm>
          ) : <Empty>Il faut un fournisseur et un article.</Empty>}
          <p className="mt-3 text-sm"><Link href="/quotes/prices/suppliers" className="font-medium text-accent hover:underline">Importer une grille de tarifs</Link></p>
        </Card>
      </div>
    </>
  );
}
