import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/ui";
import { totpLoginAction } from "@/app/_actions/auth";

export const metadata = { title: "Vérification" };

export default async function TotpPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  return (
    <>
      <h1 className="mb-1 text-lg font-semibold">Double authentification</h1>
      <p className="mb-4 text-sm text-muted">Saisissez le code à 6 chiffres de votre application d&apos;authentification.</p>
      <ActionForm action={totpLoginAction} submit="Vérifier">
        <input type="hidden" name="next" value={next ?? "/"} />
        <Field label="Code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" required autoFocus />
      </ActionForm>
    </>
  );
}
