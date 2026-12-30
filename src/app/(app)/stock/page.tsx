import Link from "@/components/link";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { listStock, listSuppliers } from "@/server/services/stock";
import { Asks } from "@/components/asks";
import { ActionForm } from "@/components/action-form";
import { Badge, Empty, Field, LinkButton, PageHeader, Select } from "@/components/ui";
import { saveStockItemAction } from "@/app/_actions/stock";
import { euros } from "@/lib/format";
import { AddPanel } from "@/components/add-panel";
import { PhotoIntro } from "@/components/photo-card";
import { StockIcon } from "@/components/stock-icon";
import { PALETTE } from "@/components/charts";

export const metadata = { title: "Stock et matériel" };

export default async function StockPage({ searchParams }: { searchParams: Promise<{ q?: string; low?: string; kind?: string }> }) {
  const ctx = await requireCtx();
  if (!can(ctx, "stock.read")) return <PageHeader title="Stock" subtitle="Vous n'avez pas accès au stock." />;
  const sp = await searchParams;
  const q = sp.q?.slice(0, 100);
  const kind = sp.kind === "equipment" || sp.kind === "consumable" ? sp.kind : undefined;
  const [items, suppliers] = await Promise.all([listStock(ctx, { q, kind, low: sp.low === "1" }), listSuppliers(ctx)]);
  const manager = ctx.grants.get("stock.write")?.scope === "all";
  const lowCount = items.filter((i) => i.low).length;
  return (
    <>
      <PageHeader
        title="Stock et matériel"
        subtitle={lowCount ? `${lowCount} article${lowCount > 1 ? "s" : ""} à recommander` : "Ce qu'il reste au dépôt, et où sont vos outils."}
        actions={
          <>
            {manager && (
              <AddPanel label="Ajouter un article">
                <ActionForm action={saveStockItemAction} hideSubmit>
                  <Asks submit="Ajouter" asks={[
                    { q: "Une fourniture ou un outil ?", bare: true, quick: [{ name: "kind", options: [{ value: "consumable", label: "Une fourniture" }, { value: "equipment", label: "Un outil ou une machine" }], only: true, go: true }], fields: <Select label="Type" name="kind" options={[{ value: "consumable", label: "Consommable" }, { value: "equipment", label: "Outil ou machine (avec QR code)" }]} /> },
                    { q: "Comment ça s'appelle ?", bare: true, fields: <Field label="Nom" name="name" required maxLength={200} placeholder="Vis inox 5 x 50" /> },
                    { q: "Combien en avez-vous ?", quick: [{ name: "unit", options: ["u", "boîte", "sac", "m", "m²", "kg", "L"].map((x) => ({ value: x, label: x })) }], fields: <><Field label="Quantité initiale" name="quantity" inputMode="decimal" placeholder="0" /><Field label="Unité" name="unit" defaultValue="u" maxLength={20} /></> },
                    { q: "Je vous préviens à partir de combien ?", why: "En dessous, je prépare la commande.", bare: true, fields: <Field label="Prévenir en dessous de" name="minQuantity" inputMode="decimal" placeholder="10" /> },
                    { q: "Autre chose à noter ?", why: "Rien n'est obligatoire.", fields: <><Field label="Emplacement" name="location" maxLength={120} /><Field label="Coût unitaire HT (€)" name="unitCost" inputMode="decimal" /><Field label="Référence" name="sku" maxLength={60} />{suppliers.length > 0 && <Select label="Fournisseur" name="supplierId" options={[{ value: "", label: "Aucun" }, ...suppliers.map((s) => ({ value: s.id, label: s.name }))]} />}</> },
                  ]} />
                </ActionForm>
              </AddPanel>
            )}
            <LinkButton href="/stock/scan">Scanner</LinkButton>
            {can(ctx, "purchasing.request") && <LinkButton href="/purchases">Commandes</LinkButton>}
          </>
        }
      />
      <form className="mb-4 flex flex-wrap items-center gap-2" role="search">
        <input name="q" defaultValue={q} placeholder="Rechercher un article" aria-label="Rechercher un article" className="w-64 rounded-lg border border-line bg-paper px-3 py-2 text-sm" />
        <select name="kind" defaultValue={kind ?? ""} aria-label="Type" className="rounded-lg border border-line bg-paper px-3 py-2 text-sm">
          <option value="">Tout</option>
          <option value="consumable">Consommables</option>
          <option value="equipment">Équipements</option>
        </select>
        <label className="flex items-center gap-1.5 text-sm">
          <input type="checkbox" name="low" value="1" defaultChecked={sp.low === "1"} /> Sous le seuil
        </label>
        <button className="press rounded-lg border border-line bg-paper px-3 py-2 text-sm">Filtrer</button>
      </form>
      {items.length === 0 ? (
        q || kind || sp.low ? <Empty>Aucun article ne correspond.</Empty> : <PhotoIntro photo="/site-artisan/electricien.webp" title="Savoir ce qu'il reste, avant d'en manquer" text="Notez ce que vous avez au dépôt. BTP IA prévient quand il faut recommander, et chaque outil se retrouve en scannant son étiquette." />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {items.map(({ item, supplierName, siteName, low }) => {
            const tool = item.kind === "equipment", max = item.minQuantity ? item.minQuantity * 2 : 0;
            return (
              <li key={item.id}>
                <Link href={`/stock/${item.id}`} className="press card flex h-full flex-col p-4 hover:border-line-2 sm:p-5">
                  <span className="flex items-start gap-3.5">
                    <span aria-hidden className="tile-module flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl"><StockIcon name={item.name} tool={tool} /></span>
                    <span className="min-w-0 flex-1"><span className="line-clamp-2 text-[17px] font-semibold leading-snug">{item.name}</span><span className="block truncate text-sm text-ink-2">{tool ? (siteName ?? "Au dépôt") : (item.location ?? "Emplacement à noter")}</span></span>
                  </span>
                  {tool ? (
                    <span className="mt-auto flex items-center justify-between gap-3 pt-5 text-sm"><span className={siteName ? "font-semibold text-warn" : "font-semibold text-ok"}>{siteName ? "Sur un chantier" : "Disponible"}</span><span className="tabular-nums text-ink-2">{item.qrCode}</span></span>
                  ) : (
                    <span className="mt-auto pt-5">
                      <span className="flex items-baseline justify-between gap-3"><span><b className={`text-3xl font-semibold tracking-tight tabular-nums ${low ? "text-danger" : ""}`}>{item.quantity.toLocaleString("fr-FR")}</b> <span className="text-ink-2">{item.unit}</span></span>{low && <Badge tone="red">À recommander</Badge>}</span>
                      {max > 0 && <span className="relative mt-3 block h-2.5 rounded-full bg-track" role="img" aria-label={`Reste ${item.quantity}, seuil ${item.minQuantity}`}><span className="block h-full rounded-full" style={{ width: `${Math.min(100, Math.max(3, (item.quantity / max) * 100))}%`, background: low ? PALETTE.danger : PALETTE.ok }} /><span className="absolute -bottom-1 -top-1 left-1/2 w-0.5 rounded bg-ink" /></span>}
                      <span className="mt-2.5 flex justify-between gap-3 text-[13px] text-ink-2"><span className="truncate">{supplierName ?? "Sans fournisseur"}</span><span className="shrink-0">{item.minQuantity ? `alerte à ${item.minQuantity}` : item.unitCostCents != null ? euros(item.unitCostCents) : ""}</span></span>
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
