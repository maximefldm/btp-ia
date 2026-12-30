"use client";
import { useRef, useState } from "react";
import { ArrowRight, Check, FileUp, LoaderCircle } from "lucide-react";
import { cashStatementAction, confirmCashAction, saveCashAction } from "@/app/_actions/finance";
import { parseNum } from "@/lib/forms";
import { CHARGE_KINDS } from "@/lib/cash-guess";
import { ActionForm } from "./action-form";
import { field, main } from "./signup-guide";

const VAT = [["monthly", "Chaque mois"], ["quarterly", "Chaque trimestre"], ["none", "Je ne la paie pas"]] as const;
const VAT_TEXT: Record<string, string> = { monthly: "Mise de côté chaque mois", quarterly: "Mise de côté chaque trimestre", none: "Pas comptée" };
const euros = (c: number) => `${Math.round(c / 100).toLocaleString("fr-FR")} €`;
const typed = (c: number) => String(Math.round(c / 100));

/** Le relevé de la banque : une fois déposé, l'application y lit le solde, les salaires et les charges. */
export function StatementDrop({ children }: { children?: React.ReactNode }) {
  const [busy, setBusy] = useState(false), file = useRef<HTMLInputElement>(null);
  return (
    <div onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = file.current; if (f && e.dataTransfer.files.length) { f.files = e.dataTransfer.files; f.form?.requestSubmit(); } }}>
      <ActionForm action={async (prev, fd) => { setBusy(true); try { return await cashStatementAction(prev, fd); } finally { setBusy(false); } }} hideSubmit>
        <label className="ask-line press flex cursor-pointer items-center gap-4 rounded-2xl p-4 focus-within:outline-2 focus-within:outline-accent sm:p-5">
          <span aria-hidden className="tile-module flex h-12 w-12 shrink-0 items-center justify-center rounded-xl">{busy ? <LoaderCircle size={24} className="animate-spin" /> : <FileUp size={24} />}</span>
          <span className="min-w-0"><span className="block text-lg font-semibold">{busy ? "Je lis votre relevé…" : "Déposer mon relevé de banque"}</span><span className="block text-[15px] text-ink-2">{children ?? "Le fichier CSV ou OFX du site de votre banque. Votre solde se met à jour, et les factures payées sont reconnues."}</span></span>
          <input ref={file} type="file" name="file" accept=".csv,.ofx,.qfx,text/csv" disabled={busy} onChange={(e) => { if (e.target.files?.length) e.target.form?.requestSubmit(); }} className="sr-only" />
        </label>
      </ActionForm>
    </div>
  );
}

function Line({ title, value, why, children, open, toggle }: { title: string; value: string; why: string; children?: React.ReactNode; open?: boolean; toggle?: () => void }) {
  return (
    <li className="py-3.5">
      <div className="flex items-start gap-3">
        <Check size={20} aria-hidden className="mt-0.5 shrink-0 text-ok" />
        <div className="min-w-0 flex-1"><p className="flex flex-wrap items-baseline justify-between gap-x-3 text-[17px]"><span className="text-ink-2">{title}</span><span className="font-semibold tabular-nums">{value}</span></p><p className="mt-0.5 text-[15px] text-ink-2">{why}</p></div>
        {toggle && <button type="button" onClick={toggle} aria-expanded={open} className="press -my-1.5 min-h-10 shrink-0 rounded-lg px-2 text-[15px] font-medium text-accent hover:bg-soft">{open ? "Fermer" : "Corriger"}</button>}
      </div>
      {children && <div hidden={!open} className="mt-3 pl-8">{children}</div>}
    </li>
  );
}

const PAY_WHY = { bank: "Lus sur votre relevé.", team: "D'après les fiches de votre équipe, 35 h par semaine. Ils suivront si quelqu'un arrive ou part.", clock: "D'après les heures pointées.", none: "Je n'ai trouvé aucun salarié avec un coût horaire.", you: "" };

