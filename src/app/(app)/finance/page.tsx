import Link from "@/components/link";
import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { can, grantOf } from "@/server/permissions";
import { canSeeCash, cashPlan } from "@/server/services/cash";
import { listExpenses, monthlySeries, periodSummary, siteProfitabilities } from "@/server/services/finance";
import { AreaChart, Bars, Legend, Measure, PALETTE, Progress, Sparkline, Trend } from "@/components/charts";
import { Banknote, CircleDollarSign, Receipt, TrendingUp } from "lucide-react";
import { listSites } from "@/server/services/sites";
import { Asks } from "@/components/asks";
import { firstOf } from "@/lib/ask-quick";
import { ActionForm } from "@/components/action-form";
import { Card, Field, PageHeader, Select, Stat, Table, Td } from "@/components/ui";
import { dateFr, euros } from "@/lib/format";
import { createExpenseAction } from "@/app/_actions/billing";

/** Raccourcis de période : rapports du jour, de la semaine, du mois. */
function financePresets(now: Date) {
  const d = (x: Date) => x.toLocaleDateString("sv-SE");
  const today = new Date(now);
  const monday = new Date(now);
  monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  const lastMonday = new Date(monday);
  lastMonday.setDate(monday.getDate() - 7);
  const lastSunday = new Date(monday);
  lastSunday.setDate(monday.getDate() - 1);
  const firstPrev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const lastPrev = new Date(now.getFullYear(), now.getMonth(), 0);
  return [
    { label: "Aujourd'hui", from: d(today), to: d(today) },
    { label: "Cette semaine", from: d(monday), to: d(today) },
    { label: "Semaine dernière", from: d(lastMonday), to: d(lastSunday) },
    { label: "Mois dernier", from: d(firstPrev), to: d(lastPrev) },
  ];
}

const LINES = [{ key: "inv", label: "Facturé HT", color: PALETTE.revenue }, { key: "col", label: "Encaissé", color: PALETTE.collected }, { key: "exp", label: "Dépenses HT", color: PALETTE.expenses }];

const EXPENSE_KINDS = [["material", "Matériaux"], ["subcontracting", "Sous-traitance"], ["equipment", "Matériel / location"], ["fuel", "Carburant"], ["other", "Autre"]].map(([value, label]) => ({ value, label }));

export const metadata = { title: "Finances" };

