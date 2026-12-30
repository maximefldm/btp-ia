"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, BookOpen, Check, Hand, MessageCircle, Settings2, ShieldCheck, Sparkles, Undo2, X, Zap } from "lucide-react";
import clsx from "clsx";
import Link from "@/components/link";
import { keepDemand } from "@/lib/assistant";
import { CONTRAST, CONTROL, type By, type Chapter, type State } from "@/lib/story";
import { ModuleIcon } from "./nav";

type Live = Omit<Chapter, "does"> & { does: { by: By; text: string; state: State }[] };

const BY: Record<By, { label: string; plain: string; Icon: typeof Zap; tone: string }> = {
  auto: { label: "Tout seul", plain: "Il le fait sans qu'on lui demande.", Icon: Zap, tone: "bg-ok-soft text-ok" },
  ok: { label: "Prêt, vous validez", plain: "Il prépare, vous dites oui.", Icon: Hand, tone: "bg-warn-soft text-warn" },
  ask: { label: "Quand vous demandez", plain: "Une phrase, et c'est fait.", Icon: MessageCircle, tone: "bg-accent-soft text-accent" },
};
const WHO = { client: "Votre client", team: "Votre équipe", ia: "BTP IA", you: "Vous" };
const CONTROL_ICONS = [ShieldCheck, Settings2, BookOpen, Undo2];

const Tag = ({ by }: { by: By }) => { const b = BY[by]; return <span className={clsx("inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[13px] font-semibold", b.tone)}><b.Icon size={14} aria-hidden />{b.label}</span>; };
/** Rien quand ça marche : seul ce qui manque se dit. */
function Status({ state }: { state: State }) {
  if (state.is === "on") return null;
  if (state.is === "soon") return <span className="text-[13px] text-ink-2">Bientôt</span>;
  return <Link href={state.href} className="text-[13px] font-medium text-accent underline underline-offset-2">{state.is === "off" ? "À activer" : "Compte à relier"}</Link>;
}

