import { requirePlatformAdmin } from "@/server/auth/session";
import { adminOffers } from "@/server/services/connect-admin";
import { loadSettings, salesToDo } from "@/server/services/connect-sales";
import { paymentReady } from "@/server/services/connect-shop";
import { saveConnectSettingsAction, saveOfferAction, savePhotoAction } from "@/app/_actions/connect";
import { ActionForm } from "@/components/action-form";
import { ProductImage } from "@/components/connect-parts";
import { Check } from "@/components/check";
import { Badge, Card, Field, LinkButton, PageHeader, Select } from "@/components/ui";
import { AVAILABILITY, LINK_LEVEL } from "@/lib/connect-catalog";
import { dateFr, euros } from "@/lib/format";

export const metadata = { title: "Connect" };

const pct = (bp: number | null) => (bp == null ? "" : String(bp / 100).replace(".", ","));
const STALE_DAYS = 7;

export default async function AdminConnectPage() {
  await requirePlatformAdmin();
  const [items, s, todo] = await Promise.all([adminOffers(), loadSettings(), salesToDo()]);
  const now = new Date(), today = now.toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
  const stale = (d: string) => now.getTime() - new Date(d).getTime() > STALE_DAYS * 86_400_000;
  return (
    <>
      <PageHeader title="Appareils Connect" subtitle="Prix de vente = prix d'achat hors taxes + votre marge. Un changement est visible tout de suite par toutes les entreprises." actions={<LinkButton href="/admin/connect/sales" variant={todo ? "primary" : "secondary"}>{todo ? `Ventes à traiter (${todo})` : "Ventes"}</LinkButton>} />
      <Card title="Vente" className="mb-4" actions={<Badge tone={s.salesOpen && paymentReady() ? "green" : "gray"}>{s.salesOpen && paymentReady() ? "Paiement ouvert" : "Paiement fermé"}</Badge>}>
        <p className="mb-4 text-sm">Les entreprises voient seulement le prix de vente, jamais le fournisseur, le prix d&apos;achat ni la marge. Pour ouvrir le paiement, il faut une société immatriculée, des conditions de vente relues par un juriste et le compte Stripe{paymentReady() ? "" : " (pas encore relié)"}.</p>
        <ActionForm action={saveConnectSettingsAction} submit="Enregistrer les réglages" className="grid gap-3 sm:grid-cols-3">
          <Field label="Marge générale (%)" name="margin" inputMode="decimal" required defaultValue={pct(s.marginBp)} hint="Pour tous les produits sans marge propre" />
          <Field label="Société qui vend" name="sellerName" maxLength={120} defaultValue={s.sellerName ?? ""} />
          <Field label="SIRET" name="sellerSiret" inputMode="numeric" maxLength={20} defaultValue={s.sellerSiret ?? ""} />
          <Field label="N° de TVA" name="sellerVat" maxLength={20} defaultValue={s.sellerVat ?? ""} />
          <Field label="Lien des conditions de vente (https)" name="termsUrl" type="url" maxLength={500} defaultValue={s.termsUrl ?? ""} className="sm:col-span-2" />
          <Check name="salesOpen" value="1" defaultChecked={s.salesOpen} label="Ouvrir le paiement" />
        </ActionForm>
      </Card>
      <div className="space-y-3">
        {items.map(({ shop: p, supply, costHtCents, marginBp, ownPhoto, asked, bought }) => (
          <details key={p.key} className="card p-4">
            <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <ProductImage p={p} small className="h-12 w-16 shrink-0 rounded-lg" />
              <span className="text-base font-semibold">{p.name}</span>
              <Badge tone={LINK_LEVEL[p.link].tone}>{LINK_LEVEL[p.link].label}</Badge>
              {p.hidden && <Badge tone="red">Retiré</Badge>}
              {!supply.resaleOk && <Badge tone="amber">Revente à vérifier</Badge>}
              {stale(supply.checkedOn) && <Badge tone="amber">Prix à revérifier</Badge>}
              <span className="ml-auto text-right tabular-nums">{p.price && costHtCents != null ? <><span className="font-semibold">{euros(p.price.htCents)} HT</span> <span className="text-muted">dont {euros(p.price.htCents - costHtCents)} pour nous</span></> : <span className="text-muted">{supply.priceCents != null ? "Taxe à vérifier : prix masqué" : "Prix d'achat à renseigner"}</span>}</span>
            </summary>
            <p className="mt-3 text-sm text-muted">{asked} demandé(s), {bought} payé(s). Prix d&apos;achat vérifié le {dateFr(supply.checkedOn)}. <a href={supply.url} target="_blank" rel="noopener noreferrer" className="underline">Ouvrir chez {supply.seller}</a></p>
            <ActionForm action={saveOfferAction} className="mt-4 grid gap-3 sm:grid-cols-3">
              <input type="hidden" name="productKey" value={p.key} />
              <Field label="Fournisseur" name="seller" required maxLength={80} defaultValue={supply.seller} />
              <Field label="Lien d'achat (https)" name="url" type="url" required maxLength={1000} defaultValue={supply.url} className="sm:col-span-2" />
              <Field label="Prix d'achat à l'unité (€)" name="price" inputMode="decimal" defaultValue={supply.priceCents != null ? String(supply.priceCents / 100).replace(".", ",") : ""} hint="Livraison comprise si elle est payante" />
              <Select label="Taxe du prix d'achat" name="vat" defaultValue={supply.vat ?? ""} options={[{ value: "", label: "À vérifier" }, { value: "ttc", label: "TTC" }, { value: "ht", label: "HT" }]} />
              <Field label="Marge propre (%)" name="margin" inputMode="decimal" defaultValue={pct(supply.marginBp)} hint={`Vide : marge générale. En ce moment ${pct(marginBp)} %`} />
              <Select label="Disponibilité" name="availability" defaultValue={supply.availability} options={Object.entries(AVAILABILITY).map(([value, a]) => ({ value, label: a.label }))} />
              <Field label="Vérifié le" name="checkedOn" type="date" required defaultValue={today} />
              <div className="space-y-2 self-end">
                <Check name="resaleOk" value="1" defaultChecked={supply.resaleOk} label="Le fournisseur accepte la revente" />
                <Check name="hidden" value="1" defaultChecked={p.hidden} label="Retirer du catalogue" />
              </div>
            </ActionForm>
            <div className="mt-5 border-t border-line pt-4">
              <h3 className="text-sm font-semibold">Photo du produit</h3>
              <p className="mt-0.5 text-sm text-muted">{p.photo?.illustration ? "Le catalogue montre notre illustration en attendant la vraie photo. " : p.photo ? "" : "Aucune photo pour l'instant : le catalogue montre une icône. "}Mettez seulement une photo que le fabricant ou le vendeur vous autorise à utiliser.</p>
              <ActionForm action={savePhotoAction} submit="Mettre cette photo" className="mt-3 grid gap-3 sm:grid-cols-2">
                <input type="hidden" name="productKey" value={p.key} />
                <Field label="Photo (4 Mo au plus)" name="photo" type="file" accept="image/jpeg,image/png,image/webp" required />
                <Field label="Crédit de la photo" name="credit" required maxLength={160} placeholder="© Milesight" hint="Le fabricant ou l'auteur, affiché sous la photo." />
                <Check name="allowed" value="1" label="Nous avons le droit de l'utiliser" />
              </ActionForm>
              {ownPhoto && <ActionForm action={savePhotoAction} submit="Retirer cette photo" variant="danger" className="mt-3"><input type="hidden" name="productKey" value={p.key} /><input type="hidden" name="remove" value="1" /></ActionForm>}
            </div>
          </details>
        ))}
      </div>
    </>
  );
}
