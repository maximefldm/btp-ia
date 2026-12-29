import Link from "@/components/link";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/ui";
import { redirect } from "next/navigation";
import { nativeApp } from "@/server/lib/native";
import { signupAction } from "@/app/_actions/auth";

export const metadata = { title: "Créer mon entreprise" };

export default async function SignupPage() {
  // Magasins : l'abonnement se souscrit hors de l'application, qui ouvre seulement les comptes existants.
  if (await nativeApp()) redirect("/login");
  return (
    <>
      <h1 className="mb-1 text-lg font-semibold">Créer mon entreprise</h1>
      <p className="mb-4 text-sm text-muted">Le reste se configure ensuite avec l&apos;assistant, à votre rythme.</p>
      <ActionForm action={signupAction} submit="Créer le compte" className="space-y-3">
        <Field label="Votre nom" name="name" autoComplete="name" required />
        <Field label="Nom de l'entreprise" name="companyName" required />
        <Field label="Email" name="email" type="email" autoComplete="email" required />
        <Field label="Mot de passe" name="password" type="password" autoComplete="new-password" minLength={10} hint="10 caractères minimum" required />
      </ActionForm>
      <p className="mt-5 text-sm text-muted">
        Déjà inscrit ? <Link href="/login" className="text-accent">Se connecter</Link>
      </p>
    </>
  );
}
