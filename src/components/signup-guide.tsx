"use client";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Building2, Check, Eye, EyeOff, Pencil, Sparkles } from "lucide-react";
import clsx from "clsx";
import Link from "@/components/link";
import { VoiceButton } from "@/components/voice-button";
import { useGo } from "@/components/use-go";
import { findCompanyAction, signupAction } from "@/app/_actions/auth";
import { fresh } from "@/lib/fresh";
import { cleanCompany, cleanName, isEmail, SIGNUP_TRADES, TEAM_SIZES, tradeOfNaf, type FoundCompany } from "@/lib/signup";

// Réponses déjà gardées sur l'appareil : après une mise en ligne, seul le mot de passe est à retaper.
const signup = fresh(signupAction);

/** Une question par écran, dans cet ordre. Les plus faciles d'abord, le mot de passe en dernier. */
const STEPS = ["compte", "nom", "entreprise", "metiers", "equipe", "email", "motdepasse"] as const;
type Step = (typeof STEPS)[number];
const TOTAL = STEPS.length - 1;
interface Answers { name: string; company: string; siret: string; address: string; trades: string[]; size: string; email: string }
const EMPTY: Answers = { name: "", company: "", siret: "", address: "", trades: [], size: "", email: "" };

/** Réponses gardées sur l'appareil 7 jours, jamais le mot de passe : on reprend où on s'était arrêté. */
const DRAFT = "btp-signup";
function readDraft(): { step: Step; answers: Answers } | null {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT) ?? "null");
    if (!d || Date.now() - d.at > 7 * 86_400_000 || !STEPS.includes(d.step) || typeof d.answers?.name !== "string") return null;
    return { step: d.step, answers: { ...EMPTY, ...d.answers } };
  } catch {
    return null;
  }
}
function writeDraft(step: Step, answers: Answers) {
  try {
    localStorage.setItem(DRAFT, JSON.stringify({ at: Date.now(), step, answers }));
  } catch {}
}
export function clearDraft() {
  try {
    localStorage.removeItem(DRAFT);
  } catch {}
}

export function SignupBrand({ onBack }: { onBack?: () => void }) {
  return (
    <div className="flex h-11 items-center gap-2.5">
      {onBack && (
        <button type="button" onClick={onBack} aria-label="Question précédente" className="press -ml-2.5 flex size-11 items-center justify-center rounded-full text-ink-2 hover:bg-soft">
          <ArrowLeft size={22} />
        </button>
      )}
      <span className="flex size-9 items-center justify-center rounded-[10px] text-xs font-bold brand-fill" aria-hidden>BTP</span>
      <span className="font-semibold">BTP IA</span>
    </div>
  );
}

export const field = "min-h-14! w-full rounded-[14px] border border-line-2 bg-paper px-4 text-lg placeholder:text-muted focus:border-accent focus:ring-2 focus:ring-accent-soft";
export const main = "press flex min-h-14! w-full items-center justify-center gap-2 rounded-[14px] px-5 text-lg font-semibold brand-fill disabled:opacity-50 sm:w-auto sm:min-w-52";
export const choice = "press min-h-14! rounded-[14px] border px-4 text-left text-base font-medium";

