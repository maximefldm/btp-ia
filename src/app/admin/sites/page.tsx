import { saveWebsiteSettingsAction, websiteDomainAction } from "@/app/_actions/website";
import { ActionForm } from "@/components/action-form";
import { Check } from "@/components/check";
import { Badge, Card, Empty, Field, PageHeader } from "@/components/ui";
import { dateFr, euros } from "@/lib/format";
import { WEBSITE_PRICE_HT } from "@/lib/website";
import { requirePlatformAdmin } from "@/server/auth/session";
import { paymentReady } from "@/server/services/connect-shop";
import { adminWebsites, loadWebsiteSettings } from "@/server/services/websites";

export const metadata = { title: "Sites web" };

export default async function AdminWebsitesPage() {
  await requirePlatformAdmin();
  const [rows, s] = await Promise.all([adminWebsites(), loadWebsiteSettings()]);
  const open = !!s?.salesOpen && paymentReady(), sold = rows.filter((r) => r.w.paidAt), drafts = rows.length - sold.length;
  return (
    <>
      <PageHeader title="Sites web des artisans" subtitle={`${euros(WEBSITE_PRICE_HT)} HT payés une seule fois. ${sold.length} vendu(s), ${drafts} brouillon(s).`} />
      <Card title="Vente" className="mb-4" actions={<Badge tone={open ? "green" : "gray"}>{open ? "Paiement ouvert" : "Paiement fermé"}</Badge>}>
        <p className="mb-4 text-sm">Pour ouvrir le paiement, il faut une société immatriculée, des conditions de vente relues par un juriste et le compte Stripe{paymentReady() ? "" : " (pas encore relié)"}. Les artisans peuvent déjà créer leur site et le regarder.</p>
        <ActionForm action={saveWebsiteSettingsAction} submit="Enregistrer les réglages" className="grid gap-3 sm:grid-cols-3">
          <Field label="Société qui vend" name="sellerName" maxLength={120} defaultValue={s?.sellerName ?? ""} />
          <Field label="SIRET" name="sellerSiret" inputMode="numeric" maxLength={20} defaultValue={s?.sellerSiret ?? ""} />
          <Field label="Autre lien pour les conditions (facultatif)" placeholder="Vide : la page Conditions de l'application" name="termsUrl" type="url" maxLength={500} defaultValue={s?.termsUrl ?? ""} />
          <Check name="salesOpen" value="1" defaultChecked={s?.salesOpen} label="Ouvrir le paiement" />
        </ActionForm>
      </Card>
      <Card title="Sites vendus">
        <p className="mb-4 text-sm">Pour chaque vente : achetez l&apos;adresse au nom de l&apos;artisan, ajoutez-la au projet dans Vercel (Settings, Domains), puis écrivez-la ici. Avant la toute première, vérifiez que APP_URL contient l&apos;adresse de BTP IA dans Vercel.</p>
        {!sold.length ? <Empty>Aucun site vendu pour l&apos;instant.</Empty> : (
          <ul className="divide-y divide-line">
            {sold.map(({ w, name, siret, address }) => (
              <li key={w.id} className="grid gap-3 py-4 sm:grid-cols-2">
                <div className="text-sm">
                  <p className="font-semibold">{name} <Badge tone={w.published ? "green" : "amber"}>{w.published ? "En ligne" : "Pas en ligne"}</Badge></p>
                  <p className="mt-1">Payé le {dateFr(w.paidAt)}{w.paidTtcCents != null && `, ${euros(w.paidTtcCents)} TTC`}. Adresse souhaitée : <b>{w.content.wantedDomain ?? "pas encore choisie"}</b></p>
                  <p className="mt-1 text-muted">{[siret && `SIRET ${siret}`, address, w.content.email].filter(Boolean).join(" · ")}</p>
                </div>
                <ActionForm action={websiteDomainAction} submit="Relier cette adresse" variant="secondary"><input type="hidden" name="id" value={w.id} /><Field label="Adresse achetée et reliée" name="domain" maxLength={100} defaultValue={w.domain ?? ""} placeholder="dupont-toiture.fr" /></ActionForm>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