export default async function FinancePage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const ctx = await requireCtx();
  requirePage(ctx, "finance.read");
  const sp = await searchParams;
  const now = new Date();
  const from = sp.from ?? new Date(now.getFullYear(), now.getMonth(), 1).toLocaleDateString("sv-SE");
  const to = sp.to ?? now.toLocaleDateString("sv-SE");
  const presets = financePresets(now);
  const [sum, cash, sites, expenses, series] = await Promise.all([periodSummary(ctx, from, to), canSeeCash(ctx) ? cashPlan(ctx) : null, listSites(ctx, {}), can(ctx, "expenses.read") ? listExpenses(ctx, { from, to }) : Promise.resolve([]), grantOf(ctx, "finance.read")?.scope === "all" ? monthlySeries(ctx, 6).catch(() => null) : Promise.resolve(null)]);
  const sv = (k: "invoicedHtCents" | "collectedCents" | "expensesHtCents") => series?.map((m) => m[k]) ?? [];
  const last = series?.at(-1);
  const prev = series?.at(-2);
  const costs = sum.expensesHtCents + sum.laborCostCents;
  const costParts = [{ label: "Main-d'œuvre", value: sum.laborCostCents, color: PALETTE.revenue }, { label: "Dépenses HT", value: sum.expensesHtCents, color: PALETTE.expenses }];
  const profits = await siteProfitabilities(ctx, sites.slice(0, 30).map((s) => s.id)).catch(() => []);
  return (
    <>
      <PageHeader title="Finances" subtitle="Chiffres calculés uniquement à partir des données enregistrées." />
      <form className="mb-4 flex flex-wrap items-end gap-2">
        <Field label="Du" name="from" type="date" defaultValue={from} />
        <Field label="Au" name="to" type="date" defaultValue={to} />
        <button className="press rounded-lg border border-line bg-paper px-3 py-2 text-sm">Calculer</button>
        {presets.map((pr) => (
          <Link key={pr.label} href={`/finance?from=${pr.from}&to=${pr.to}`} className="rounded-lg px-2 py-2 text-sm text-muted hover:text-ink">{pr.label}</Link>
        ))}
        {grantOf(ctx, "finance.read")?.scope === "all" && (
          <a href={`/api/export/fec?from=${from}&to=${to}`} className="press rounded-lg border border-line bg-paper px-3 py-2 text-sm" title="Fichier des écritures comptables pour votre expert-comptable">
            Export comptable (FEC)
          </a>
        )}
        {grantOf(ctx, "finance.read")?.scope === "all" && (
          <a href={`/api/export/payments?from=${from}&to=${to}`} className="press rounded-lg border border-line bg-paper px-3 py-2 text-sm" title="Paiements enregistrés, avec leur empreinte. À télécharger chaque année et à garder 6 ans.">
            Journal des paiements
          </a>
        )}
        {grantOf(ctx, "finance.read")?.scope === "all" && can(ctx, "payments.write") && (
          <Link href="/finance/bank" className="press rounded-lg border border-line bg-paper px-3 py-2 text-sm">
            Rapprochement bancaire
          </Link>
        )}
      </form>
      <div className="mb-2 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Facturé HT" icon={<CircleDollarSign size={14} aria-hidden />} value={euros(sum.invoicedHtCents)} visual={<Sparkline values={sv("invoicedHtCents")} color={PALETTE.revenue} label="Facturé HT, 6 derniers mois" />} hint={last ? <Trend current={last.invoicedHtCents} previous={prev?.invoicedHtCents ?? 0} /> : `${sum.invoicesCount} facture(s)`} />
        <Stat label="Encaissé" icon={<Banknote size={14} aria-hidden />} value={euros(sum.collectedCents)} visual={<Sparkline values={sv("collectedCents")} color={PALETTE.collected} label="Encaissé, 6 derniers mois" />} hint={last ? <Trend current={last.collectedCents} previous={prev?.collectedCents ?? 0} /> : undefined} />
        <Stat label="Dépenses HT + main-d'œuvre" icon={<Receipt size={14} aria-hidden />} value={euros(sum.expensesHtCents + sum.laborCostCents)} visual={<Sparkline values={sv("expensesHtCents")} color={PALETTE.expenses} label="Dépenses HT, 6 derniers mois" />} hint={last ? <Trend current={last.expensesHtCents} previous={prev?.expensesHtCents ?? 0} invert /> : `dont MO ${euros(sum.laborCostCents)}`} />
        <Stat label="Marge sur facturé" icon={<TrendingUp size={14} aria-hidden />} value={euros(sum.grossMarginOnInvoicedCents)} tone={sum.grossMarginOnInvoicedCents < 0 ? "danger" : "ok"} hint={`Résultat de trésorerie ${euros(sum.cashResultCents)}`} />
      </div>
      <p className="mb-4 text-xs text-muted">Hypothèses : {sum.assumptions.join(" ; ")}.{sum.missing.length ? <span className="text-warn"> Données manquantes : {sum.missing.join(" ; ")}.</span> : null}</p>

      <div className="grid gap-4 lg:grid-cols-3">
        {series && (
          <Card title="Activité sur 6 mois" className="lg:col-span-2" actions={<Legend series={LINES} />}>
            <AreaChart data={series.map((m) => ({ month: m.month, values: { inv: m.invoicedHtCents, col: m.collectedCents, exp: m.expensesHtCents } }))} series={LINES} />
          </Card>
        )}
        {series && (
          <Card title="Coûts de la période">
            <Measure label={`Coûts ${euros(costs)} pour ${euros(sum.invoicedHtCents)} facturés`} parts={costParts} max={Math.max(costs, sum.invoicedHtCents) * 1.05} mark={sum.invoicedHtCents || null} markLabel={`facturé : ${euros(sum.invoicedHtCents)}`} />
            <dl className="mt-4 space-y-2 text-sm">
              {costParts.map((c) => <div key={c.label} className="flex items-center gap-2"><span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: c.color }} /><dt>{c.label}</dt><dd className="ml-auto font-semibold tabular-nums">{euros(c.value)}</dd></div>)}
            </dl>
            {sum.invoicedHtCents > 0 && <p className={`mt-3 text-sm font-medium ${costs > sum.invoicedHtCents ? "text-danger" : ""}`}>{costs > sum.invoicedHtCents ? "Les coûts dépassent ce qui est facturé." : `Les coûts représentent ${Math.round((costs / sum.invoicedHtCents) * 100)} % de ce qui est facturé.`}</p>}
          </Card>
        )}
        <Card title="Rentabilité par chantier" className="lg:col-span-2">
          <Table head={["Chantier", "Avancement", "Prévu HT", "Marge prévue", "Coûts réels", "Budget consommé", "Marge réelle"]}>
            {profits.map((p) => (
              <tr key={p!.site.id}>
                <Td><Link href={`/sites/${p!.site.id}`} className="hover:underline">{p!.site.name}</Link></Td>
                <Td><span className="flex items-center gap-1.5 whitespace-nowrap text-xs tabular-nums text-muted"><Progress value={p!.site.progress} className="w-14" />{p!.site.progress} %</span></Td>
                <Td className="tabular-nums">{euros(p!.planned.revenueHtCents)}</Td>
                <Td className="tabular-nums">{p!.planned.marginRate != null ? `${euros(p!.planned.marginCents)} (${Math.round(p!.planned.marginRate * 100)} %)` : "—"}</Td>
                <Td className="tabular-nums">{euros(p!.actual.totalCostCents)}</Td>
                <Td>{p!.budgetUsedRate != null ? <span className="flex items-center gap-1.5 whitespace-nowrap text-xs tabular-nums"><Progress value={p!.budgetUsedRate * 100} className="w-14" color={p!.budgetUsedRate >= 1 ? PALETTE.danger : p!.budgetUsedRate >= 0.8 ? PALETTE.warn : PALETTE.ok} label={`Budget consommé ${Math.round(p!.budgetUsedRate * 100)} %`} />{Math.round(p!.budgetUsedRate * 100)} %</span> : <span className="text-xs text-muted">pas de budget</span>}</Td>
                <Td className={`tabular-nums ${p!.actual.marginRate == null ? "" : p!.actual.marginCents < 0 ? "text-danger" : "text-ok"}`}>{p!.actual.marginRate != null ? `${euros(p!.actual.marginCents)} (${Math.round(p!.actual.marginRate * 100)} %)` : "—"}</Td>
              </tr>
            ))}
          </Table>
        </Card>
        <div className="space-y-4">
          {cash && (
            <Card title="Trésorerie à 13 semaines" actions={<Link href="/finance/cash" className="text-xs text-accent hover:underline">Voir le détail</Link>}>
              {cash.configured ? (
                <>
                  <div className={`text-2xl font-semibold tabular-nums ${cash.likely.low.balance < 0 ? "text-danger" : ""}`}>{euros(cash.likely.low.balance)}</div>
                  <p className="mt-1 text-sm">Point le plus bas, le {dateFr(cash.likely.low.date)}. Aujourd&apos;hui : {euros(cash.balanceCents)}.</p>
                  {!cash.likely.firstNegative && cash.careful.firstNegative && <p className="mt-1 text-sm text-warn">Sous zéro le {dateFr(cash.careful.firstNegative)} si les clients paient en retard.</p>}
                </>
              ) : (
                <p className="text-sm">Indiquez le solde de votre compte pour voir, jour par jour, l&apos;argent disponible. <Link href="/finance/cash" className="underline">Commencer</Link></p>
              )}
            </Card>
          )}
          {can(ctx, "expenses.write") && (
            <Card title="Enregistrer une dépense" actions={<Link href="/finance/receipt" className="press rounded-lg border border-line bg-paper px-2.5 py-1 text-xs font-medium">Photo du ticket</Link>}>
              <ActionForm action={createExpenseAction} hideSubmit>
                <Asks submit="Enregistrer" asks={[
                  { q: "Combien ?", fields: <><Field label="Montant HT (€)" name="amount" inputMode="decimal" required /><Field label="TVA (€)" name="vat" inputMode="decimal" /></> },
                  { q: "Pour acheter quoi ?", bare: true, fields: <Field label="Libellé" name="label" required placeholder="Colle carrelage" /> },
                  { q: "Quel genre de dépense ?", bare: true, quick: [{ name: "category", options: EXPENSE_KINDS, only: true, go: true }], fields: <Select label="Catégorie" name="category" options={EXPENSE_KINDS} /> },
                  { q: "Pour quel chantier ?", why: "Sans date, je note aujourd'hui.", quick: [{ name: "siteId", options: firstOf(sites.map((s) => ({ value: s.id, label: s.name }))) }], fields: <><Select label="Chantier" name="siteId" options={[{ value: "", label: "Frais généraux" }, ...sites.map((s) => ({ value: s.id, label: s.name }))]} /><Field label="Date" name="spentOn" type="date" /></> },
                ]} />
              </ActionForm>
            </Card>
          )}
        </div>
        {expenses.length > 0 && (
          <Card title="Dépenses de la période" className="lg:col-span-3">
            <Table head={["Date", "Libellé", "Chantier", "HT"]}>
              {expenses.map((e) => <tr key={e.e.id}><Td>{dateFr(e.e.spentOn)}</Td><Td>{e.e.label}</Td><Td>{e.siteName ?? "Frais généraux"}</Td><Td className="tabular-nums">{euros(e.e.amountHtCents)}</Td></tr>)}
            </Table>
          </Card>
        )}
      </div>
    </>
  );
}
