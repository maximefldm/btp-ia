import Link from "@/components/link";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/ui";
import { loginAction } from "@/app/_actions/auth";
import { nativeApp } from "@/server/lib/native";
import { OfflineReset } from "@/components/offline-boot";

export const metadata = { title: "Connexion" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; email?: string }> }) {
  const { next, email } = await searchParams;
  return (
    <>
      <OfflineReset />
      <h1 className="mb-4 text-lg font-semibold">Connexion</h1>
      <ActionForm action={loginAction} submit="Se connecter" className="space-y-3">
        <input type="hidden" name="next" value={next ?? "/"} />
        <Field label="Email" name="email" type="email" autoComplete="email" defaultValue={email?.slice(0, 200)} required />
        <Field label="Mot de passe" name="password" type="password" autoComplete="current-password" required />
      </ActionForm>
      <p className="mt-4 text-sm"><Link href="/login/oubli" className="inline-block py-1 text-accent">Mot de passe oublié ?</Link></p>
      {(await nativeApp()) ? (
        <p className="mt-3 text-sm text-muted">Pas encore de compte ? <Link href="/signup?nouveau=1" className="text-accent">Créer mon compte</Link> · <Link href="/assistance" className="text-accent">Assistance</Link> · <Link href="/mentions-legales" className="text-accent">Mentions légales</Link> · <Link href="/confidentialite" className="text-accent">Confidentialité</Link></p>
      ) : (
        <p className="mt-3 text-sm text-muted">
          Pas encore de compte ? <Link href="/signup?nouveau=1" className="text-accent">Créer mon compte</Link>
        </p>
      )}
    </>
  );
}
