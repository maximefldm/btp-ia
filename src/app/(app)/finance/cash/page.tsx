import Link from "@/components/link";
import { ArrowDownRight, ArrowUpRight, TriangleAlert, TrendingDown, Wallet } from "lucide-react";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { cashKnown, cashPlan } from "@/server/services/cash";
import { AddPanel } from "@/components/add-panel";
import { CashFound, CashGuide, StatementDrop } from "@/components/cash-guide";
import { MoneyCurve } from "@/components/money-curve";
import { CashSettingsForm } from "@/components/cash-settings";
import { Card, LinkButton, PageHeader, Stat } from "@/components/ui";
import { dateFr } from "@/lib/format";

export const metadata = { title: "Trésorerie" };

/** Une prévision se lit à l'euro : les centimes donneraient une fausse précision. */
const euros = (c: number) => `${Math.round(c / 100).toLocaleString("fr-FR").replace("-", "−")} €`;
const day = (d: string) => dateFr(d, { day: "numeric", month: "long" });
const short = (d: string) => dateFr(d, { day: "numeric", month: "short" });

export default async function CashPage() {
  const ctx = await requireCtx();
  const p = await cashPlan(ctx);
  const manage = ["owner", "admin"].includes(ctx.role);
  const alarm = p.configured ? (p.likely.firstNegative ? { sure: true, on: p.likely.firstNegative } : p.careful.firstNegative ? { sure: false, on: p.careful.firstNegative } : null) : null;
  const chaseSum = p.chase.reduce((s, c) => s + c.cents, 0);
  const billSum = p.toBill.reduce((s, c) => s + c.cents, 0);
  const inSum = p.weeks.reduce((s, w) => s + w.inCents, 0);
  const outSum = p.weeks.reduce((s, w) => s + w.outCents, 0);
  const known = manage && !p.configured ? await cashKnown(ctx) : null;
  const vatExempt = !!ctx.settings.legal?.vatExempt;
  const canImport = manage && can(ctx, "payments.write");
  const settings = manage && (
    <>
    {canImport && <div className="mb-6"><StatementDrop /></div>}
    <CashSettingsForm key={JSON.stringify(p.settings)} initial={p.settings} today={p.today} balanceCents={p.configured ? p.balanceCents : null} payrollHint={p.payrollEstimated && p.payrollCents ? euros(p.payrollCents) : null} vatExempt={vatExempt} />
    </>
  );
  return (
    <>
      <PageHeader title="Trésorerie" subtitle="L'argent sur votre compte, jour par jour. Trois mois devant vous." actions={<><LinkButton href="/finance/simulateur" variant="primary">Et si… ?</LinkButton>{p.configured && settings && <AddPanel label="Mettre à jour mon solde" title="Solde, salaires et charges" variant="secondary" icon={<Wallet size={17} aria-hidden />}>{settings}</AddPanel>}<LinkButton href="/finance">Finances</LinkButton></>} />
      {!p.configured && (manage ? (
        <section className="card mb-5 grid overflow-hidden lg:grid-cols-[1fr_minmax(0,1.6fr)]">
          <div className="photo relative h-36 lg:h-full lg:min-h-96">
            {/* eslint-disable-next-line @next/next/no-img-element -- photo fournie avec l'application. */}
            <img src="/site-artisan/menuisier.webp" alt="" className="absolute inset-0 h-full w-full object-cover" />
          </div>
          <div className="p-5 sm:p-8"><CashGuide today={p.today} payroll={known?.payroll ? { cents: known.payroll.cents, from: "bank" } : { cents: p.payrollCents ?? 0, from: p.payrollFrom }} fixed={known?.fixed ?? []} fixedFrom={known?.fixedFrom ?? null} vat={known?.vat ?? null} vatExempt={vatExempt} canImport={canImport} /></div>
        </section>
      ) : <p className="mb-4 rounded-xl border border-line bg-soft px-4 py-3 text-[15px]">Le solde du compte manque. Seul le patron ou un administrateur peut le donner.</p>)}
      {p.settings?.auto && manage && <CashFound payroll={p.payrollCents ?? 0} fixed={p.settings.fixed} vat={p.settings.vat} balance={euros(p.balanceCents)} />}
      {alarm && (
        <div role="status" className={`mb-4 flex items-start gap-3 rounded-xl border px-4 py-3 text-sm ${alarm.sure ? "border-danger-line bg-danger-soft" : "border-warn-line bg-warn-soft"}`}>
          <TriangleAlert size={18} className={`mt-0.5 shrink-0 ${alarm.sure ? "text-danger" : "text-warn"}`} aria-hidden />
          <p>
            <strong>{alarm.sure ? `Votre compte passerait sous zéro le ${day(alarm.on)}.` : `Si vos clients paient en retard, votre compte passerait sous zéro le ${day(alarm.on)}.`}</strong>{" "}
            {chaseSum + billSum > 0 ? `Vous pouvez aller chercher ${euros(chaseSum + billSum)} dès maintenant : voir ci-dessous.` : "Décalez une dépense ou parlez-en à votre banque avant cette date."}
          </p>
        </div>
      )}
      <div className="mb-4">
        <MoneyCurve title={p.configured ? "Votre argent en banque" : "Ce qui va entrer et sortir, en partant de zéro"} relative={!p.configured} main={{ label: "Le plus probable", days: p.likely.days }} worse={{ label: "Si vos clients paient en retard", days: p.careful.days }} compare={p.signed ? { label: "Avec les devis en attente", days: p.signed.days } : undefined} />
      </div>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Aujourd'hui" icon={<Wallet size={14} aria-hidden />} value={p.configured ? euros(p.balanceCents) : "—"} hint={p.configured ? (p.bankUntil ? `relevé importé jusqu'au ${short(p.bankUntil)}` : `solde saisi le ${short(p.settings!.balanceOn)}, suit vos encaissements et vos dépenses`) : "solde à renseigner"} />
        <Stat label="Point le plus bas" icon={<TrendingDown size={14} aria-hidden />} tone={p.configured && p.likely.low.balance < 0 ? "danger" : undefined} value={euros(p.likely.low.balance)} hint={`le ${day(p.likely.low.date)}`} />
        <Stat label="Entrées prévues" icon={<ArrowUpRight size={14} aria-hidden />} value={euros(inSum)} hint="sur 13 semaines" />
        <Stat label="Sorties prévues" icon={<ArrowDownRight size={14} aria-hidden />} value={euros(outSum)} hint="sur 13 semaines" />
      </div>
      <div className="mb-4 grid items-start gap-4 lg:grid-cols-2">
          <Card title={chaseSum ? `À relancer · ${euros(chaseSum)}` : "À relancer"}>
            {p.chase.length ? (
              <ul className="divide-y divide-line text-sm">
                {p.chase.map((c) => (
                  <li key={c.id}><Link href={`/invoices/${c.id}`} className="flex items-baseline justify-between gap-3 py-2 hover:underline"><span className="min-w-0"><span className="font-medium">{c.client}</span><span className="block text-xs text-danger">{c.number} · {c.days} jour{c.days > 1 ? "s" : ""} de retard</span></span><span className="shrink-0 font-semibold tabular-nums">{euros(c.cents)}</span></Link></li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted">Aucune facture en retard.</p>}
          </Card>
          <Card title={billSum ? `Fait, pas encore facturé · ${euros(billSum)}` : "Fait, pas encore facturé"}>
            {p.toBill.length ? (
              <ul className="divide-y divide-line text-sm">
                {p.toBill.map((c) => (
                  <li key={c.quoteId}><Link href={can(ctx, "invoices.write") ? `/quotes/${c.quoteId}/progress` : `/quotes/${c.quoteId}`} className="flex items-baseline justify-between gap-3 py-2 hover:underline"><span className="min-w-0"><span className="font-medium">{c.client}</span><span className="block text-xs text-muted">Devis {c.number} · chantier à {c.progress} %</span></span><span className="shrink-0 font-semibold tabular-nums">{euros(c.cents)}</span></Link></li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted">Tout le travail avancé est facturé.</p>}
          </Card>
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <Card title="Semaine par semaine" className="lg:col-span-2">
          <div className="grid grid-cols-[minmax(0,1fr)_6rem_6rem_6rem] gap-2 border-b border-line pb-2 text-right text-xs text-muted max-sm:hidden"><span className="text-left">Semaine</span><span>Entrées</span><span>Sorties</span><span>Solde en fin</span></div>
          {p.weeks.map((w) => (
            <details key={w.from} className="border-b border-line last:border-0">
              <summary className="grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-0.5 py-2.5 text-sm tabular-nums hover:bg-soft sm:grid-cols-[minmax(0,1fr)_6rem_6rem_6rem] sm:text-right">
                <span className="text-left font-medium">{short(w.from)} au {short(w.to)}</span>
                <span className={`text-right font-semibold sm:order-last ${p.configured && w.endCents < 0 ? "text-danger" : ""}`}>{euros(w.endCents)}</span>
                <span className="text-left text-xs text-ink-2 sm:text-right sm:text-sm">{w.inCents ? `+ ${euros(w.inCents)}` : "—"}</span>
                <span className="text-right text-xs text-ink-2 sm:text-sm">{w.outCents ? `− ${euros(w.outCents)}` : "—"}</span>
              </summary>
              <ul className="mb-3 space-y-1 rounded-lg bg-soft px-3 py-2 text-sm">
                {w.flows.map((f, i) => (
                  <li key={i} className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0"><span className="mr-2 text-xs text-muted">{short(f.date)}</span>{f.href ? <Link href={f.href} className="hover:underline">{f.label}</Link> : f.label}</span>
                    <span className="shrink-0 tabular-nums">{f.cents > 0 ? "+" : "−"} {euros(Math.abs(f.cents))}</span>
                  </li>
                ))}
                {!w.flows.length && <li className="text-muted">Aucun mouvement prévu.</li>}
                {p.configured && w.lowCents < Math.min(w.endCents, 0) && <li className="text-xs text-danger">Au plus bas dans la semaine : {euros(w.lowCents)}</li>}
              </ul>
            </details>
          ))}
        </Card>
          <Card title="Comment c'est calculé">
            <ul className="list-disc space-y-1.5 pl-4 text-xs text-ink-2">
              {p.assumptions.map((a) => <li key={a}>{a}.</li>)}
              <li>Scénario prudent : trois semaines de retard de plus, les factures en retard de plus de 60 jours ne rentrent pas, dépenses 10 % plus élevées.</li>
              {p.pendingQuotes.count > 0 && <li>Devis en attente : {p.pendingQuotes.count}, comptés à {Math.round(p.pendingQuotes.winRate * 100)} % ({p.pendingQuotes.estimated ? "valeur par défaut, faute d'historique" : "votre taux de signature"}), coût des travaux déduit.</li>}
              <li>C&apos;est une prévision, pas une garantie. L&apos;impôt sur les sociétés et les emprunts non saisis ne sont pas comptés.</li>
            </ul>
          </Card>
      </div>
    </>
  );
}
