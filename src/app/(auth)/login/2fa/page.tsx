import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/ui";
import { logoutAction, totpLoginAction } from "@/app/_actions/auth";
import { requireSession } from "@/server/auth/session";

export const metadata = { title: "Vérification" };

/** Réservé aux personnes qui ont activé elles-mêmes la double authentification. */
export default async function TotpPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const [{ next }] = await Promise.all([searchParams, requireSession()]);
  return (
    <>
      <h1 className="mb-2 text-3xl font-semibold leading-tight tracking-[-0.02em] text-balance">Double authentification</h1>
      <p className="mb-4 text-sm text-muted">Saisissez le code à 6 chiffres de votre application d&apos;authentification.</p>
      <ActionForm action={totpLoginAction} submit="Entrer">
        <input type="hidden" name="next" value={next ?? "/"} />
        <Field label="Code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" required autoFocus />
      </ActionForm>
      <form action={logoutAction} className="mt-4"><button className="text-sm text-muted hover:text-ink">Se déconnecter</button></form>
    </>
  );
}
