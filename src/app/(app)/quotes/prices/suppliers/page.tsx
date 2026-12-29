import Link from "@/components/link";
import { notFound } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { compareSupplierPrices, supplierPriceOptions, unmatchedSupplierPrices } from "@/server/services/supplier-prices";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, Empty, Field, PageHeader, Select, Table, Td } from "@/components/ui";
import { dateFr, euros } from "@/lib/format";
import { applySupplierPriceAction, importSupplierPricesAction, linkSupplierPriceAction } from "@/app/_actions/supplier-prices";

export const metadata = { title: "Tarifs fournisseurs" };
const pct = (n: number | null) => (n == null ? "—" : `${String(n).replace(".", ",")} %`);

export default async function SupplierPricesPage({ searchParams }: { searchParams: Promise<{ q?: string; gains?: string }> }) {
  const ctx = await requireCtx();
  if (!can(ctx, "prices.write")) notFound();
  const { q, gains } = await searchParams;
  const [rows, unmatched, opts] = await Promise.all([compareSupplierPrices(ctx, { q, onlySavings: gains === "1", limit: 300 }), unmatchedSupplierPrices(ctx, 100), supplierPriceOptions(ctx)]);
  const totalSaving = rows.reduce((s, r) => s + Math.max(0, r.savingCents ?? 0), 0);
  return (
    <>
      <PageHeader
        title="Tarifs fournisseurs"
        subtitle="Importez les grilles de vos fournisseurs, comparez-les et appliquez le meilleur prix d'achat à votre base."
        actions={<Link href="/quotes/prices" className="press rounded-lg border border-line px-3 py-2 text-sm">Base de prix</Link>}
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title="Comparaison" actions={rows.length ? <span className="text-sm text-muted">Économie possible : <strong className="text-ink tabular-nums">{euros(totalSaving)}</strong> (une unité de chaque article)</span> : null}>
            <form className="mb-4 flex flex-wrap gap-2">
              <input name="q" defaultValue={q} placeholder="Rechercher un article" aria-label="Rechercher un article" className="min-w-0 flex-1 rounded-lg border border-line px-3 py-2 text-sm" />
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="gains" value="1" defaultChecked={gains === "1"} /> Économies seulement</label>
              <button className="press rounded-lg border border-line px-3 py-2 text-sm">OK</button>
            </form>
            {rows.length ? (
              <Table head={["Article", "Achat actuel", "Offres (dernier tarif)", "Meilleur", "Marge", ""]}>
                {rows.map((r) => (
                  <tr key={r.priceItemId}>
                    <Td>{r.label}<div className="text-xs text-muted">Vente {euros(r.salePriceCents)} / {r.unit}</div></Td>
                    <Td className="tabular-nums">{euros(r.currentPurchaseCents)}</Td>
                    <Td>
                      <ul className="space-y-0.5 text-xs">
                        {r.offers.map((o) => (
                          <li key={o.supplierId} className="tabular-nums">
                            {o.supplierName} : {euros(o.purchasePriceCents)}{o.unit && o.unit !== r.unit ? ` / ${o.unit}` : ""} <span className="text-muted">({dateFr(o.validFrom)})</span>
                            {o.supplierId === r.currentSupplierId && <span className="ml-1 text-muted">· actuel</span>}
                          </li>
                        ))}
                      </ul>
                    </Td>
                    <Td>
                      {r.best && <div className="text-sm">{r.best.supplierName}</div>}
                      {r.savingCents != null && r.savingCents > 0 ? <Badge tone="green">−{euros(r.savingCents)}</Badge> : r.savingCents != null && r.savingCents < 0 ? <Badge tone="amber">+{euros(-r.savingCents)}</Badge> : null}
                    </Td>
                    <Td className="tabular-nums text-xs">{pct(r.marginNowPct)}{r.marginBestPct != null && r.marginBestPct !== r.marginNowPct && <> → <strong>{pct(r.marginBestPct)}</strong></>}</Td>
                    <Td>
                      {r.best && (r.best.supplierId !== r.currentSupplierId || r.best.purchasePriceCents !== r.currentPurchaseCents) && (
                        <ActionForm action={applySupplierPriceAction} submit="Appliquer" variant="secondary">
                          <input type="hidden" name="priceItemId" value={r.priceItemId} />
                        </ActionForm>
                      )}
                    </Td>
                  </tr>
                ))}
              </Table>
            ) : <Empty>Aucun tarif rattaché à la base de prix pour le moment.</Empty>}
          </Card>
          {unmatched.length > 0 && (
            <Card title={`Tarifs non rattachés (${unmatched.length}${unmatched.length === 100 ? "+" : ""})`}>
              <p className="mb-3 text-sm text-muted">Ces lignes ne correspondent à aucun article (même code ou même libellé). Rattachez-les ici, ou ajoutez l&apos;article à la base de prix puis réimportez.</p>
              <ActionForm action={linkSupplierPriceAction} submit="Rattacher" className="mb-4 grid gap-2 sm:grid-cols-2">
                <Select label="Tarif fournisseur" name="id" required options={unmatched.map((u) => ({ value: u.id, label: `${u.supplierName} · ${u.label} · ${euros(u.purchasePriceCents)}` }))} />
                <Select label="Article de la base" name="priceItemId" required options={opts.items.map((i) => ({ value: i.id, label: i.code ? `${i.label} (${i.code})` : i.label }))} />
              </ActionForm>
              <Table head={["Fournisseur", "Réf.", "Désignation", "Unité", "Prix HT", "Date"]}>
                {unmatched.slice(0, 30).map((u) => (
                  <tr key={u.id}>
                    <Td>{u.supplierName}</Td>
                    <Td>{u.supplierRef ?? "—"}</Td>
                    <Td>{u.label}</Td>
                    <Td>{u.unit ?? "—"}</Td>
                    <Td className="tabular-nums">{euros(u.purchasePriceCents)}</Td>
                    <Td>{dateFr(u.validFrom)}</Td>
                  </tr>
                ))}
              </Table>
            </Card>
          )}
        </div>
        <Card title="Importer une grille">
          {opts.suppliers.length ? (
            <ActionForm action={importSupplierPricesAction} submit="Importer" className="space-y-3">
              <Select label="Fournisseur" name="supplierId" required options={opts.suppliers.map((s) => ({ value: s.id, label: s.name }))} />
              <Field label="Tarif valable à partir du" name="validFrom" type="date" />
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-ink-2">Fichier CSV</span>
                <input type="file" name="file" accept=".csv,text/csv" required aria-label="Fichier CSV" className="block w-full text-sm file:mr-3 file:rounded-lg file:border file:border-line file:bg-paper file:px-3 file:py-1.5 file:text-sm" />
              </label>
              <p className="text-xs text-muted">Colonnes reconnues : Référence, Désignation, Unité, Prix achat HT. Séparateur « ; » ou « , », 5 000 lignes maximum. Les articles sont rattachés par code, sinon par libellé identique.</p>
            </ActionForm>
          ) : (
            <Empty>Ajoutez d&apos;abord un fournisseur dans <Link href="/purchases" className="underline">Achats</Link>.</Empty>
          )}
        </Card>
      </div>
    </>
  );
}
