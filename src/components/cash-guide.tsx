"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import clsx from "clsx";
import { saveCashAction } from "@/app/_actions/finance";
import { parseNum } from "@/lib/forms";
import { ActionForm } from "./action-form";
import { field, main } from "./signup-guide";

const CHARGES = ["Loyer", "Assurances", "Véhicules et crédits", "Téléphone et logiciels", "Expert-comptable", "Emprunt"];
const VAT = [["monthly", "Chaque mois"], ["quarterly", "Chaque trimestre"], ["none", "Je ne la paie pas"]] as const;
const ok = (s: string) => Number.isFinite(parseNum(s)) && s.trim() !== "";

/** Première prévision : une question par écran. Seule la première est obligatoire. */
export function CashGuide({ today, payrollHint, vatExempt }: { today: string; payrollHint: string | null; vatExempt: boolean }) {
  const [at, setAt] = useState(0);
  const [balance, setBalance] = useState(""), [payroll, setPayroll] = useState(""), [vat, setVat] = useState<string>(vatExempt ? "none" : "monthly");
  const [charges, setCharges] = useState<Record<string, string>>({});
  const box = useRef<HTMLDivElement>(null), moved = useRef(false);
  useEffect(() => { if (moved.current && !matchMedia("(pointer: coarse)").matches) box.current?.querySelector<HTMLElement>(":scope section:not([hidden]) input:not([type=hidden])")?.focus(); }, [at]);
  const total = vatExempt ? 3 : 4, end = at === total - 1, blocked = at === 0 && !ok(balance);
  const go = (n: number) => { moved.current = true; setAt(n); };
  const q = "text-2xl font-semibold leading-tight tracking-[-0.03em] text-balance md:text-[2rem]", why = "mt-2 text-[17px] text-ink-2";
  const euro = (label: string, value: string, change: (v: string) => void, extra?: Partial<React.InputHTMLAttributes<HTMLInputElement>>) => (
    <span className="relative block"><input aria-label={label} inputMode="decimal" autoComplete="off" value={value} onChange={(e) => change(e.target.value)} className={clsx(field, "pr-10 tabular-nums")} {...extra} /><span aria-hidden className="absolute inset-y-0 right-4 flex items-center text-lg text-ink-2">€</span></span>
  );
  return (
    <div ref={box} onKeyDown={(e) => { if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT" && !end) { e.preventDefault(); if (!blocked) go(at + 1); } }}>
      <ActionForm action={saveCashAction} hideSubmit>
        <input type="hidden" name="balanceOn" value={today} /><input type="hidden" name="balance" value={balance} /><input type="hidden" name="payroll" value={payroll} /><input type="hidden" name="vatMode" value={vat} />
        {CHARGES.filter((c) => parseNum(charges[c] ?? "") > 0).map((c) => <span key={c} hidden><input type="hidden" name="fixedLabel" value={c} /><input type="hidden" name="fixedAmount" value={charges[c]} /><input type="hidden" name="fixedDay" value="5" /></span>)}
        <div className="mb-6 flex items-center gap-3">
          {at > 0 && <button type="button" onClick={() => go(at - 1)} aria-label="Question précédente" className="press -ml-2 flex h-11 w-11 items-center justify-center rounded-xl hover:bg-soft"><ArrowLeft size={21} aria-hidden /></button>}
          <div role="progressbar" aria-label="Avancement" aria-valuemin={0} aria-valuemax={total} aria-valuenow={at} className="h-1.5 flex-1 overflow-hidden rounded-full bg-track"><div className="h-full rounded-full bg-brand" style={{ width: `${((at + 0.5) / total) * 100}%` }} /></div>
          <span className="text-sm tabular-nums text-ink-2">{at + 1} sur {total}</span>
        </div>
        <section hidden={at !== 0}>
          <h2 className={q}>Combien avez-vous sur votre compte aujourd&apos;hui ?</h2><p className={why}>Le montant que votre banque affiche. C&apos;est la seule chose dont j&apos;ai vraiment besoin.</p>
          <div className="mt-5 max-w-sm">{euro("Solde de votre compte", balance, setBalance, { placeholder: "12 500" })}</div>
        </section>
        <section hidden={at !== 1}>
          <h2 className={q}>Combien partent en salaires chaque mois ?</h2><p className={why}>{payrollHint ? `Cotisations comprises. Sans réponse, je compte ${payrollHint}, d'après les heures pointées.` : "Cotisations comprises. Laissez vide si vous travaillez seul."}</p>
          <div className="mt-5 max-w-sm">{euro("Salaires et cotisations par mois", payroll, setPayroll, { placeholder: "6 800" })}</div>
        </section>
        <section hidden={at !== 2}>
          <h2 className={q}>Que payez-vous tous les mois ?</h2><p className={why}>Remplissez seulement ce qui vous concerne. À peu près suffit.</p>
          <ul className="mt-5 grid gap-3 sm:grid-cols-2">{CHARGES.map((c) => <li key={c}><span className="mb-1.5 block text-[15px] font-medium">{c}</span>{euro(`${c}, par mois`, charges[c] ?? "", (v) => setCharges({ ...charges, [c]: v }))}</li>)}</ul>
        </section>
        {!vatExempt && (
          <section hidden={at !== 3}>
            <h2 className={q}>Quand payez-vous la TVA ?</h2><p className={why}>Je la mettrai de côté dans la prévision, pour qu&apos;elle ne vous surprenne pas.</p>
            <div className="mt-5 grid gap-3 sm:grid-cols-3">{VAT.map(([k, l]) => <button key={k} type="button" aria-pressed={vat === k} onClick={() => setVat(k)} className="press min-h-14 rounded-[14px] border border-line-2 px-4 text-[17px] font-semibold hover:bg-soft aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-paper">{l}</button>)}</div>
          </section>
        )}
        <div className="mt-7 flex flex-wrap items-center gap-4">
          {end ? <button key="fin" className={main}>Voir ma prévision</button> : <button key="suite" type="button" disabled={blocked} onClick={() => go(at + 1)} className={main}>Continuer <ArrowRight size={20} aria-hidden /></button>}
          {at === 0 && <span className="text-sm text-ink-2">Quatre questions au plus, une seule fois.</span>}
        </div>
      </ActionForm>
    </div>
  );
}
