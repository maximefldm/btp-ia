"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, CreditCard, FileText, FolderOpen, HardHat, House, Mail, Search, ShoppingCart, Sparkles, Upload, UsersRound, CalendarDays, type LucideIcon } from "lucide-react";
import clsx from "clsx";
import Link from "@/components/link";
import { ActionForm } from "@/components/action-form";
import { AssistantTrustForm } from "@/components/assistant-trust";
import { PushToggle } from "@/components/push-toggle";
import { VoiceButton } from "@/components/voice-button";
import { choice, clearDraft, field, main, SignupBrand } from "@/components/signup-guide";
import { saveAiConsentAction } from "@/app/_actions/ai";
import { saveProfileAction } from "@/app/_actions/onboarding";
import type { TrustKey } from "@/lib/assistant-trust";
import { PROFILE, type Profile } from "@/lib/signup";

/** Ce que l'assistant propose de faire d'abord, selon ce qui prend le plus de temps à la personne. */
const HELP: Record<string, { href: string; icon: LucideIcon; label: string }> = {
  "Les devis": { href: "/quotes/new", icon: FileText, label: "Faire un devis" },
  "Me faire payer": { href: "/invoices", icon: CreditCard, label: "Suivre et relancer mes factures" },
  "Le planning": { href: "/planning", icon: CalendarDays, label: "Organiser le planning" },
  "Le téléphone et les messages": { href: "/settings/connections", icon: Mail, label: "Relier mes emails, WhatsApp et mon numéro" },
  "Les commandes": { href: "/purchases", icon: ShoppingCart, label: "Préparer une commande" },
  "Les papiers": { href: "/documents", icon: FolderOpen, label: "Ranger mes documents" },
  "Trouver des clients": { href: "/prospects", icon: Search, label: "Trouver des clients" },
};

type Stage = "trust" | "ai" | "push" | "goal";
interface Props { name: string; company: string; trades: string[]; size: string; saved: Profile; trust: TrustKey[]; providers: { name: string; use: string }[]; ready: boolean; pushKey: string | null }

