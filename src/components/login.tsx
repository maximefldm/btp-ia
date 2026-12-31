"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { ArrowRight, Eye, EyeOff, Pencil, ScanFace } from "lucide-react";
import clsx from "clsx";
import Link from "@/components/link";
import { loginAction } from "@/app/_actions/auth";
import { choice, field, main } from "@/components/signup-brand";
import { useGo } from "@/components/use-go";
import { fresh } from "@/lib/fresh";
import { isEmail } from "@/lib/signup";
import { quickAdd, quickLabel, quickLogin, quickReady } from "@/lib/passkey";

const login = fresh(loginAction);
const LATER = "btp-quick-later";
const said = (k: string) => { try { return !!localStorage.getItem(k); } catch { return false; } };
const title = "text-[1.9rem] font-semibold leading-[1.12] tracking-[-0.02em] text-balance outline-none [overflow-wrap:anywhere] sm:text-4xl";

/**
 * L'assistant demande l'email, puis le mot de passe. Les deux champs restent dans le même formulaire dès le départ :
 * le trousseau du téléphone les remplit ensemble, et la personne entre en un geste.
 */
export function Login({ next, email: given, quick, toward }: { next: string; email: string; quick: string | null; toward: string | null }) {
  const [state, send, sending] = useActionState(login, null);
  const [email, setEmail] = useState(given);
  const [password, setPassword] = useState("");
  const [step, setStep] = useState<"rapide" | "email" | "motdepasse">(quick ? "rapide" : given ? "motdepasse" : "email");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [label, setLabel] = useState("Face ID");
  const [ready, setReady] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [go, setGo] = useState<string | null>(null);
  const pwd = useRef<HTMLInputElement>(null), mail = useRef<HTMLInputElement>(null), moved = useRef(false);

  useEffect(() => {
    let on = true;
    void quickReady().then((r) => { if (on) { setLabel(quickLabel()); setReady(r); } });
    return () => { on = false; };
  }, []);
  useEffect(() => {
    if (moved.current) (step === "motdepasse" ? pwd : mail).current?.focus();
  }, [step]);

  // Mot de passe accepté : l'entrée rapide est proposée une fois, sur les appareils qui savent le faire.
  const offer = !!state?.go && !!state.offer && ready === true && !go && !said(LATER);
  const leaving = useGo(go ? { go } : state?.go && !offer && (ready !== null || !state.offer) ? state : null);
  const wait = sending || busy || leaving || (!!state?.go && !offer);

  function to(s: typeof step) {
    moved.current = true;
    setError(null);
    setStep(s);
  }
  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    setError(null);
    const stop = (text: string | null) => { e.preventDefault(); setError(text); };
    // Le trousseau remplit parfois sans prévenir React : la page fait foi.
    const m = (mail.current?.value ?? email).trim(), p = pwd.current?.value ?? "";
    setEmail(m);
    if (wait) return stop(null);
    if (!isEmail(m.toLowerCase())) { if (step !== "email") to("email"); return stop("Cette adresse semble incomplète. Exemple : vous@exemple.fr"); }
    if (!p) { if (step === "email") { to("motdepasse"); return stop(null); } return stop("Écrivez votre mot de passe."); }
    if (!navigator.onLine) return stop("Pas de réseau. Réessayez au retour.");
  }
  async function enter() {
    setBusy(true);
    setError(null);
    const r = await quickLogin(next).catch(() => ({ error: "Ça n'a pas marché. Entrez avec votre mot de passe." }));
    if ("go" in r) return setGo(r.go);
    setBusy(false);
    setError(r.error);
  }
  async function add() {
    setBusy(true);
    setError(null);
    const err = await quickAdd().catch(() => "Cet appareil n'a pas pu l'activer. Votre mot de passe marche toujours.");
    if (!err) return setGo(state!.go!);
    setBusy(false);
    setError(err);
  }
  function later() {
    try { localStorage.setItem(LATER, "1"); } catch {}
    setGo(state!.go!);
  }

  if (offer || (go && state?.offer))
    return (
      <section className="signup-step">
        <h1 className={title}>La prochaine fois, entrez en un geste.</h1>
        <p className="mt-3 text-lg text-ink-2">J&apos;ouvre avec {label}, sans mot de passe. Votre visage et votre empreinte restent dans l&apos;appareil : je ne les reçois jamais.</p>
        <Problem text={error} />
        <div className="mt-6 grid gap-2.5">
          <button type="button" onClick={add} disabled={busy || !!go} className={clsx(main, "sm:w-full")}><ScanFace size={22} aria-hidden />{go ? "J'ouvre…" : "Activer"}</button>
          <button type="button" onClick={later} disabled={busy || !!go} className={clsx(choice, "flex items-center justify-center border-line-2 bg-paper text-lg")}>Plus tard</button>
        </div>
      </section>
    );

  const problem = error ?? (sending || state?.go ? null : state?.error);
  const typing = step === "motdepasse";
  return (
    <section>
      <h1 className={title}>{typing ? "Et votre mot de passe\u00a0?" : `Content de vous revoir${step === "rapide" && quick !== "vous" ? `, ${quick}` : ""}.`}</h1>
      {!typing && <p className="mt-3 text-lg text-ink-2">{toward ?? (step === "rapide" ? "Tout est là où vous l'avez laissé." : "Quelle est votre adresse email\u00a0?")}</p>}

      {step === "rapide" ? (
        <div className="signup-step mt-6 grid gap-2.5">
          {ready !== false && <button type="button" onClick={enter} disabled={wait} aria-busy={wait} className={clsx(main, "sm:w-full")}><ScanFace size={22} aria-hidden />{wait ? "J'ouvre…" : `Entrer avec ${label}`}</button>}
          <button type="button" onClick={() => to("email")} disabled={wait} className={clsx(choice, "flex items-center justify-center border-line-2 bg-paper text-lg")}>Avec mon mot de passe</button>
          <Problem text={problem} />
        </div>
      ) : (
        <form action={send} onSubmit={onSubmit} noValidate className="mt-6">
          <input type="hidden" name="next" value={next} />
          {typing && (
            <button type="button" onClick={() => to("email")} aria-label={`Changer d'adresse : ${email}`} className="press mb-3 flex min-h-11 max-w-full items-center gap-2 rounded-full border border-line-2 bg-paper px-4 text-base">
              <span className="truncate">{email}</span><Pencil size={15} className="shrink-0 text-muted" aria-hidden />
            </button>
          )}
          <div className={clsx(typing && "sr-only")}>
            <input ref={mail} name="email" type="email" value={email} onChange={(e) => { setEmail(e.target.value); setError(null); }} placeholder="vous@exemple.fr" aria-label="Email" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={200} enterKeyHint="next" tabIndex={typing ? -1 : undefined} aria-hidden={typing || undefined} className={field} />
          </div>
          <div className={typing ? "signup-step relative" : "sr-only"}>
            <input ref={pwd} name="password" type={show ? "text" : "password"} value={password} onChange={(e) => { setPassword(e.target.value); setError(null); }} aria-label="Mot de passe" autoComplete="current-password" autoCapitalize="none" maxLength={200} enterKeyHint="go" tabIndex={typing ? undefined : -1} aria-hidden={!typing || undefined} className={clsx(field, "pr-14")} />
            {typing && (
              <button type="button" onClick={() => setShow(!show)} aria-label={show ? "Cacher" : "Voir ce que je tape"} className="press absolute right-1.5 top-1.5 flex size-11 items-center justify-center rounded-lg text-ink-2 hover:bg-soft">
                {show ? <EyeOff size={22} /> : <Eye size={22} />}
              </button>
            )}
          </div>
          <Problem text={problem} />
          <button type="submit" disabled={wait} aria-busy={wait} className={clsx(main, "mt-4 sm:w-full")}>{wait ? "J'ouvre…" : typing ? "Se connecter" : <>Continuer <ArrowRight size={20} aria-hidden /></>}</button>
          {typing && <Link href="/login/oubli" className="mt-3 inline-flex min-h-11 items-center text-base text-accent">Mot de passe oublié ?</Link>}
        </form>
      )}
    </section>
  );
}

const Problem = ({ text }: { text?: string | null }) => (text ? <p role="alert" className="mt-3 text-base text-danger">{text}</p> : null);