/** Première prévision : tout ce que l'application sait est déjà rempli. Il ne reste que le solde, ou rien avec un relevé. */
export function CashGuide({ today, payroll, fixed, fixedFrom, vat: vatSeen, vatExempt, canImport }: { today: string; payroll: { cents: number; from: keyof typeof PAY_WHY }; fixed: { label: string; cents: number; day: number }[]; fixedFrom: "bank" | "expenses" | null; vat: "monthly" | "quarterly" | null; vatExempt: boolean; canImport: boolean }) {
  const [balance, setBalance] = useState(""), [open, setOpen] = useState<string | null>(null);
  const [pay, setPay] = useState(payroll.from === "bank" ? typed(payroll.cents) : ""), [vat, setVat] = useState<string>(vatExempt ? "none" : (vatSeen ?? "monthly"));
  const names = [...fixed.map((f) => f.label), ...CHARGE_KINDS.map(([k]) => k).filter((k) => !fixed.some((f) => f.label === k))];
  const [charges, setCharges] = useState<Record<string, string>>(() => Object.fromEntries(fixed.map((f) => [f.label, typed(f.cents)])));
  const amount = (s: string) => { const n = parseNum(s); return s.trim() && Number.isFinite(n) ? n : 0; };
  const sum = names.reduce((s, n) => s + amount(charges[n] ?? "") * 100, 0), toggle = (k: string) => setOpen(open === k ? null : k);
  const euro = (label: string, value: string, change: (v: string) => void, extra?: React.InputHTMLAttributes<HTMLInputElement>) => (
    <span className="relative block"><input aria-label={label} inputMode="decimal" autoComplete="off" value={value} onChange={(e) => change(e.target.value)} className={`${field} pr-10 tabular-nums`} {...extra} /><span aria-hidden className="absolute inset-y-0 right-4 flex items-center text-lg text-ink-2">€</span></span>
  );
  return (
    <>
      <h2 className="text-2xl font-semibold leading-tight tracking-[-0.03em] text-balance md:text-[2rem]">J&apos;ai presque tout. Il me manque votre solde.</h2>
      {canImport && <div className="mt-5"><StatementDrop>Le fichier CSV ou OFX du site de votre banque. J&apos;y lis le solde, les salaires et les charges : vous n&apos;avez rien à taper.</StatementDrop></div>}
      <ActionForm action={saveCashAction} hideSubmit>
        <input type="hidden" name="balanceOn" value={today} /><input type="hidden" name="payroll" value={pay} /><input type="hidden" name="vatMode" value={vat} />
        {names.filter((n) => amount(charges[n] ?? "") > 0).map((n) => <span key={n} hidden><input type="hidden" name="fixedLabel" value={n} /><input type="hidden" name="fixedAmount" value={charges[n]} /><input type="hidden" name="fixedDay" value={fixed.find((f) => f.label === n)?.day ?? 5} /></span>)}
        <label className="mt-5 block max-w-sm"><span className="mb-2 block text-[17px] font-medium">{canImport ? "Ou écrivez ce que votre banque affiche aujourd'hui" : "Ce que votre banque affiche aujourd'hui"}</span>{euro("Solde de votre compte", balance, setBalance, { name: "balance", placeholder: "12 500", required: true })}</label>
        <h3 className="mt-7 text-lg font-semibold">Le reste, je l&apos;ai déjà rempli</h3>
        <ul className="mt-1 divide-y divide-line">
          <Line title="Salaires et cotisations" value={amount(pay) || payroll.cents ? `${euros(amount(pay) * 100 || payroll.cents)} par mois` : "Aucun"} why={pay && payroll.from !== "bank" ? "Le montant que vous avez donné." : PAY_WHY[payroll.from]} open={open === "pay"} toggle={() => toggle("pay")}>
            <div className="max-w-sm">{euro("Salaires et cotisations par mois", pay, setPay, { placeholder: payroll.cents ? typed(payroll.cents) : "6 800" })}</div>
          </Line>
          <Line title="Charges de chaque mois" value={sum ? `${euros(sum)} par mois` : "D'après vos dépenses"} why={sum ? (fixedFrom === "bank" ? "Les prélèvements qui reviennent sur votre relevé." : fixedFrom === "expenses" ? "Les dépenses qui reviennent chaque mois." : "Les montants que vous avez donnés.") : "Je pars de la moyenne de vos dépenses enregistrées. Loyer, assurances : ajoutez-les seulement si elles n'y sont pas."} open={open === "fixed"} toggle={() => toggle("fixed")}>
            <ul className="grid gap-3 sm:grid-cols-2">{names.map((n) => <li key={n}><span className="mb-1.5 block text-[15px] font-medium">{n}</span>{euro(`${n}, par mois`, charges[n] ?? "", (v) => setCharges({ ...charges, [n]: v }))}</li>)}</ul>
          </Line>
          {!vatExempt && (
            <Line title="TVA" value={VAT_TEXT[vat]} why={vatSeen === vat ? "Le rythme de vos paiements sur le relevé. Le montant vient de vos factures." : "Le montant se calcule seul, d'après vos factures et vos achats."} open={open === "vat"} toggle={() => toggle("vat")}>
              <div className="grid gap-3 sm:grid-cols-3">{VAT.map(([k, l]) => <button key={k} type="button" aria-pressed={vat === k} onClick={() => setVat(k)} className="press min-h-12 rounded-[14px] border border-line-2 px-3 text-base font-semibold hover:bg-soft aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-paper">{l}</button>)}</div>
            </Line>
          )}
        </ul>
        <button className={`${main} mt-5`}>C&apos;est bon, voir ma prévision <ArrowRight size={20} aria-hidden /></button>
      </ActionForm>
    </>
  );
}