export function SignupWelcome(props: Props) {
  // Figé à l'ouverture : enregistrer une réponse rafraîchit la page sans faire sauter les étapes restantes.
  const [first] = useState(props);
  const [p, setP] = useState<Profile>(props.saved);
  const [at, setAt] = useState(() => { const i = PROFILE.findIndex((q) => !props.saved[q.key]); return i < 0 ? PROFILE.length : i; });
  const stages: Stage[] = [...(first.trust.length ? ["trust" as const] : []), ...(first.providers.length ? ["ai" as const] : []), ...(first.pushKey ? ["push" as const] : []), "goal"];
  const [stage, setStage] = useState(0);
  const [refused, setRefused] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  useEffect(clearDraft, []);
  useEffect(() => {
    if (!moved.current) return;
    title.current?.focus();
    window.scrollTo(0, 0);
  }, [at, stage]);

  const q = PROFILE[at];
  function answer(values: string[]) {
    moved.current = true;
    setError(null);
    setP({ ...p, [q.key]: values });
    setAt(at + 1);
    const back = () => { setAt(at); setError("Cette réponse n'a pas pu être enregistrée. Réessayez."); };
    saveProfileAction(q.key, values).then((r) => r?.error && back(), back);
  }
  const next = () => { moved.current = true; setStage((s) => Math.min(s + 1, stages.length - 1)); };

  if (q)
    return (
      <>
        <SignupBrand onBack={at > 0 ? () => { moved.current = true; setAt(at - 1); } : undefined} />
        <Bar n={at} of={PROFILE.length} />
        <section key={q.key} className="signup-step mt-8 w-full max-w-xl sm:mt-14">
          <Says>{at === 0 ? `Votre compte est créé, ${first.name}. Je fais connaissance avec votre entreprise.` : `Question ${at + 1} sur ${PROFILE.length}`}</Says>
          <Title ref={title}>{q.title}</Title>
          {error && <p role="alert" className="mt-3 text-base text-danger">{error}</p>}
          <Choices key={q.key} options={q.options} many={"many" in q} initial={p[q.key] ?? []} onAnswer={answer} />
        </section>
      </>
    );

  const now = stages[stage];
  return (
    <>
      <SignupBrand onBack={() => { moved.current = true; if (stage) setStage(stage - 1); else setAt(PROFILE.length - 1); }} />
      <Bar n={stage} of={stages.length - 1} />
      <section key={now} className="signup-step mt-8 w-full max-w-xl sm:mt-14">
        {stage === 0 && <Recap {...first} p={p} />}
        {now === "trust" && (
          <>
            <Says>Avant de commencer, vos autorisations.</Says>
            <Title ref={title}>Que peut faire l&apos;assistant sans vous demander&nbsp;?</Title>
            <div className="mt-5"><AssistantTrustForm groups={first.trust} submit="C'est noté, continuer" onSaved={next} /></div>
          </>
        )}
        {now === "ai" && (
          <>
            <Says>Une autorisation pour vos données.</Says>
            <Title ref={title}>Puis-je utiliser l&apos;IA pour vous répondre&nbsp;?</Title>
            <p className="mt-3 text-lg text-ink-2">J&apos;envoie alors votre demande et ce qui sert à y répondre (textes, photos, documents, voix) à&nbsp;:</p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-base">{first.providers.map((x) => <li key={x.name}><b className="font-semibold">{x.name}</b> : {x.use}</li>)}</ul>
            <div className="mt-4 flex flex-wrap gap-3">
              {(["yes", "no"] as const).map((v) => (
                <ActionForm key={v} submit={v === "yes" ? "Autoriser" : "Ne pas autoriser"} variant={v === "yes" ? "primary" : "secondary"} action={async (prev, fd) => {
                  const r = await saveAiConsentAction(prev, fd);
                  if (!r?.error) { setRefused(v === "no"); next(); }
                  return r;
                }}><input type="hidden" name="consent" value={v} /></ActionForm>
              ))}
            </div>
            <p className="mt-3 text-sm text-muted">Sans votre accord, le reste de l&apos;application marche normalement. <Link href="/confidentialite" target="_blank" className="text-accent">Confidentialité</Link></p>
          </>
        )}
        {now === "push" && (
          <>
            <Says>Pour ne rien rater.</Says>
            <Title ref={title}>Puis-je vous prévenir sur cet appareil&nbsp;?</Title>
            <p className="mt-3 text-lg text-ink-2">Un devis accepté, une facture payée, un problème sur un chantier.</p>
            <div className="mt-5"><PushToggle publicKey={first.pushKey} native={{ ios: false, android: false }} /></div>
            <button type="button" onClick={next} className={clsx(main, "mt-5")}>Continuer <ArrowRight size={20} aria-hidden /></button>
          </>
        )}
        {now === "goal" && (
          <>
            <Says>Tout est prêt, {first.name}.</Says>
            <Title ref={title}>Que voulez-vous faire en premier&nbsp;?</Title>
            <Link href="/setup" className={clsx(main, "mt-6 sm:w-full")}>Finir de configurer avec moi <ArrowRight size={20} aria-hidden /></Link>
            <p className="mt-2.5 text-base text-ink-2">Quelques questions, puis je vous montre toute l&apos;application.</p>
            {first.ready && !refused && <Ask />}
            <Goals pain={p.pain ?? []} alone={first.size === "Juste moi"} />
          </>
        )}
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
function Recap({ company, trades, size, p }: Props & { p: Profile }) {
  const facts = [size, trades.join(", "), p.clients?.join(", "), p.sites?.[0] && `${p.sites[0]} chantiers en même temps`, p.zone?.[0], p.pain?.length ? `À alléger : ${p.pain.join(", ").toLowerCase()}` : ""].filter(Boolean);
  if (!facts.length) return null;
  return (
    <div className="card mb-8 p-4">
      <h2 className="text-sm font-medium text-muted">Ce que j&apos;ai retenu</h2>
      <p className="mt-1 text-lg font-semibold [overflow-wrap:anywhere]">{company}</p>
      <ul className="mt-1.5 space-y-1 text-base">
        {facts.map((f) => <li key={f} className="flex gap-2 [overflow-wrap:anywhere]"><Check size={18} className="mt-0.5 shrink-0 text-ok" aria-hidden />{f}</li>)}
      </ul>
    </div>
  );
}

/** La demande est écrite dans l'assistant, la personne l'envoie elle-même. */
function Ask() {
  const [v, setV] = useState("");
  const router = useRouter();
  return (
    <form className="mt-6" onSubmit={(e) => { e.preventDefault(); router.push(v.trim() ? `/assistant?demande=${encodeURIComponent(v.trim())}` : "/assistant"); }}>
      <div className="relative">
        <input value={v} onChange={(e) => setV(e.target.value)} maxLength={500} placeholder="Dites-le-moi avec vos mots" aria-labelledby="question" className={clsx(field, "pr-14")} />
        <span className="absolute right-1.5 top-1.5"><VoiceButton large onText={(t) => setV((x) => (x ? `${x} ${t}` : t))} /></span>
      </div>
      <button type="submit" className={clsx(main, "mt-3")}>Demander à l&apos;assistant <ArrowRight size={20} aria-hidden /></button>
      <p className="mt-6 text-base text-ink-2">Ou commencez ici :</p>
    </form>
  );
}

function Goals({ pain, alone }: { pain: string[]; alone: boolean }) {
  const all = [...pain.flatMap((x) => HELP[x] ?? []), HELP["Les devis"], { href: "/sites/new", icon: HardHat, label: "Ajouter un chantier" }, ...(alone ? [] : [{ href: "/team", icon: UsersRound, label: "Ajouter mon équipe" }]), { href: "/setup?vue=liste#import", icon: Upload, label: "Reprendre ma liste de clients" }];
  const shown = [...all.filter((x, i) => all.findIndex((y) => y.href === x.href) === i).slice(0, 5), { href: "/decouvrir", icon: House, label: "Visiter l'application" }];
  return (
    <ul className="mt-5 space-y-2.5">
      {shown.map(({ href, icon: Icon, label }) => (
        <li key={href}>
          <Link href={href} className="press card flex min-h-15 items-center gap-3 px-4 text-base font-medium hover:border-accent">
            <span className="tile flex size-9 shrink-0 items-center justify-center rounded-lg"><Icon size={18} aria-hidden /></span>
            <span className="min-w-0 flex-1">{label}</span>
            <ArrowRight size={18} className="shrink-0 text-muted" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}
