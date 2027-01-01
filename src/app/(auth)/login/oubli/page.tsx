import Link from "@/components/link";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/ui";
import { forgotPasswordAction } from "@/app/_actions/auth";
import { contactEmail } from "@/server/services/contact-email";
import { currentReset, RESET_MINUTES, resetReady } from "@/server/services/password-reset";

export const metadata = { title: "Mot de passe oublié" };

export default async function ForgotPage() {
  const ready = resetReady();
  const ask = ready ? await currentReset() : null;
  const contact = ready ? null : await contactEmail();
  return (
    <>
      <h1 className="mb-2 text-3xl font-semibold leading-tight tracking-[-0.02em] text-balance">{ask ? "Nouveau mot de passe" : "Mot de passe oublié"}</h1>
      {!ready ? (
        <p className="text-sm">
          L&apos;envoi des codes par email n&apos;est pas encore en service : le mot de passe ne peut pas être changé depuis cette page pour le moment.
          {contact && <> Écrivez-nous à <a href={`mailto:${contact}`} className="text-accent [overflow-wrap:anywhere]">{contact}</a>, avec l&apos;adresse de votre compte.</>}
        </p>
      ) : ask ? (
        <>
          <p className="mb-4 text-sm text-muted">Si <strong className="font-medium text-ink [overflow-wrap:anywhere]">{ask.email}</strong> a un compte, un code vient d&apos;y être envoyé. Il est valable {RESET_MINUTES} minutes. Regardez aussi dans les courriers indésirables.</p>
          <ActionForm key="code" action={forgotPasswordAction} submit="Changer et me connecter" className="space-y-3">
            {/* Pour que le téléphone enregistre le nouveau mot de passe avec la bonne adresse. */}
            <input type="email" name="username" autoComplete="username" value={ask.email} readOnly hidden />
            <Field label="Code à 6 chiffres" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={9} autoFocus required />
            <Field label="Nouveau mot de passe" name="password" type="password" autoComplete="new-password" minLength={10} hint="10 caractères minimum. Vos appareils seront tous déconnectés." required />
          </ActionForm>
          <div className="mt-4 flex flex-wrap items-start gap-x-3 border-t border-line pt-2">
            <ActionForm key="resend" action={forgotPasswordAction} submit="Renvoyer un code" variant="secondary">
              <input type="hidden" name="do" value="send" /><input type="hidden" name="email" value={ask.email} />
            </ActionForm>
            <ActionForm key="other" action={forgotPasswordAction} submit="Changer d'adresse" variant="secondary">
              <input type="hidden" name="do" value="other" />
            </ActionForm>
          </div>
        </>
      ) : (
        <>
          <p className="mb-4 text-sm text-muted">Écrivez l&apos;adresse de votre compte. Vous recevrez un code pour choisir un nouveau mot de passe.</p>
          <ActionForm key="email" action={forgotPasswordAction} submit="Recevoir un code">
            <input type="hidden" name="do" value="send" />
            <Field label="Email" name="email" type="email" autoComplete="email" maxLength={200} autoFocus required />
          </ActionForm>
        </>
      )}
      <p className="mt-5 text-sm"><Link href="/login" className="inline-block py-1 text-accent">Retour à la connexion</Link></p>
    </>
  );
}