/** Après un relevé : ce que l'application a compris, à confirmer d'un geste. La correction se fait dans « Mettre à jour mon solde ». */
export function CashFound({ payroll, fixed, vat, balance }: { payroll: number; fixed: { label: string; cents: number }[]; vat: string; balance: string }) {
  return (
    <section className="card mb-5 p-5 sm:p-7" aria-labelledby="compris">
      <h2 id="compris" className="text-2xl font-semibold tracking-[-0.03em]">Votre prévision est prête. C&apos;est juste ?</h2>
      <p className="mt-1 text-[17px] text-ink-2">Je l&apos;ai remplie avec votre relevé.</p>
      <ul className="mt-3 grid gap-x-10 divide-y divide-line md:grid-cols-2 md:divide-y-0">
        <Line title="Sur votre compte" value={balance} why="Le solde du relevé, puis vos encaissements et vos dépenses depuis." />
        <Line title="Salaires et cotisations" value={payroll ? `${euros(payroll)} par mois` : "Aucun"} why={payroll ? "La paie, l'Urssaf et les caisses, au milieu de vos derniers mois." : "Je n'en ai pas vu sur le relevé ni dans votre équipe."} />
        <Line title="Charges de chaque mois" value={fixed.length ? `${euros(fixed.reduce((s, f) => s + f.cents, 0))} par mois` : "D'après vos dépenses"} why={fixed.length ? fixed.map((f) => `${f.label} ${euros(f.cents)}`).join(", ") : "Aucun prélèvement ne revient chaque mois sur ce relevé."} />
        {vat !== "none" && <Line title="TVA" value={VAT_TEXT[vat]} why="Le montant se calcule seul, d'après vos factures et vos achats." />}
      </ul>
      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2"><ActionForm action={confirmCashAction} hideSubmit><button className={main}>Oui, c&apos;est juste</button></ActionForm><p className="text-[15px] text-ink-2">Sinon, « Mettre à jour mon solde » en haut de la page corrige tout.</p></div>
    </section>
  );
}
