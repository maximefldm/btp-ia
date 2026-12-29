import Link from "@/components/link";
import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { canCapacity } from "@/server/services/capacity";
import { canSimulate, getScenarios, listScenarios, type SimResult } from "@/server/services/simulations";
import { ActionForm } from "@/components/action-form";
import { Simulator } from "@/components/simulator";
import { Card, Field, PageHeader, Table, Td } from "@/components/ui";
import { deleteScenarioAction, saveScenarioAction, simulateAction } from "@/app/_actions/simulations";
import { dateFr, fmtMetric } from "@/lib/format";

export const metadata = { title: "Simulations" };

const KINDS = [
  ["new_site", "Nouveau chantier"],
  ["hire", "Embauche"],
  ["equipment", "Achat de matériel"],
] as const;

const inTwoWeeks = () => new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);

export default async function SimulationsPage({ searchParams }: { searchParams: Promise<{ kind?: string; compare?: string | string[] }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  if (!canSimulate(ctx)) return <PageHeader title="Simulations" subtitle="Réservé aux personnes qui voient toutes les finances." />;
  const sp = await searchParams;
  const kind = KINDS.some(([k]) => k === sp.kind) ? sp.kind! : "new_site";
  const compareIds = (Array.isArray(sp.compare) ? sp.compare : sp.compare ? [sp.compare] : []).slice(0, 4);
  const [saved, compared] = await Promise.all([listScenarios(ctx), getScenarios(ctx, compareIds).catch(() => [])]);
  const today = inTwoWeeks();
  const tab = "rounded-full border border-line px-3 py-1 text-sm aria-[current=page]:border-brand aria-[current=page]:bg-brand aria-[current=page]:text-white";
  const results = compared.map((s) => ({ s, r: s.result as unknown as SimResult }));
  const metricKeys = [...new Map(results.flatMap(({ r }) => r.metrics.map((m) => [m.key, m.label] as const))).entries()];
  return (
    <>
      <PageHeader title="Simulations" subtitle="Mesurez les conséquences d'une décision avant de la prendre. Pour un décalage de chantier, demandez à l'assistant." />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        {canCapacity(ctx) && <Link href="/simulations/capacite" className="card block p-4 hover:bg-soft"><b className="font-semibold">Peut-on prendre ce chantier ?</b><span className="mt-0.5 block text-sm text-ink-2">Équipe, dates, matériel et effet sur les autres chantiers</span></Link>}
        <Link href="/simulations/chantier" className="card block p-4 hover:bg-soft"><b className="font-semibold">Simuler un devis avant de signer</b><span className="mt-0.5 block text-sm text-ink-2">Durée, équipe et marge, en trois scénarios</span></Link>
        <Link href="/finance/simulateur" className="card block p-4 hover:bg-soft"><b className="font-semibold">Simulateur financier</b><span className="mt-0.5 block text-sm text-ink-2">Votre trésorerie sur 6 à 12 mois</span></Link>
      </div>
      <nav aria-label="Type de simulation" className="mb-4 flex flex-wrap gap-2">
        {KINDS.map(([k, l]) => (
          <Link key={k} href={`/simulations?kind=${k}`} aria-current={k === kind ? "page" : undefined} className={tab}>{l}</Link>
        ))}
      </nav>
      <Card className="mb-4">
        {kind === "hire" && (
          <Simulator key="hire" kind="hire" action={simulateAction} saveAction={saveScenarioAction}>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Nombre de personnes" name="count" type="number" min={1} max={50} defaultValue={1} required />
              <Field label="Coût horaire chargé (€)" name="hourlyCost" inputMode="decimal" hint="Vide = moyenne de vos salariés" />
              <Field label="Prix de vente horaire HT (€)" name="hourlySale" inputMode="decimal" placeholder="55" />
              <Field label="Temps facturé (%)" name="billableRate" type="number" min={10} max={100} defaultValue={75} />
              <Field label="Montée en charge (mois)" name="rampUpMonths" type="number" min={0} max={6} defaultValue={1} />
            </div>
          </Simulator>
        )}
        {kind === "new_site" && (
          <Simulator key="site" kind="new_site" action={simulateAction} saveAction={saveScenarioAction}>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Nom (facultatif)" name="label" maxLength={120} />
              <Field label="Nombre de chantiers identiques" name="count" type="number" min={1} max={20} defaultValue={1} />
              <Field label="Prix de vente HT (€)" name="revenue" inputMode="decimal" required />
              <Field label="Matériaux (€ HT)" name="materialCost" inputMode="decimal" />
              <Field label="Sous-traitance (€ HT)" name="subcontractCost" inputMode="decimal" />
              <Field label="Heures de main-d'œuvre" name="laborHours" type="number" min={0} step="0.5" />
              <Field label="Début" name="startDate" type="date" defaultValue={today} required />
              <Field label="Durée (jours)" name="durationDays" type="number" min={1} defaultValue={10} required />
              <Field label="Personnes nécessaires" name="workersNeeded" type="number" min={0} defaultValue={2} />
              <Field label="Acompte (%)" name="depositPercent" type="number" min={0} max={100} defaultValue={30} />
            </div>
          </Simulator>
        )}
        {kind === "equipment" && (
          <Simulator key="equipment" kind="equipment" action={simulateAction} saveAction={saveScenarioAction}>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Matériel" name="label" maxLength={120} placeholder="Ex. mini-pelle" />
              <Field label="Prix HT (€)" name="price" inputMode="decimal" required />
              <Field label="Financement (mois, 0 = comptant)" name="financingMonths" type="number" min={0} max={120} defaultValue={0} />
              <Field label="Taux annuel (%)" name="annualRate" inputMode="decimal" defaultValue="0" />
              <Field label="Location ou sous-traitance évitée / mois (€)" name="monthlySavings" inputMode="decimal" />
              <Field label="Chiffre d'affaires en plus / mois (€)" name="monthlyExtraRevenue" inputMode="decimal" />
              <Field label="Entretien et assurance / mois (€)" name="monthlyUpkeep" inputMode="decimal" />
              <Field label="Durée d'utilisation (mois)" name="lifetimeMonths" type="number" min={6} max={240} defaultValue={60} />
            </div>
          </Simulator>
        )}
      </Card>
      <div className="grid gap-4 lg:grid-cols-[340px_1fr]">
        <Card title="Scénarios enregistrés">
          {saved.length === 0 ? (
            <p className="text-sm text-muted">Enregistrez plusieurs simulations pour les comparer.</p>
          ) : (
            <form className="space-y-2" aria-label="Comparer des scénarios">
              <ul className="space-y-1 text-sm">
                {saved.map((s) => (
                  <li key={s.id} className="flex items-center gap-2">
                    <input type="checkbox" name="compare" value={s.id} defaultChecked={compareIds.includes(s.id)} aria-label={`Comparer ${s.name}`} />
                    <span className="flex-1">{s.name} <span className="text-xs text-muted">· {dateFr(s.createdAt)}</span></span>
                  </li>
                ))}
              </ul>
              <button className="press rounded-lg border border-line px-3 py-1.5 text-sm">Comparer (4 au plus)</button>
            </form>
          )}
        </Card>
        {results.length > 0 && (
          <Card title="Comparaison">
            <Table head={["", ...results.map(({ s }) => s.name)]}>
              <tr className="border-t border-line">
                <Td className="text-xs text-muted">Avis</Td>
                {results.map(({ s, r }) => <Td key={s.id} className="text-xs">{r.verdict.text}</Td>)}
              </tr>
              {metricKeys.map(([key, label]) => (
                <tr key={key} className="border-t border-line">
                  <Td className="text-xs text-muted">{label}</Td>
                  {results.map(({ s, r }) => {
                    const m = r.metrics.find((x) => x.key === key);
                    return <Td key={s.id} className="tabular-nums">{m ? fmtMetric(m) : "—"}</Td>;
                  })}
                </tr>
              ))}
              <tr className="border-t border-line">
                <Td />
                {results.map(({ s }) => (
                  <Td key={s.id}>
                    <ActionForm action={deleteScenarioAction} submit="Supprimer" variant="secondary">
                      <input type="hidden" name="id" value={s.id} />
                    </ActionForm>
                  </Td>
                ))}
              </tr>
            </Table>
          </Card>
        )}
      </div>
    </>
  );
}
