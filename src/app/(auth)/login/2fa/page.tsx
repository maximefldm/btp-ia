import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/ui";
import { logoutAction, totpLoginAction } from "@/app/_actions/auth";
import { requireSession } from "@/server/auth/session";
import { loginCodeReady } from "@/server/services/login-code";

export const metadata = { title: "Vérification" };

export default async function TotpPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const [{ next }, { u }] = await Promise.all([searchParams, requireSession()]);
  const byEmail = !u.totpEnabled && loginCodeReady();
  return (
    <>
      <h1 className="mb-1 text-lg font-semibold">{byEmail ? "Un code vous attend par email" : "Double authentification"}</h1>
      <p className="mb-4 text-sm text-muted">
        {byEmail ? <>Nouvel appareil : écrivez les 6 chiffres envoyés à <strong className="text-ink [overflow-wrap:anywhere]">{u.email}</strong>. Pensez aux courriers indésirables. Cet appareil sera ensuite reconnu.</> : "Saisissez le code à 6 chiffres de votre application d'authentification."}
      </p>
      <ActionForm action={totpLoginAction} submit="Entrer">
        <input type="hidden" name="next" value={next ?? "/"} />
        <Field label="Code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" required autoFocus />
      </ActionForm>
      {byEmail && (
        <ActionForm action={totpLoginAction} submit="Renvoyer un code" variant="secondary" className="mt-3">
          <input type="hidden" name="do" value="send" />
        </ActionForm>
      )}
      <form action={logoutAction} className="mt-4"><button className="text-sm text-muted hover:text-ink">Se déconnecter</button></form>
    </>
  );
}
