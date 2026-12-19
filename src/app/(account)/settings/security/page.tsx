import { requireUser } from "@/server/auth/session";
import { ActionForm } from "@/components/action-form";
import { Card, Field, PageHeader } from "@/components/ui";
import { TotpSetup } from "@/components/totp-setup";
import { changePasswordAction } from "@/app/_actions/auth";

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
      </div>
    </>
  );
}
