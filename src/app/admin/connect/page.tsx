import { requirePlatformAdmin } from "@/server/auth/session";
import { adminOffers } from "@/server/services/connect-admin";
import { saveOfferAction, savePhotoAction } from "@/app/_actions/connect";
import { ActionForm } from "@/components/action-form";
import { ProductImage } from "@/components/connect-parts";
import { Check } from "@/components/check";
import { Badge, Card, Field, PageHeader, Select } from "@/components/ui";
import { AVAILABILITY, LINK_LEVEL } from "@/lib/connect-catalog";
import { dateFr } from "@/lib/format";

export const metadata = { title: "Connect" };

export default async function AdminConnectPage() {
  await requirePlatformAdmin();
  const offers = await adminOffers();
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
  return (
    <>
      <PageHeader title="Catalogue Connect" subtitle="Vendeur, lien, prix et disponibilité. Un changement est visible tout de suite par toutes les entreprises." />
      <Card title="Commission" className="mb-4"><p className="text-sm">Inscrivez BTP IA au programme partenaire du vendeur, collez ici le lien personnel obtenu, puis cochez « Lien commissionné ». L&apos;application l&apos;annonce alors à la personne au moment de commander, comme la loi le demande. Sans lien partenaire, aucune commission n&apos;est versée.</p></Card>
      <div className="space-y-3">
        {offers.map((p) => (
          <details key={p.key} className="card p-4">
            <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <ProductImage p={p} small className="h-12 w-16 shrink-0 rounded-lg" />
              <span className="text-base font-semibold">{p.name}</span>
              <Badge tone={LINK_LEVEL[p.link].tone}>{LINK_LEVEL[p.link].label}</Badge>
              {p.hidden && <Badge tone="red">Retiré</Badge>}
              {p.offer.partner && <Badge tone="green">Commission</Badge>}
              <span className="ml-auto text-muted">{p.asked} demandé(s), {p.bought} commandé(s) · vérifié le {dateFr(p.offer.checkedOn)}</span>
            </summary>
            <ActionForm action={saveOfferAction} className="mt-4 grid gap-3 sm:grid-cols-3">
              <input type="hidden" name="productKey" value={p.key} />
              <Field label="Vendeur" name="seller" required maxLength={80} defaultValue={p.offer.seller} />
              <Field label="Lien (https)" name="url" type="url" required maxLength={1000} defaultValue={p.offer.url} className="sm:col-span-2" />
              <Field label="Prix (€)" name="price" inputMode="decimal" defaultValue={p.offer.priceCents != null ? String(p.offer.priceCents / 100).replace(".", ",") : ""} hint="Vide : prix chez le vendeur" />
              <Select label="Taxe" name="vat" defaultValue={p.offer.vat ?? ""} options={[{ value: "", label: "À vérifier" }, { value: "ttc", label: "TTC" }, { value: "ht", label: "HT" }]} />
              <Select label="Disponibilité" name="availability" defaultValue={p.offer.availability} options={Object.entries(AVAILABILITY).map(([value, a]) => ({ value, label: a.label }))} />
              <Field label="Vérifié le" name="checkedOn" type="date" required defaultValue={today} />
              <Check name="partner" value="1" defaultChecked={p.offer.partner} label="Lien commissionné" />
              <Check name="hidden" value="1" defaultChecked={p.hidden} label="Retirer du catalogue" />
            </ActionForm>
            <div className="mt-5 border-t border-line pt-4">
              <h3 className="text-sm font-semibold">Photo du produit</h3>
              <p className="mt-0.5 text-sm text-muted">{p.photo?.illustration ? "Le catalogue montre notre illustration en attendant l'accord de la marque. " : p.photo ? "" : "Aucune photo pour l'instant : le catalogue montre une icône. "}Mettez seulement une photo que le fabricant ou le vendeur vous autorise à utiliser.</p>
              <ActionForm action={savePhotoAction} submit="Mettre cette photo" className="mt-3 grid gap-3 sm:grid-cols-2">
                <input type="hidden" name="productKey" value={p.key} />
                <Field label="Photo (4 Mo au plus)" name="photo" type="file" accept="image/jpeg,image/png,image/webp" required />
                <Field label="Crédit de la photo" name="credit" required maxLength={160} placeholder="© Milesight" hint="Le fabricant ou l'auteur, affiché sous la photo." />
                <Check name="allowed" value="1" label="Nous avons le droit de l'utiliser" />
              </ActionForm>
              {p.ownPhoto && <ActionForm action={savePhotoAction} submit="Retirer cette photo" variant="danger" className="mt-3"><input type="hidden" name="productKey" value={p.key} /><input type="hidden" name="remove" value="1" /></ActionForm>}
            </div>
          </details>
        ))}
      </div>
    </>
  );
}