export function SignupGuide({ fresh, native }: { fresh: boolean; native: boolean }) {
  const [step, setStep] = useState<Step>(fresh ? "nom" : "compte");
  const [a, setA] = useState<Answers>(EMPTY);
  const [resume, setResume] = useState<Step | null>(null);
  const [invited, setInvited] = useState(false);
  const [password, setPassword] = useState("");
  const [tried, setTried] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Retour sur une réponse déjà donnée : on revient ensuite à la question en cours.
  const [backTo, setBackTo] = useState<Step | null>(null);
  const [state, create, creating] = useActionState(signup, null);
  const leaving = useGo(state);
  const sending = creating || leaving;
  const title = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  const live = useRef({ a, step });
  useEffect(() => {
    live.current = { a, step };
  });

  // Réponses laissées en route, puis bouton « retour » du téléphone : il recule d'une question au lieu de quitter la page.
  useEffect(() => {
    const t = setTimeout(() => {
      const d = readDraft();
      if (d?.answers.name) {
        setA(d.answers);
        setStep("compte");
        setResume(d.step);
      }
    }, 0);
    const pop = () => {
      const s = (window.location.hash.slice(1) || (fresh ? "nom" : "compte")) as Step;
      if (!STEPS.includes(s)) return;
      // « Avancer » après un rechargement : jamais au-delà des réponses données.
      const { a: now } = live.current;
      const ok = STEPS.indexOf(s) <= 1 || (now.name && (STEPS.indexOf(s) <= 2 || now.company) && (s !== "motdepasse" || now.email));
      setError(null);
      setBackTo(null);
      setStep(ok ? s : fresh ? "nom" : "compte");
    };
    window.addEventListener("popstate", pop);
    return () => {
      clearTimeout(t);
      window.removeEventListener("popstate", pop);
    };
  }, [fresh]);

  // Questions sans champ de saisie : le lecteur d'écran lit la nouvelle question.
  useEffect(() => {
    if (moved.current && ["compte", "metiers", "equipe"].includes(step)) title.current?.focus();
  }, [step]);

  function go(to: Step, answers = a) {
    moved.current = true;
    setError(null);
    setStep(to);
    if (to !== "compte") writeDraft(to, answers);
    if (window.location.hash !== `#${to}`) window.history.pushState(null, "", `#${to}`);
    window.scrollTo(0, 0);
  }
  /** Enregistre la réponse et passe à la question suivante. */
  function answer(patch: Partial<Answers>) {
    const next = { ...a, ...patch };
    setA(next);
    const to = backTo ?? STEPS[STEPS.indexOf(step) + 1];
    setBackTo(null);
    go(to, next);
  }
  function edit(to: Step) {
    setBackTo(backTo ?? step);
    go(to);
  }
  function submit() {
    if (password.length < 10) return setError("Il faut au moins 10 caractères.");
    if (!navigator.onLine) return setError("Pas de réseau. Vos réponses sont gardées, réessayez au retour.");
    setError(null);
    setTried(a.email);
    const fd = new FormData();
    fd.set("name", a.name);
    fd.set("companyName", a.company);
    fd.set("siret", a.siret);
    fd.set("address", a.address);
    fd.set("teamSize", a.size);
    a.trades.forEach((t) => fd.append("trades", t));
    fd.set("email", a.email);
    fd.set("password", password);
    startTransition(() => create(fd));
  }

  const first = a.name.split(" ")[0];
  const n = STEPS.indexOf(step);
  // Le refus du serveur ne vaut que pour l'adresse envoyée.
  const refused = !sending && tried === a.email ? state?.error : null;
  const taken = refused?.startsWith("Un compte existe déjà");
  const problem = error ?? refused;
  const given = (
    [
      ["nom", "Votre nom", a.name],
      ["entreprise", "Entreprise", a.company],
      ["metiers", "Métiers", a.trades.join(", ")],
      ["equipe", "Taille", a.size],
      ["email", "Email", a.email],
    ] as [Step, string, string][]
  ).filter(([k, , v]) => v && k !== step);

  return (
    <>
      <SignupBrand onBack={n > (fresh ? 1 : 0) ? () => (window.location.hash ? window.history.back() : go(STEPS[n - 1])) : undefined} />
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-track" role="progressbar" aria-label="Avancement" aria-valuemin={0} aria-valuemax={TOTAL} aria-valuenow={n}>
        <div className="h-full rounded-full bg-brand transition-[width] duration-300 ease-out" style={{ width: `${(n / TOTAL) * 100}%` }} />
      </div>

      <div className="mt-8 grid gap-10 sm:mt-14 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-16">
        <section key={step} className="signup-step w-full max-w-xl">
          <p className="mb-3 flex items-center gap-2 text-base text-ink-2">
            <span className="tile flex size-8 shrink-0 items-center justify-center rounded-full" aria-hidden><Sparkles size={17} /></span>
            {n ? `Question ${n} sur ${TOTAL}` : resume ? "Votre assistant BTP IA" : "Bonjour, je suis votre assistant BTP IA."}
          </p>
          <h1 ref={title} id="question" tabIndex={-1} className="text-[1.75rem] font-semibold leading-tight text-balance outline-none [overflow-wrap:anywhere] sm:text-4xl">
            {step === "compte" && (resume ? `Bon retour, ${first}.` : "Vous avez déjà un compte\u00a0?")}
            {step === "nom" && "Comment vous appelez-vous\u00a0?"}
            {step === "entreprise" && `Merci ${first}. Quel est le nom de votre entreprise\u00a0?`}
            {step === "metiers" && "Quels travaux faites-vous\u00a0?"}
            {step === "equipe" && "Quelle est la taille de votre entreprise\u00a0?"}
            {step === "email" && "Quelle est votre adresse email\u00a0?"}
            {step === "motdepasse" && `Presque fini, ${first}. Quel mot de passe voulez-vous\u00a0?`}
          </h1>

          <div className="mt-6">
            {step === "compte" && resume && (
              <>
                <p className="-mt-3 mb-5 text-lg text-ink-2">Vos réponses sont gardées. On reprend ?</p>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <button type="button" onClick={() => go(resume)} className={clsx(main, "sm:w-full")}>Continuer</button>
                  <button type="button" onClick={() => { clearDraft(); setA(EMPTY); setResume(null); go("nom", EMPTY); }} className={clsx(choice, "flex items-center justify-center border-line-2 bg-paper")}>Recommencer</button>
                </div>
                <Link href="/login" className="mt-5 inline-flex min-h-11 items-center text-base text-accent">J&apos;ai déjà un compte</Link>
              </>
            )}
            {step === "compte" && !resume && (
              <>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <button type="button" onClick={() => go("nom")} className={clsx(main, "sm:w-full")}>Non, on le crée</button>
                  <Link href="/login" className={clsx(choice, "flex items-center justify-center border-line-2 bg-paper text-lg")}>Oui, je me connecte</Link>
                </div>
                <button type="button" onClick={() => setInvited(!invited)} aria-expanded={invited} className="mt-5 min-h-11! text-left text-base text-accent">Mon entreprise utilise déjà BTP IA</button>
                {invited && (
                  <form className="mt-1 max-w-md" onSubmit={(e) => { e.preventDefault(); const c = String(new FormData(e.currentTarget).get("code")).replace(/[^a-z0-9]/gi, ""); if (c.length !== 10) return setError("Le code a 10 signes, par exemple K7QMR-4TXPB."); window.location.assign(`/invite/${c}`); }}>
                    <p className="mb-2 text-base text-ink-2">Votre patron vous a donné un code ? Tapez-le ici. S&apos;il vous a envoyé un lien, ouvrez-le simplement.</p>
                    <input name="code" autoFocus aria-label="Code d'invitation" placeholder="Code à 10 signes" autoComplete="off" autoCapitalize="characters" maxLength={14} onChange={() => setError(null)} className={clsx(field, "uppercase tracking-widest placeholder:normal-case placeholder:tracking-normal")} />
                    <Problem text={error} />
                    <Next label="Rejoindre mon entreprise" />
                  </form>
                )}
              </>
            )}
            {step === "nom" && (
              <TextAnswer key="nom" initial={a.name} name="name" placeholder="Prénom et nom" autoComplete="name" autoCapitalize="words" maxLength={120} voice clean={cleanName} check={(v) => (v.length < 2 ? "Écrivez votre prénom, ou dictez-le." : null)} onAnswer={(name) => answer({ name })} />
            )}
            {step === "entreprise" && <CompanyAnswer initial={a} onAnswer={answer} />}
            {step === "metiers" && <TradesAnswer initial={a.trades} onAnswer={(trades) => answer({ trades })} />}
            {step === "equipe" && (
              <div className="grid grid-cols-2 gap-2.5">
                {TEAM_SIZES.map((s) => (
                  <button key={s} type="button" onClick={() => answer({ size: s })} aria-pressed={a.size === s} className={clsx(choice, a.size === s ? "border-accent bg-accent-soft" : "border-line-2 bg-paper hover:border-accent")}>{s}</button>
                ))}
                <button type="button" onClick={() => answer({ size: "" })} className="press min-h-14! rounded-[14px] px-4 text-left text-base text-ink-2 hover:bg-soft">Passer</button>
              </div>
            )}
            {step === "email" && (
              <TextAnswer key="email" initial={a.email} name="email" type="email" placeholder="vous@exemple.fr" autoComplete="email" autoCapitalize="none" maxLength={200} hint="Elle vous servira à vous connecter." clean={(v) => v.trim().toLowerCase()} check={(v) => (isEmail(v) ? null : "Cette adresse semble incomplète. Exemple : vous@exemple.fr")} onAnswer={(email) => answer({ email })} />
            )}
            {step === "motdepasse" && (
              <form onSubmit={(e) => { e.preventDefault(); if (!sending) submit(); }}>
                {/* Pour que le téléphone propose d'enregistrer l'email avec le mot de passe. */}
                <input type="email" name="email" value={a.email} readOnly autoComplete="username" tabIndex={-1} aria-hidden className="sr-only" />
                <div className="relative">
                  <input autoFocus type={show ? "text" : "password"} name="password" value={password} onChange={(e) => { setPassword(e.target.value); setError(null); }} autoComplete="new-password" autoCapitalize="none" maxLength={200} aria-labelledby="question" aria-describedby="help" className={clsx(field, "pr-14")} />
                  <button type="button" onClick={() => setShow(!show)} aria-label={show ? "Cacher le mot de passe" : "Voir le mot de passe"} className="press absolute right-1.5 top-1.5 flex size-11 items-center justify-center rounded-lg text-ink-2 hover:bg-soft">
                    {show ? <EyeOff size={22} /> : <Eye size={22} />}
                  </button>
                </div>
                <p id="help" className={clsx("mt-2 flex items-center gap-1.5 text-base", password.length >= 10 ? "text-ok" : "text-ink-2")}>{password.length >= 10 && <Check size={18} aria-hidden />}10 caractères au minimum</p>
                <Problem text={problem} />
                {taken && (
                  <div className="mt-3 flex flex-wrap gap-2.5">
                    <Link href={`/login?email=${encodeURIComponent(a.email)}`} className={clsx(choice, "flex items-center border-line-2 bg-paper")}>Me connecter</Link>
                    <button type="button" onClick={() => edit("email")} className={clsx(choice, "border-line-2 bg-paper")}>Changer d&apos;adresse</button>
                  </div>
                )}
                <button type="submit" disabled={sending} aria-busy={sending} className={clsx(main, "mt-5")}>{sending ? "Création du compte…" : "Créer mon compte"}</button>
                {!native && <p className="mt-4 text-sm font-medium">30 jours gratuits, toutes les fonctions, sans carte bancaire.</p>}
                {/* Règle 3.1.3(c) d'Apple : l'application ne s'adresse qu'à des entreprises. */}
                <p className={clsx("text-sm text-muted", native ? "mt-4" : "mt-1")}>{native && "BTP IA est réservé aux professionnels : ce compte est créé au nom de votre entreprise. "}Vos données restent à vous. <Link href="/confidentialite" target="_blank" className="text-accent">Confidentialité</Link></p>
              </form>
            )}
          </div>
        </section>

        {n > 0 && given.length > 0 && (
          <aside aria-label="Votre compte" className="w-full max-w-xl self-start border-t border-line pt-4 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-1">
            <h2 className="text-sm font-medium text-muted">Votre compte se remplit</h2>
            <ul className="mt-1.5">
              {given.map(([k, label, v]) => (
                <li key={k}>
                  <button type="button" disabled={sending} onClick={() => edit(k)} aria-label={`Modifier : ${label}, ${v}`} className="press flex min-h-12! w-full items-center gap-3 rounded-lg text-left">
                    <Check size={18} className="shrink-0 text-ok" aria-hidden />
                    <span className="line-clamp-2 min-w-0 flex-1 text-base font-medium [overflow-wrap:anywhere]">{v}</span>
                    <Pencil size={16} className="shrink-0 text-muted" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          </aside>
        )}
      </div>
    </>
  );
}

const Problem = ({ text }: { text?: string | null }) => (text ? <p role="alert" className="mt-3 text-base text-danger">{text}</p> : null);
const Next = ({ label = "Continuer" }: { label?: string }) => <button type="submit" className={clsx(main, "mt-5")}>{label} <ArrowRight size={20} aria-hidden /></button>;

function TextAnswer({ initial, clean, check, onAnswer, voice, hint, ...input }: { initial: string; clean: (v: string) => string; check: (v: string) => string | null; onAnswer: (v: string) => void; voice?: boolean; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  const [v, setV] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); const c = clean(v); const err = check(c); if (err) setError(err); else onAnswer(c); }}>
      <div className="relative">
        <input {...input} autoFocus value={v} onChange={(e) => { setV(e.target.value); setError(null); }} aria-labelledby="question" aria-invalid={!!error} enterKeyHint="next" className={clsx(field, voice && "pr-14")} />
        {voice && <span className="absolute right-1.5 top-1.5"><VoiceButton large onText={(t) => { setV(clean(t)); setError(null); }} /></span>}
      </div>
      {hint && <p className="mt-2 text-base text-ink-2">{hint}</p>}
      <Problem text={error} />
      <Next />
    </form>
  );
}

