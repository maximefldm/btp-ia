"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, Plus, Sparkles } from "lucide-react";
import clsx from "clsx";
import Link from "@/components/link";
import { saveSetupAction } from "@/app/_actions/onboarding";
import { field, main } from "./signup-guide";
import { VoiceButton } from "./voice-button";

type Input = { name: string; label: string; placeholder?: string; mode?: "decimal" | "tel" | "email"; wide?: boolean };
type Question = { key: string; title: string; why: string; inputs: Input[]; /** Réponses en un appui, écrites dans le premier champ. */ quick?: string[]; /** Plusieurs lignes : des personnes, des clients, des prix. */ rows?: { start: number; add: string }; after?: { href: string; label: string } };

/** Ce qu'il faut savoir pour que devis, factures et planning marchent tout de suite. Une question par écran, toutes peuvent être passées. */
const QUESTIONS: Question[] = [
  { key: "identity", title: "Quel est votre SIRET, et où est votre entreprise ?", why: "Ces deux lignes sont obligatoires sur chaque devis et chaque facture.", inputs: [{ name: "siret", label: "SIRET", placeholder: "123 456 789 00012", mode: "decimal" }, { name: "address", label: "Adresse", placeholder: "12 rue des Lilas, 69003 Lyon", wide: true }] },
  { key: "contact", title: "Comment vos clients vous joignent-ils ?", why: "Votre numéro et votre email s'affichent en haut de vos devis.", inputs: [{ name: "phone", label: "Téléphone", placeholder: "06 12 34 56 78", mode: "tel" }, { name: "email", label: "Email", placeholder: "contact@monentreprise.fr", mode: "email" }] },
  { key: "form", title: "Quelle est la forme de votre entreprise ?", why: "La loi demande de l'écrire sur vos papiers.", quick: ["EI", "Micro-entreprise", "EURL", "SARL", "SASU", "SAS"], inputs: [{ name: "legalForm", label: "Forme juridique", placeholder: "SARL" }, { name: "rcs", label: "Ville et numéro RCS, ou RNE", placeholder: "RCS Lyon 123 456 789", wide: true }] },
  { key: "insurance", title: "Qui vous assure en décennale ?", why: "L'assurance doit figurer sur vos devis. Sans elle, un client peut les contester.", inputs: [{ name: "insurer", label: "Assureur", placeholder: "Nom de l'assurance" }, { name: "insurancePolicy", label: "Numéro de contrat" }] },
  { key: "iban", title: "Sur quel compte vos clients doivent-ils payer ?", why: "Votre IBAN sera écrit en bas de vos factures. BTP IA ne peut rien prélever avec.", inputs: [{ name: "iban", label: "IBAN", placeholder: "FR76 3000 …", wide: true }] },
  { key: "cost", title: "Combien vous coûte une heure de travail ?", why: "Salaire et charges compris. C'est ce qui me permet de vous dire si un chantier rapporte vraiment.", quick: ["28", "32", "36", "42"], inputs: [{ name: "cost", label: "Coût d'une heure (€)", placeholder: "34", mode: "decimal" }] },
  { key: "team", title: "Qui travaille avec vous ?", why: "Je pourrai vous dire qui est libre et organiser la semaine. Vous les inviterez dans l'application après.", rows: { start: 2, add: "Ajouter une personne" }, inputs: [{ name: "name", label: "Prénom et nom", placeholder: "Karim Benali" }, { name: "job", label: "Métier", placeholder: "Plombier" }, { name: "phone", label: "Téléphone", mode: "tel" }] },
  { key: "clients", title: "Avec quels clients travaillez-vous en ce moment ?", why: "Deux ou trois suffisent pour commencer.", rows: { start: 2, add: "Ajouter un client" }, inputs: [{ name: "name", label: "Nom", placeholder: "Mme Garnier" }, { name: "phone", label: "Téléphone", mode: "tel" }, { name: "city", label: "Ville", placeholder: "Sèvres" }], after: { href: "/setup?vue=liste", label: "J'ai une liste à importer" } },
  { key: "prices", title: "Que faites-vous le plus souvent, et à quel prix ?", why: "Je m'en servirai pour préparer vos devis. Prix hors taxes.", rows: { start: 3, add: "Ajouter un prix" }, inputs: [{ name: "name", label: "Travail", placeholder: "Pose de carrelage" }, { name: "unit", label: "Unité", placeholder: "m²" }, { name: "price", label: "Prix HT (€)", placeholder: "45", mode: "decimal" }], after: { href: "/quotes/prices", label: "Ouvrir ma base de prix" } },
];
export type SetupKey = "identity" | "contact" | "form" | "insurance" | "iban" | "cost" | "team" | "clients" | "prices";

