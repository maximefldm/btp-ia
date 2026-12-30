"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, Sparkles } from "lucide-react";
import clsx from "clsx";
import Link from "@/components/link";
import { keepDemand } from "@/lib/assistant";
import { MODULES } from "@/lib/modules";
import type { TOUR } from "@/lib/tour";
import { ModuleIcon } from "./nav";

/** La visite : un module par écran, avec sa photo, ce qu'on y fait et une phrase à dire à l'assistant. */
export function Tour({ stops, ready }: { stops: typeof TOUR; ready: boolean }) {
  const [at, setAt] = useState(0);
  const router = useRouter();
  const title = useRef<HTMLHeadingElement>(null), moved = useRef(false);
  const s = stops[at], last = at === stops.length - 1, name = (k: string) => MODULES.find((m) => m.key === k)!.label;
  const go = (n: number) => { moved.current = true; setAt(n); };
  useEffect(() => { if (moved.current) title.current?.focus({ preventScroll: true }); }, [at]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "ArrowRight" && at < stops.length - 1) go(at + 1);
      if (e.key === "ArrowLeft" && at > 0) go(at - 1);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [at, stops.length]);
  return (
    <section aria-label="Visite de BTP IA" data-module={s.key} className="card mx-auto flex max-w-6xl flex-col overflow-hidden md:min-h-[min(42rem,calc(100dvh-7rem))] md:flex-row">
      <div className="photo relative h-52 shrink-0 md:h-auto md:w-[54%]">
        {/* eslint-disable-next-line @next/next/no-img-element -- photo fournie avec l'application, déjà à la bonne taille. */}
        <img key={s.photo} src={s.photo} alt="" className="absolute inset-0 h-full w-full object-cover" />
        <span className="absolute bottom-4 left-4 z-1 flex items-center gap-3 text-xl font-semibold text-white md:bottom-7 md:left-7 md:text-3xl"><span aria-hidden className="tile-module flex h-11 w-11 items-center justify-center rounded-xl md:h-14 md:w-14 md:rounded-2xl"><ModuleIcon module={s.key} size={26} /></span>{name(s.key)}</span>
      </div>
      <div className="flex flex-1 flex-col p-5 md:p-9">
        <div className="flex items-center justify-between gap-3">
          <ol className="flex gap-1.5">{stops.map((x, i) => <li key={x.key}><button type="button" onClick={() => go(i)} aria-label={name(x.key)} aria-current={i === at ? "step" : undefined} className="press flex h-7 items-center"><span className={clsx("h-1.5 rounded-full", i === at ? "w-7 bg-ink" : "w-3 bg-muted/50")} /></button></li>)}</ol>
          <Link href="/" className="press rounded-lg px-2 py-1 text-[15px] text-ink-2 hover:text-ink">Passer</Link>
        </div>
        <h1 ref={title} tabIndex={-1} className="mt-5 text-[1.75rem] font-semibold leading-tight tracking-[-0.035em] text-balance outline-none md:mt-9 md:text-[2.5rem]">{s.title}</h1>
        <p className="mt-3 text-[17px] leading-relaxed text-ink-2">{s.text}</p>
        <ul className="mt-5 space-y-2.5 text-[17px]">{s.can.map((c) => <li key={c} className="flex gap-3"><Check size={20} aria-hidden className="mt-1 shrink-0 text-module" /><span>{c}</span></li>)}</ul>
        <div className="ask-line mt-6 rounded-2xl p-4">
          <p className="flex items-center gap-2 text-sm text-ink-2"><Sparkles size={16} aria-hidden className="text-accent" />Vous pouvez dire</p>
          <p className="mt-1 text-lg font-medium">« {s.say} »</p>
          {ready && <button type="button" onClick={() => { keepDemand({ text: s.say, files: [] }); router.push("/assistant"); }} className="press mt-3 rounded-xl border border-line-2 bg-paper px-4 py-2 text-[15px] font-semibold hover:bg-soft">Essayer maintenant</button>}
        </div>
        <div className="mt-auto flex gap-3 pt-7">
          {at > 0 && <button type="button" onClick={() => go(at - 1)} aria-label="Précédent" className="press flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-line-2"><ArrowLeft size={21} aria-hidden /></button>}
          {last ? <Link href="/" className="press brand-fill flex h-14 flex-1 items-center justify-center gap-2 rounded-2xl text-lg font-semibold">C&apos;est parti <ArrowRight size={20} aria-hidden /></Link> : <button type="button" onClick={() => go(at + 1)} className="press brand-fill flex h-14 flex-1 items-center justify-center gap-2 rounded-2xl text-lg font-semibold">{name(stops[at + 1].key)} <ArrowRight size={20} aria-hidden /></button>}
        </div>
      </div>
    </section>
  );
}
