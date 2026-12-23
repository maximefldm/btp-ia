import { requireUser } from "@/server/auth/session";
import { ActionForm } from "@/components/action-form";
import { Card, Field, PageHeader } from "@/components/ui";
import { TotpSetup } from "@/components/totp-setup";
import { changePasswordAction, deleteAccountAction } from "@/app/_actions/auth";

export const metadata = { title: "Sécurité" };

export default async function SecurityPage({ searchParams }: { searchParams: Promise<{ setup2fa?: string }> }) {
  const s = await requireUser();
  const { setup2fa } = await searchParams;
  // Première connexion : une seule chose à faire, le reste de la page attendra.
  if (setup2fa && !s.u.totpEnabled)
    return (
      <div className="max-w-lg">
        <PageHeader title="Protégez votre compte" subtitle="Une minute, une seule fois. Obligatoire pour les patrons et administrateurs." />
        <Card>
          <ol className="mb-4 list-decimal space-y-1 pl-5 text-sm">
            <li>Installez une application de codes sur votre téléphone, par exemple Google Authenticator ou Microsoft Authenticator (gratuites).</li>
            <li>Appuyez sur le bouton ci-dessous et ajoutez BTP Pro dans cette application.</li>
            <li>Recopiez le code à 6 chiffres qu&apos;elle affiche.</li>
          </ol>
          <TotpSetup next="/setup" />
        </Card>
        <p className="mt-3 text-sm text-muted">Ce code vous sera demandé à chaque connexion. Même avec votre mot de passe, personne d&apos;autre ne pourra entrer.</p>
      </div>
    );
  return (
    <>
      <PageHeader title="Sécurité du compte" subtitle={s.u.email} />
      <div className="grid max-w-4xl gap-4 md:grid-cols-2">
        <Card title="Double authentification (TOTP)">{s.u.totpEnabled ? <p className="text-sm text-ok">Active.</p> : <TotpSetup />}</Card>
        <Card title="Mot de passe">
          <ActionForm action={changePasswordAction} submit="Modifier" className="space-y-2">
            <Field label="Mot de passe actuel" name="current" type="password" autoComplete="current-password" required />
            <Field label="Nouveau mot de passe" name="next" type="password" autoComplete="new-password" minLength={10} required />
          </ActionForm>
        </Card>
        <Card title="Mes données">
          <p className="mb-3 text-sm text-muted">Téléchargez toutes les données personnelles liées à votre compte (profil, entreprises, pointages, messages, conversations avec l&apos;assistant, connexions).</p>
          <a href="/api/export/me" className="press inline-block rounded-lg border border-line bg-paper px-3.5 py-2 text-sm">Télécharger mes données</a>
        </Card>
        <Card title="Supprimer mon compte">
          <ActionForm action={deleteAccountAction} submit="Supprimer définitivement" variant="danger" className="space-y-2">
            <p className="text-sm text-muted">Votre compte est anonymisé et vous perdez l&apos;accès à toutes vos entreprises. Les documents comptables des entreprises restent conservés par elles, comme la loi l&apos;impose.</p>
            <Field label="Mot de passe" name="password" type="password" autoComplete="current-password" required />
            <Field label="Tapez SUPPRIMER" name="confirm" required autoComplete="off" />
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