type Row = Record<string, string>;
const label = (q: Question, a: Row[]) => a.map((r) => q.inputs.map((i) => r[i.name]?.trim()).filter(Boolean).join(", ")).filter(Boolean);

/** La configuration en conversation : l'assistant pose une question, la fiche de l'entreprise se remplit à côté. */
export function SetupGuide({ name, company, todo, known }: { name: string; company: string; todo: SetupKey[]; known: { label: string; value: string }[] }) {
  // Figé à l'ouverture : enregistrer une réponse ne fait pas sauter les questions restantes.
  const [list] = useState(() => QUESTIONS.filter((q) => (todo as string[]).includes(q.key)));
  const [at, setAt] = useState(0);
  const [answers, setAnswers] = useState<Record<string, Row[]>>({});
  const [saved, setSaved] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const title = useRef<HTMLHeadingElement>(null), form = useRef<HTMLFormElement>(null), moved = useRef(false);
  const router = useRouter();
  useEffect(() => {
    if (!moved.current) return;
    window.scrollTo(0, 0);
    if (matchMedia("(pointer: coarse)").matches) title.current?.focus();
    else (form.current?.querySelector<HTMLElement>("input") ?? title.current)?.focus();
  }, [at]);

  const q = list[at] as Question | undefined;
  const go = (n: number) => { moved.current = true; setError(null); setAt(n); };
  const finish = () => start(async () => { await saveSetupAction("end", {}).catch(() => null); router.push("/decouvrir"); });

  if (!q)
    return (
      <section className="mx-auto max-w-2xl pt-6 md:pt-14">
        <span aria-hidden className="brand-fill flex h-14 w-14 items-center justify-center rounded-2xl"><Check size={28} /></span>
        <h1 ref={title} tabIndex={-1} className="mt-6 text-[2rem] font-semibold leading-tight tracking-[-0.04em] outline-none md:text-5xl">{list.length ? `Merci ${name}, je vous connais mieux.` : `Tout est déjà rempli, ${name}.`}</h1>
        <p className="mt-3 text-lg text-ink-2">Je vous montre maintenant ce que BTP IA fait pour vous. Cela prend deux minutes.</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <button type="button" disabled={busy} onClick={finish} className={main}>Me montrer <ArrowRight size={20} aria-hidden /></button>
          <Link href="/quotes/new" className="press flex min-h-14 items-center rounded-[14px] border border-line-2 px-5 text-lg font-semibold">Faire mon premier devis</Link>
        </div>
      </section>
    );

  const rows = answers[q.key] ?? Array.from({ length: q.rows?.start ?? 1 }, () => ({}) as Row);
  const put = (i: number, k: string, v: string) => setAnswers({ ...answers, [q.key]: rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)) });
  const empty = !label(q, rows).length;
  const save = () => {
    if (empty) return go(at + 1);
    // Déjà enregistrées, des lignes ajoutées ne doivent pas être créées une deuxième fois.
    if (q.rows && saved.includes(q.key)) return go(at + 1);
    start(async () => {
      const r = await saveSetupAction(q.key, q.rows ? {} : rows[0], q.rows ? rows : []).catch(() => ({ error: "Connexion perdue. Votre réponse est toujours là, réessayez." }));
      if (r?.error) return setError(r.error);
      setSaved([...saved, q.key]);
      go(at + 1);
    });
  };
  const facts = [...known, ...list.slice(0, at).flatMap((x) => (saved.includes(x.key) ? label(x, answers[x.key] ?? []).map((value) => ({ label: SHORT[x.key], value })) : []))];
  const locked = !!q.rows && saved.includes(q.key);

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-14">
      <section key={q.key} className="signup-step min-w-0 md:pt-6">
        <div className="flex items-center gap-3">
          {at > 0 && <button type="button" onClick={() => go(at - 1)} aria-label="Question précédente" className="press -ml-2 flex h-11 w-11 items-center justify-center rounded-xl hover:bg-soft"><ArrowLeft size={21} aria-hidden /></button>}
          <div role="progressbar" aria-label="Avancement" aria-valuemin={0} aria-valuemax={list.length} aria-valuenow={at} className="h-1.5 flex-1 overflow-hidden rounded-full bg-track"><div className="h-full rounded-full bg-brand" style={{ width: `${((at + 0.5) / list.length) * 100}%` }} /></div>
          <span className="text-sm tabular-nums text-ink-2">{at + 1} sur {list.length}</span>
        </div>
        <div className="mt-7 flex gap-4 md:mt-12">
          <span aria-hidden className="brand-fill hidden h-12 w-12 shrink-0 items-center justify-center rounded-2xl sm:flex"><Sparkles size={23} /></span>
          <div className="min-w-0 flex-1">
            <h1 ref={title} tabIndex={-1} className="text-[1.75rem] font-semibold leading-tight tracking-[-0.035em] text-balance outline-none md:text-[2.5rem]">{q.title}</h1>
            <p className="mt-2.5 text-[17px] text-ink-2">{q.why}</p>
            {q.quick && <div className="mt-6 flex flex-wrap gap-2.5" role="group" aria-label="Réponses rapides">{q.quick.map((o) => { const k = q.inputs[0].name, on = rows[0][k] === o; return <button key={o} type="button" aria-pressed={on} onClick={() => put(0, k, o)} className={clsx("press min-h-12 rounded-[14px] border px-4 text-base font-medium", on ? "border-accent bg-accent-soft" : "border-line-2 bg-paper hover:border-accent")}>{o}{q.key === "cost" && " €"}</button>; })}</div>}
            <form ref={form} className="mt-6 space-y-3" onSubmit={(e) => { e.preventDefault(); save(); }}>
              {rows.map((r, i) => (
                <fieldset key={i} disabled={locked} className={clsx("grid gap-3", q.rows ? "rounded-2xl border border-line bg-card-low p-3 sm:grid-cols-[1.5fr_1fr_1fr]" : "sm:grid-cols-2")}>
                  {q.inputs.map((f) => (
                    <label key={f.name} className={clsx("block text-sm text-ink-2", f.wide && "sm:col-span-2")}>
                      <span className={clsx(q.rows && i > 0 && "sm:sr-only")}>{f.label}</span>
                      <span className="relative mt-1.5 block">
                        <input value={r[f.name] ?? ""} onChange={(e) => put(i, f.name, e.target.value)} placeholder={f.placeholder && (i === 0 ? f.placeholder : undefined)} inputMode={f.mode} type={f.mode === "email" ? "email" : "text"} maxLength={200} autoComplete="off" className={clsx(field, "text-ink", !q.rows && f.wide && "pr-14")} />
                        {!q.rows && f.wide && <span className="absolute right-1.5 top-1.5"><VoiceButton large onText={(t) => put(i, f.name, t)} /></span>}
                      </span>
                    </label>
                  ))}
                </fieldset>
              ))}
              {q.rows && !locked && rows.length < 20 && <button type="button" onClick={() => setAnswers({ ...answers, [q.key]: [...rows, {}] })} className="press inline-flex min-h-11 items-center gap-2 rounded-xl px-3 font-medium text-accent hover:bg-soft"><Plus size={18} aria-hidden />{q.rows.add}</button>}
              {locked && <p className="text-[15px] text-ok">C&apos;est déjà enregistré.</p>}
              {error && <p role="alert" className="text-base text-danger">{error}</p>}
              <div className="flex flex-wrap items-center gap-x-5 gap-y-3 pt-3">
                <button disabled={busy} className={main}>{busy ? "J'enregistre…" : empty ? "Passer" : "Continuer"} <ArrowRight size={20} aria-hidden /></button>
                {q.after && <Link href={q.after.href} className="press py-2 text-base text-ink-2 underline-offset-4 hover:text-ink hover:underline">{q.after.label}</Link>}
              </div>
            </form>
          </div>
        </div>
      </section>
      <aside aria-label="Ce que j'ai retenu" className="card h-fit p-5 lg:sticky lg:top-7 lg:mt-6">
        <p className="text-sm text-ink-2">Votre entreprise</p>
        <p className="mt-0.5 text-xl font-semibold leading-tight [overflow-wrap:anywhere]">{company}</p>
        <dl className="mt-4 space-y-3 text-[15px]">
          {facts.map((f, i) => <div key={i} className="flex gap-2.5"><Check size={18} aria-hidden className="mt-0.5 shrink-0 text-ok" /><div className="min-w-0"><dt className="text-[13px] text-ink-2">{f.label}</dt><dd className="font-medium [overflow-wrap:anywhere]">{f.value}</dd></div></div>)}
        </dl>
        <p className="mt-4 border-t border-line pt-4 text-sm text-ink-2">Tout se change plus tard, dans Paramètres. <Link href="/decouvrir" className="font-medium text-accent">Visiter l&apos;application d&apos;abord</Link></p>
      </aside>
    </div>
  );
}
const SHORT: Record<string, string> = { identity: "SIRET et adresse", contact: "Contact", form: "Forme juridique", insurance: "Décennale", iban: "IBAN", cost: "Coût d'une heure (€)", team: "Équipe", clients: "Client", prices: "Prix" };
