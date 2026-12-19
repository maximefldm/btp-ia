import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { can, grantOf } from "@/server/permissions";
import { cashForecast, listExpenses, periodSummary, siteProfitability } from "@/server/services/finance";
import { listSites } from "@/server/services/sites";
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

export const metadata = { title: "Finances" };

export default async function FinancePage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const ctx = await requireCtx();
  const sp = await searchParams;
  const now = new Date();
  const from = sp.from ?? new Date(now.getFullYear(), now.getMonth(), 1).toLocaleDateString("sv-SE");
  const to = sp.to ?? now.toLocaleDateString("sv-SE");
  const presets = financePresets(now);
  const [sum, forecast, sites, expenses] = await Promise.all([periodSummary(ctx, from, to), cashForecast(ctx, 60), listSites(ctx, {}), can(ctx, "expenses.read") ? listExpenses(ctx, { from, to }) : Promise.resolve([])]);
  const profits = await Promise.all(sites.slice(0, 30).map((s) => siteProfitability(ctx, s.id).catch(() => null)));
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
        {grantOf(ctx, "finance.read")?.scope === "all" && can(ctx, "payments.write") && (
          <Link href="/finance/bank" className="press rounded-lg border border-line bg-paper px-3 py-2 text-sm">
            Rapprochement bancaire
          </Link>
        )}
      </form>
      <div className="mb-2 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Facturé HT" value={euros(sum.invoicedHtCents)} hint={`${sum.invoicesCount} facture(s)`} />
        <Stat label="Encaissé" value={euros(sum.collectedCents)} />
        <Stat label="Dépenses HT + main-d'œuvre" value={euros(sum.expensesHtCents + sum.laborCostCents)} hint={`dont MO ${euros(sum.laborCostCents)}`} />
        <Stat label="Marge sur facturé" value={euros(sum.grossMarginOnInvoicedCents)} tone={sum.grossMarginOnInvoicedCents < 0 ? "danger" : "ok"} hint={`Résultat de trésorerie ${euros(sum.cashResultCents)}`} />
      </div>
      <p className="mb-4 text-xs text-muted">Hypothèses : {sum.assumptions.join(" ; ")}.{sum.missing.length ? <span className="text-warn"> Données manquantes : {sum.missing.join(" ; ")}.</span> : null}</p>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Rentabilité par chantier" className="lg:col-span-2">
          <Table head={["Chantier", "Prévu HT", "Marge prévue", "Coûts réels", "Marge réelle"]}>
            {profits.filter(Boolean).map((p) => (
              <tr key={p!.site.id}>
                <Td><Link href={`/sites/${p!.site.id}`} className="hover:underline">{p!.site.name}</Link></Td>
                <Td className="tabular-nums">{euros(p!.planned.revenueHtCents)}</Td>
                <Td className="tabular-nums">{p!.planned.marginRate != null ? `${euros(p!.planned.marginCents)} (${Math.round(p!.planned.marginRate * 100)} %)` : "—"}</Td>
                <Td className="tabular-nums">{euros(p!.actual.totalCostCents)}</Td>
                <Td className={`tabular-nums ${p!.actual.marginCents < 0 ? "text-danger" : ""}`}>{p!.actual.marginRate != null ? `${euros(p!.actual.marginCents)} (${Math.round(p!.actual.marginRate * 100)} %)` : "—"}</Td>
              </tr>
            ))}
          </Table>
        </Card>
        <div className="space-y-4">
          <Card title="Trésorerie à 60 jours">
            <div className="text-sm">Encaissements attendus : <span className="font-semibold">{euros(forecast.expectedInflowCents)}</span></div>
            <div className="text-sm">Décaissements estimés : <span className="font-semibold">{euros(forecast.estimatedOutflowCents)}</span></div>
            <p className="mt-2 text-xs text-muted">{forecast.assumptions.join(" ; ")}</p>
          </Card>
          {can(ctx, "expenses.write") && (
            <Card title="Enregistrer une dépense">
              <ActionForm action={createExpenseAction} className="space-y-2">
                <Field label="Libellé" name="label" required />
                <Select label="Chantier" name="siteId" options={[{ value: "", label: "— Frais généraux —" }, ...sites.map((s) => ({ value: s.id, label: s.name }))]} />
                <Select label="Catégorie" name="category" options={[["material", "Matériaux"], ["subcontracting", "Sous-traitance"], ["equipment", "Matériel / location"], ["fuel", "Carburant"], ["other", "Autre"]].map(([value, label]) => ({ value, label }))} />
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Montant HT (€)" name="amount" inputMode="decimal" required />
                  <Field label="TVA (€)" name="vat" inputMode="decimal" />
                </div>
                <Field label="Date" name="spentOn" type="date" />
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