/** Le nom tapé est cherché dans l'annuaire public : SIRET, adresse et métier se remplissent seuls. Rien trouvé : le nom suffit. */
function CompanyAnswer({ initial, onAnswer }: { initial: Answers; onAnswer: (p: Partial<Answers>) => void }) {
  const [v, setV] = useState(initial.company);
  const [found, setFound] = useState<FoundCompany[]>([]);
  const [error, setError] = useState<string | null>(null);
  const q = v.trim();
  const settled = q === initial.company;
  useEffect(() => {
    let on = true;
    const t = setTimeout(async () => {
      const r = q.length >= 3 && !settled ? await findCompanyAction(q).catch(() => []) : [];
      if (on) setFound(r);
    }, 350);
    return () => {
      on = false;
      clearTimeout(t);
    };
  }, [q, settled]);
  function pick(c: FoundCompany) {
    const trade = tradeOfNaf(c.naf);
    onAnswer({ company: c.name, siret: c.siret, address: c.address, ...(trade && !initial.trades.length ? { trades: [trade] } : {}) });
  }
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const name = cleanCompany(v);
        if (name.length < 2) return setError("Écrivez le nom de votre entreprise. Vous pourrez le changer plus tard.");
        onAnswer(name === initial.company ? {} : { company: name, siret: "", address: "" });
      }}
    >
      <div className="relative">
        <input autoFocus name="organization" value={v} onChange={(e) => { setV(e.target.value); setError(null); }} placeholder="Nom ou SIRET" autoComplete="organization" autoCapitalize="words" maxLength={200} enterKeyHint="next" aria-labelledby="question" aria-invalid={!!error} className={clsx(field, "pr-14")} />
        <span className="absolute right-1.5 top-1.5"><VoiceButton large onText={(t) => { setV(cleanCompany(t)); setError(null); }} /></span>
      </div>
      <Problem text={error} />
      <p role="status" className="sr-only">{found.length ? `${found.length} entreprises trouvées` : ""}</p>
      {found.length > 0 && (
        <div className="mt-4">
          <p className="mb-2 text-base text-ink-2">C&apos;est l&apos;une d&apos;elles ? Je remplis le SIRET et l&apos;adresse pour vous.</p>
          <ul className="space-y-2">
            {found.map((c) => (
              <li key={c.siret}>
                <button type="button" onClick={() => pick(c)} className="press flex min-h-14! w-full items-center gap-3 rounded-[14px] border border-line-2 bg-paper px-4 py-2 text-left hover:border-accent">
                  <Building2 size={20} className="shrink-0 text-accent" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-base font-medium">{c.name}</span>
                    <span className="block truncate text-sm text-muted">{c.address || c.city}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Next label={found.length ? "Non, garder ce nom" : "Continuer"} />
    </form>
  );
}

function TradesAnswer({ initial, onAnswer }: { initial: string[]; onAnswer: (t: string[]) => void }) {
  const [on, setOn] = useState(initial.filter((t) => SIGNUP_TRADES.includes(t)));
  const [other, setOther] = useState(initial.filter((t) => !SIGNUP_TRADES.includes(t)).join(", "));
  const all = [...on, ...other.split(/[,;]/).map((t) => t.trim().slice(0, 60)).filter(Boolean).slice(0, 10)];
  return (
    <form onSubmit={(e) => { e.preventDefault(); onAnswer([...new Set(all)]); }}>
      <p className="-mt-3 mb-4 text-lg text-ink-2">Plusieurs choix possibles.</p>
      <div className="flex flex-wrap gap-2" role="group" aria-labelledby="question">
        {SIGNUP_TRADES.map((t) => {
          const yes = on.includes(t);
          return (
            <button key={t} type="button" aria-pressed={yes} onClick={() => setOn(yes ? on.filter((x) => x !== t) : [...on, t])} className={clsx("press flex min-h-12! items-center gap-1.5 rounded-full border px-4 text-base font-medium", yes ? "border-accent bg-accent-soft" : "border-line-2 bg-paper hover:border-accent")}>
              {yes && <Check size={16} className="text-accent" aria-hidden />}{t}
            </button>
          );
        })}
      </div>
      <input value={other} onChange={(e) => setOther(e.target.value)} name="other" placeholder="Autre métier" aria-label="Autre métier" maxLength={200} className={clsx(field, "mt-3")} />
      <Next label={all.length ? "Continuer" : "Passer"} />
    </form>
  );
}
