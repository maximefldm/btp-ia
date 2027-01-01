"use client";
import { startTransition, useActionState, useEffect, useState } from "react";
import { MailCheck } from "lucide-react";
import clsx from "clsx";
import { useGo } from "@/components/use-go";
import { clearDraft } from "@/components/signup-guide";
import { choice, field, main, SignupBrand } from "@/components/signup-brand";
import { emailCodeAction, logoutAction } from "@/app/_actions/auth";
import { isEmail } from "@/lib/signup";

/** Dernière étape du compte : le code à 6 chiffres reçu par email. */
export function SignupCode({ email, next, minutes }: { email: string; next: string; minutes: number }) {
  const [state, act, busy] = useActionState(emailCodeAction, null);
  const leaving = useGo(state);
  const waiting = busy || leaving;
  const [code, setCode] = useState("");
  const [editing, setEditing] = useState(false);
  const [address, setAddress] = useState(email);
  const [error, setError] = useState<string | null>(null);
  // Réponse du serveur déjà lue : son message disparaît dès que la personne reprend la main.
  const [read, setRead] = useState(state);
  useEffect(clearDraft, []);
  // L'adresse a été corrigée : on revient au code.
  const [shown, setShown] = useState(email);
  if (shown !== email) {
    setShown(email);
    setAddress(email);
    setEditing(false);
  }

  function clean() {
    setError(null);
    setRead(state);
  }
  function send(values: Record<string, string>) {
    if (waiting) return;
    if (!navigator.onLine) return setError("Pas de réseau. Réessayez au retour.");
    setError(null);
    const fd = new FormData();
    Object.entries({ ...values, next }).forEach(([k, v]) => fd.set(k, v));
    startTransition(() => act(fd));
  }
  function type(raw: string) {
    const v = raw.replace(/\D/g, "").slice(0, 6);
    setCode(v);
    clean();
    if (v.length === 6 && v !== code) send({ code: v });
  }
  const problem = error ?? (busy ? null : read === state ? null : state?.error);

  return (
    <>
      <SignupBrand />
      <section className="signup-step mt-8 w-full max-w-xl sm:mt-14">
        <p className="mb-3 flex items-center gap-2 text-base text-ink-2">
          <span className="tile flex size-8 shrink-0 items-center justify-center rounded-full" aria-hidden><MailCheck size={17} /></span>
          Vérification de votre adresse
        </p>
        <h1 id="question" className="text-[1.75rem] font-semibold leading-tight text-balance sm:text-4xl">{editing ? "Quelle est la bonne adresse\u00a0?" : "Quel code avez\u2011vous reçu par email\u00a0?"}</h1>

        {editing ? (
          <form noValidate className="mt-6" onSubmit={(e) => { e.preventDefault(); const v = address.trim().toLowerCase(); if (!isEmail(v)) return setError("Cette adresse semble incomplète. Exemple : vous@exemple.fr"); send({ do: "change", email: v }); setCode(""); if (v === email) setEditing(false); }}>
            <input autoFocus type="email" name="email" value={address} onChange={(e) => { setAddress(e.target.value); clean(); }} autoComplete="email" autoCapitalize="none" maxLength={200} aria-labelledby="question" aria-invalid={!!problem} className={field} />
            {problem && <p role="alert" className="mt-3 text-base text-danger">{problem}</p>}
            <div className="mt-5 flex flex-wrap gap-2.5">
              <button type="submit" disabled={waiting} className={main}>{waiting ? "Envoi…" : "Recevoir un code"}</button>
              <button type="button" onClick={() => { setEditing(false); setAddress(email); clean(); }} className={clsx(choice, "border-line-2 bg-paper")}>Annuler</button>
            </div>
          </form>
        ) : (
          <form noValidate className="mt-6" onSubmit={(e) => { e.preventDefault(); if (code.length < 6) return setError("Écrivez les 6 chiffres reçus par email"); send({ code }); }}>
            <p className="-mt-3 mb-5 text-lg text-ink-2 [overflow-wrap:anywhere]">Envoyé à <strong className="font-medium text-ink">{email}</strong>. Il est valable {minutes} minutes.</p>
            <input autoFocus name="code" value={code} onChange={(e) => type(e.target.value)} inputMode="numeric" autoComplete="one-time-code" placeholder="000000" aria-labelledby="question" aria-invalid={!!problem} className={clsx(field, "text-2xl! font-semibold tracking-[0.35em] sm:max-w-64")} />
            {problem && <p role="alert" className="mt-3 text-base text-danger">{problem}</p>}
            {!busy && !problem && read !== state && state?.ok && <p role="status" className="mt-3 text-base text-ok">{state.ok}</p>}
            <div><button type="submit" disabled={waiting} aria-busy={waiting} className={clsx(main, "mt-5")}>{waiting ? "Un instant…" : "Continuer"}</button></div>
            <p className="mt-8 text-base text-ink-2">Rien reçu ? Regardez dans les courriers indésirables.</p>
            <div className="mt-3 flex flex-wrap gap-2.5">
              <button type="button" disabled={waiting} onClick={() => { setCode(""); send({ do: "resend" }); }} className={clsx(choice, "border-line-2 bg-paper")}>Renvoyer un code</button>
              <button type="button" disabled={waiting} onClick={() => { setEditing(true); clean(); }} className={clsx(choice, "border-line-2 bg-paper")}>Changer d&apos;adresse</button>
            </div>
          </form>
        )}
        <form action={logoutAction} className="mt-6"><button type="submit" className="min-h-11! text-base text-accent">Se déconnecter</button></form>
      </section>
    </>
  );
}
