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
        </ActionForm>
      </Card>
      <form action={logoutAction} className="mt-4"><button className="press rounded-lg border border-line bg-paper px-3.5 py-2 text-sm">Se déconnecter</button></form>
    </>
  );
}
