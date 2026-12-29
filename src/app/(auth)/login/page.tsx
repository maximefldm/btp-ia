import Link from "@/components/link";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/ui";
import { loginAction } from "@/app/_actions/auth";
import { nativeApp } from "@/server/lib/native";
import { OfflineReset } from "@/components/offline-boot";

export const metadata = { title: "Connexion" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  return (
    <>
      <OfflineReset />
      <h1 className="mb-4 text-lg font-semibold">Connexion</h1>
      <ActionForm action={loginAction} submit="Se connecter" className="space-y-3">
        <input type="hidden" name="next" value={next ?? "/"} />
        <Field label="Email" name="email" type="email" autoComplete="email" required />
        <Field label="Mot de passe" name="password" type="password" autoComplete="current-password" required />
      </ActionForm>
      {(await nativeApp()) ? (
        <p className="mt-5 text-sm text-muted">Cette application s&apos;utilise avec le compte que votre entreprise vous a donné. <Link href="/assistance" className="text-accent">Assistance</Link> · <Link href="/confidentialite" className="text-accent">Confidentialité</Link></p>
      ) : (
        <p className="mt-5 text-sm text-muted">
          Pas encore de compte ? <Link href="/signup" className="text-accent">Créer mon entreprise</Link>
        </p>
      )}
    </>
  );
}
