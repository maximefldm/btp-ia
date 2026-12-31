"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, Sparkles } from "lucide-react";
import clsx from "clsx";
import { clearDraft } from "@/components/signup-guide";
import { choice, main, SignupBrand } from "@/components/signup-brand";
import { saveProfileAction } from "@/app/_actions/onboarding";
import { PROFILE, type Profile } from "@/lib/signup";

/** Compte créé : l'assistant cerne l'entreprise, un appui par question, puis ouvre la découverte de l'application dans la conversation. */
export function SignupWelcome({ name, saved }: { name: string; saved: Profile }) {
  const router = useRouter();
  const [p, setP] = useState<Profile>(saved);
  const [at, setAt] = useState(() => PROFILE.findIndex((q) => !saved[q.key]));
  const [error, setError] = useState<string | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  useEffect(clearDraft, []);
  useEffect(() => {
    if (!moved.current) return;
    title.current?.focus();
    window.scrollTo(0, 0);
  }, [at]);

  const q = PROFILE[at];
  async function answer(values: string[]) {
    moved.current = true;
    setError(null);
    setP({ ...p, [q.key]: values });
    setAt(at + 1);
    const r = await saveProfileAction(q.key, values).catch(() => ({ error: "réseau" }));
    if (r?.error) { setAt(at); setError("Cette réponse n'a pas pu être enregistrée. Réessayez."); }
    else if (at === PROFILE.length - 1) router.replace("/");
  }
  if (!q) return <p role="status" className="mt-24 text-center text-lg text-ink-2">Votre assistant arrive…</p>;
  return (
    <>
      <SignupBrand onBack={at > 0 ? () => { moved.current = true; setAt(at - 1); } : undefined} />
      <Bar n={at} of={PROFILE.length} />
      <section key={q.key} className="signup-step mt-8 w-full max-w-xl sm:mt-14">
        <Says>{at === 0 ? `Votre compte est créé, ${name}. Je fais connaissance avec votre entreprise.` : `Question ${at + 1} sur ${PROFILE.length}`}</Says>
        <Title ref={title}>{q.title}</Title>
        {error && <p role="alert" className="mt-3 text-base text-danger">{error}</p>}
        <Choices key={q.key} options={q.options} many={"many" in q} initial={p[q.key] ?? []} onAnswer={answer} />
      </section>
    </>
  );
}

const Bar = ({ n, of }: { n: number; of: number }) => (
  <div className="mt-3 h-1.5 shrink-0 overflow-hidden rounded-full bg-track" role="progressbar" aria-label="Avancement" aria-valuemin={0} aria-valuemax={of} aria-valuenow={n}>
    <div className="h-full rounded-full bg-brand transition-[width] duration-300 ease-out" style={{ width: `${of ? (n / of) * 100 : 100}%` }} />
  </div>
);
const Says = ({ children }: { children: React.ReactNode }) => (
  <p className="mb-3 flex items-center gap-2 text-base text-ink-2">
    <span className="tile flex size-8 shrink-0 items-center justify-center rounded-full" aria-hidden><Sparkles size={17} /></span>
    <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
  </p>
);
const Title = ({ ref, children }: { ref: React.Ref<HTMLHeadingElement>; children: React.ReactNode }) => <h1 ref={ref} id="question" tabIndex={-1} className="text-[1.75rem] font-semibold leading-tight text-balance outline-none sm:text-4xl">{children}</h1>;

function Choices({ options, many, initial, onAnswer }: { options: readonly string[]; many: boolean; initial: string[]; onAnswer: (v: string[]) => void }) {
  const [on, setOn] = useState(initial);
  return (
    <>
      {many && <p className="mt-2 text-lg text-ink-2">Plusieurs choix possibles.</p>}
      <div className="mt-6 grid gap-2.5 sm:grid-cols-2" role="group" aria-labelledby="question">
        {options.map((o) => {
          const yes = on.includes(o);
          return (
            <button key={o} type="button" aria-pressed={yes} onClick={() => (many ? setOn(yes ? on.filter((x) => x !== o) : [...on, o]) : onAnswer([o]))} className={clsx(choice, "flex items-center justify-between gap-3", yes ? "border-accent bg-accent-soft" : "border-line-2 bg-paper hover:border-accent")}>
              {o}{yes && <Check size={18} className="shrink-0 text-accent" aria-hidden />}
            </button>
          );
        })}
      </div>
      {many && on.length > 0 ? <button type="button" onClick={() => onAnswer(on)} className={clsx(main, "mt-5")}>Continuer <ArrowRight size={20} aria-hidden /></button> : <button type="button" onClick={() => onAnswer([])} className="press mt-3 min-h-12! rounded-lg text-base text-ink-2 hover:text-ink">Passer cette question</button>}
    </>
  );
}

/** Ce que l'assistant a compris, à vérifier d'un coup d'œil. */
