import { requireUser } from "@/server/auth/session";
import { ActionForm } from "@/components/action-form";
import { Card, Field, PageHeader } from "@/components/ui";
import { createCompanyAction, logoutAction } from "@/app/_actions/auth";

export const metadata = { title: "Bienvenue" };

export default async function OnboardingPage() {
  const s = await requireUser();
  return (
    <>
      <PageHeader back={false} title={`Bienvenue ${s.u.name.split(" ")[0]}`} subtitle="Votre compte n'est rattaché à aucune entreprise. Créez la vôtre ou utilisez le lien d'invitation reçu." />
      <Card className="max-w-md">
        <ActionForm action={createCompanyAction} submit="Créer mon entreprise">
          <Field label="Nom de l'entreprise" name="companyName" required />
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="terms" value="1" required className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-brand)]" /><span>J&apos;accepte les <a href="/conditions" target="_blank" className="text-accent underline">conditions et le contrat de données</a>, au nom de l&apos;entreprise.</span></label>
        </ActionForm>
      </Card>
      <form action={logoutAction} className="mt-4"><button className="press rounded-lg border border-line bg-paper px-3.5 py-2 text-sm">Se déconnecter</button></form>
    </>
  );
}