/** La présentation du patron : ce que l'application fait à sa place, un chapitre par écran, avec l'état réel de chaque automatisation. */
export function Story({ chapters, ready }: { chapters: Live[]; ready: boolean }) {
  const [at, setAt] = useState(0), [menu, setMenu] = useState(false);
  const router = useRouter();
  const title = useRef<HTMLHeadingElement>(null), moved = useRef(false);
  const n = chapters.length, total = n + 3, last = at === total - 1;
  const names = ["En bref", ...chapters.map((c) => c.short), "Vous gardez la main", "Le bilan"];
  const go = (x: number) => { moved.current = true; setMenu(false); setAt(x); };
  useEffect(() => {
    if (!moved.current) return;
    title.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [at]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "Escape") setMenu(false);
      if (e.key === "ArrowRight" && at < total - 1) go(at + 1);
      if (e.key === "ArrowLeft" && at > 0) go(at - 1);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [at, total]);

  const c = at > 0 && at <= n ? chapters[at - 1] : null, all = chapters.flatMap((x) => x.does);
  const h1 = "text-[1.75rem] font-semibold leading-[1.1] tracking-[-0.035em] text-balance outline-none md:text-[2.5rem]";
  const top = (
    <div className="flex items-center gap-3">
      <button type="button" onClick={() => setMenu(!menu)} aria-expanded={menu} className="press min-h-11 rounded-xl border border-line-2 px-3.5 text-[15px] font-medium hover:bg-soft">{menu ? "Fermer la liste" : "Tous les sujets"}</button>
      <div role="progressbar" aria-label="Avancement" aria-valuemin={1} aria-valuemax={total} aria-valuenow={at + 1} className="h-1.5 flex-1 overflow-hidden rounded-full bg-track"><div className="h-full rounded-full bg-brand transition-[width] duration-300" style={{ width: `${((at + 1) / total) * 100}%` }} /></div>
      <Link href="/" className="press rounded-lg px-2 py-2 text-[15px] text-ink-2 hover:text-ink">Passer</Link>
    </div>
  );
  const bottom = (
    <div className="mt-auto flex gap-3 pt-7">
      {at > 0 && <button type="button" onClick={() => go(at - 1)} aria-label="Précédent" className="press flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-line-2"><ArrowLeft size={21} aria-hidden /></button>}
      {last ? <Link href="/" className="press brand-fill flex h-14 flex-1 items-center justify-center gap-2 rounded-2xl text-lg font-semibold">C&apos;est parti <ArrowRight size={20} aria-hidden /></Link> : <button type="button" onClick={() => go(at + 1)} className="press brand-fill flex h-14 flex-1 items-center justify-center gap-2 rounded-2xl text-lg font-semibold">{at ? names[at + 1] : "Montrez-moi"} <ArrowRight size={20} aria-hidden /></button>}
    </div>
  );

  if (menu) return (
    <section aria-label="Sujets de la présentation" className="card mx-auto flex max-w-6xl flex-col p-5 md:p-9">
      {top}
      <ol className="mt-6 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">{names.map((x, i) => <li key={x}><button type="button" onClick={() => go(i)} aria-current={i === at ? "step" : undefined} data-module={chapters[i - 1]?.module} className="press flex w-full items-center gap-3 rounded-2xl border border-line p-3 text-left text-[17px] font-medium hover:bg-soft aria-[current]:border-accent"><span aria-hidden className="tile-module flex h-11 w-11 shrink-0 items-center justify-center rounded-xl">{chapters[i - 1] ? <ModuleIcon module={chapters[i - 1].module} size={22} /> : i ? <ShieldCheck size={22} /> : <Sparkles size={22} />}</span>{x}</button></li>)}</ol>
    </section>
  );

  if (!c) return (
    <section aria-label="Présentation de BTP IA" className="card mx-auto flex max-w-6xl flex-col p-5 md:min-h-[min(42rem,calc(100dvh-7rem))] md:p-9">
      {top}
      {at === 0 ? (
        <>
          <h1 ref={title} tabIndex={-1} className={clsx(h1, "mt-7 max-w-3xl md:mt-10")}>Un logiciel attend que vous tapiez. BTP IA travaille à votre place.</h1>
          <ul className="mt-7 divide-y divide-line">{CONTRAST.map(([old, now]) => (
            <li key={old} className="grid gap-1.5 py-4 md:grid-cols-2 md:gap-8">
              <p className="flex gap-2.5 text-base text-ink-2 md:text-[17px]"><X size={19} aria-label="Avec un logiciel ordinaire" className="mt-1 shrink-0" />{old}</p>
              <p className="flex gap-2.5 text-[17px] font-semibold md:text-lg"><Check size={21} aria-label="Avec BTP IA" className="mt-0.5 shrink-0 text-ok" />{now}</p>
            </li>))}</ul>
          <h2 className="mt-6 text-lg font-semibold">Trois façons de vous aider</h2>
          <ul className="mt-3 grid gap-3 md:grid-cols-3">{(Object.keys(BY) as By[]).map((k) => <li key={k} className="flex flex-wrap items-center gap-2.5 md:flex-col md:items-start"><Tag by={k} /><span className="text-base text-ink-2">{BY[k].plain}</span></li>)}</ul>
        </>
      ) : at === n + 1 ? (
        <>
          <h1 ref={title} tabIndex={-1} className={clsx(h1, "mt-7 md:mt-10")}>Il travaille. C&apos;est vous qui décidez.</h1>
          <ul className="mt-8 grid gap-x-10 gap-y-7 md:grid-cols-2">{CONTROL.map((x, i) => { const Icon = CONTROL_ICONS[i]; return <li key={x.title} className="flex gap-4"><span aria-hidden className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent"><Icon size={24} /></span><div><h2 className="text-xl font-semibold tracking-[-0.02em]">{x.title}</h2><p className="mt-1 text-[17px] text-ink-2">{x.text}</p></div></li>; })}</ul>
          <p className="mt-8"><Link href="/automations" className="text-[17px] font-semibold text-accent">Voir et régler les automatisations</Link></p>
        </>
      ) : <Recap all={all} h1={h1} title={title} />}
      {bottom}
    </section>
  );

  return (
    <section key={at} aria-label="Présentation de BTP IA" data-module={c.module} className="card mx-auto flex max-w-6xl flex-col overflow-hidden md:min-h-[min(44rem,calc(100dvh-7rem))] md:flex-row">
      <div className="photo relative flex shrink-0 flex-col justify-end p-4 pt-24 md:w-[44%] md:p-7">
        {/* eslint-disable-next-line @next/next/no-img-element -- photo fournie avec l'application, déjà à la bonne taille. */}
        <img src={c.photo} alt="" className="absolute inset-0 h-full w-full object-cover" />
        <figure className="relative z-1">
          <figcaption className="mb-2 inline-block rounded-full bg-black/55 px-2.5 py-1 text-[13px] font-medium text-white">Exemple</figcaption>
          <ul className="space-y-2">{c.scene.map((l, i) => (
            <li key={l.text} style={{ "--i": i } as React.CSSProperties} className={clsx("story-line max-w-[92%] rounded-2xl px-4 py-2.5 text-white", l.who === "ia" ? "ml-auto rounded-br-md bg-[#3d49d6]" : "rounded-bl-md bg-[#0f1526e6]")}>
              <span className="flex items-center gap-1.5 text-[13px] text-white/80">{l.who === "ia" && <Sparkles size={13} aria-hidden />}{WHO[l.who]}</span>
              <span className="block text-base leading-snug md:text-[17px]">{l.text}</span>
            </li>))}</ul>
        </figure>
      </div>
      <div className="flex flex-1 flex-col p-5 md:p-8">
        {top}
        <h1 ref={title} tabIndex={-1} className={clsx(h1, "mt-6 md:text-[2.25rem]")}>{c.title}</h1>
        <p className="mt-2.5 text-[17px] leading-snug text-ink-2">Aujourd&apos;hui : {c.before.charAt(0).toLowerCase() + c.before.slice(1)}</p>
        <ul className="mt-4 divide-y divide-line">{c.does.map((d) => (
          <li key={d.text} className="py-3 md:flex md:items-center md:justify-between md:gap-4 md:py-2.5">
            <p className={clsx("text-[17px] font-medium leading-snug", d.state.is === "soon" && "text-ink-2")}>{d.text}</p>
            <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 md:mt-0 md:shrink-0 md:flex-col md:items-end"><Tag by={d.by} /><Status state={d.state} /></p>
          </li>))}</ul>
        {c.say && <p className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-base text-ink-2"><span className="flex gap-2"><Sparkles size={18} aria-hidden className="mt-0.5 shrink-0 text-accent" />Dites par exemple : « {c.say} »</span>{ready && <button type="button" onClick={() => { keepDemand({ text: c.say!, files: [] }); router.push("/assistant"); }} className="press min-h-11 rounded-xl border border-line-2 bg-paper px-4 text-[15px] font-semibold text-ink hover:bg-soft">Essayer</button>}</p>}
        {bottom}
      </div>
    </section>
  );
}

/** Le bilan : ce qui tourne déjà, ce qui attend un geste du patron, ce qui attend BTP IA. */
function Recap({ all, h1, title }: { all: Live["does"]; h1: string; title: React.Ref<HTMLHeadingElement> }) {
  const on = all.filter((d) => d.state.is === "on"), soon = all.filter((d) => d.state.is === "soon");
  // Un seul geste débloque souvent plusieurs aides : elles sont rangées par geste.
  const todo = new Map<string, { state: { is: "off" | "link"; href: string }; texts: string[] }>();
  for (const d of all) if (d.state.is === "off" || d.state.is === "link") {
    const k = d.state.is === "link" ? d.state.href : d.text, old = todo.get(k);
    if (old) old.texts.push(d.text); else todo.set(k, { state: d.state, texts: [d.text] });
  }
  return (
    <>
      <h1 ref={title} tabIndex={-1} className={clsx(h1, "mt-7 md:mt-10")}>{on.length} aides marchent déjà chez vous</h1>
      <div className="mt-7 grid gap-8 md:grid-cols-2">
        {todo.size > 0 && (
          <div>
            <h2 className="text-xl font-semibold tracking-[-0.02em]">À mettre en route, quand vous voulez</h2>
            <ul className="mt-2 divide-y divide-line">{[...todo.values()].map(({ state, texts }) => (
              <li key={texts[0]} className="flex items-center justify-between gap-4 py-3">
                {state.is === "link" ? <div><p className="text-[17px] font-semibold">Reliez vos comptes, à commencer par votre boîte mail</p><ul className="mt-1 list-disc space-y-0.5 pl-5 text-base text-ink-2">{texts.map((t) => <li key={t}>{t}</li>)}</ul></div> : <p className="text-[17px]">{texts[0]}</p>}
                <Link href={state.href} aria-label={`${state.is === "off" ? "Activer" : "Relier"} : ${state.is === "off" ? texts[0] : "vos comptes"}`} className="press flex min-h-11 shrink-0 items-center rounded-xl border border-line-2 px-4 text-[15px] font-semibold hover:bg-soft">{state.is === "off" ? "Activer" : "Relier"}</Link>
              </li>))}</ul>
          </div>
        )}
        {soon.length > 0 && (
          <div>
            <h2 className="text-xl font-semibold tracking-[-0.02em]">Bientôt</h2>
            <p className="mt-1 text-base text-ink-2">C&apos;est construit. BTP IA attend l&apos;ouverture du service, vous n&apos;avez rien à faire.</p>
            <ul className="mt-2 divide-y divide-line">{soon.map((d) => <li key={d.text} className="py-2.5 text-[17px] text-ink-2">{d.text}</li>)}</ul>
          </div>
        )}
      </div>
    </>
  );
}
