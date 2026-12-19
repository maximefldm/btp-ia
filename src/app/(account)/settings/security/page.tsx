import { requireUser } from "@/server/auth/session";
import { ActionForm } from "@/components/action-form";
import { Card, Field, PageHeader } from "@/components/ui";
import { TotpSetup } from "@/components/totp-setup";
import { changePasswordAction, deleteAccountAction } from "@/app/_actions/auth";

export const metadata = { title: "Sécurité" };

export default async function SecurityPage({ searchParams }: { searchParams: Promise<{ setup2fa?: string }> }) {
  const s = await requireUser();
  const { setup2fa } = await searchParams;
  return (
    <>
      <PageHeader title="Sécurité du compte" subtitle={s.u.email} />
      {setup2fa && !s.u.totpEnabled && (
        <p className="mb-4 rounded-lg border border-[#f3e1bf] bg-[#fdf5e8] px-3 py-2 text-sm text-warn">La double authentification est obligatoire pour les patrons et administrateurs. Activez-la pour accéder à l&apos;application.</p>
      )}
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
