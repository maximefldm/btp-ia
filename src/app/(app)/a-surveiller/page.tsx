import Link from "@/components/link";
import { notFound } from "next/navigation";
import { Files, TriangleAlert } from "lucide-react";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { orNotFound } from "@/server/lib/page";
import { today } from "@/server/services/_base";
import { canControl, listFindings } from "@/server/services/findings";
import { canRisks, listRisks } from "@/server/services/risks";
import { listSites } from "@/server/services/sites";
import { varianceOverview } from "@/server/services/variance";
import { listWorkers } from "@/server/services/workers";
import { ActionForm } from "@/components/action-form";
import { Measure, PALETTE } from "@/components/charts";
import { FindingList } from "@/components/findings";
import { RiskList } from "@/components/risks";
import { Tabs } from "@/components/tabs";
import { Badge, Card, Empty, PageHeader, Select } from "@/components/ui";
import { checkRisksAction } from "@/app/_actions/followup";
import { autoReviewAction } from "@/app/_actions/insights";
import { RISK_RULES } from "@/lib/risks";
import { dateFr, euros } from "@/lib/format";

export const maxDuration = 120;
export const metadata = { title: "À surveiller" };
const VIEWS = ["documents", "risques", "avancement", "traites"] as const;

/** Contrôle et risques sur une seule page : ce qui ne colle pas aujourd'hui, et ce qui peut arriver demain. */
export default async function WatchPage({ searchParams }: { searchParams: Promise<{ vue?: string; site?: string; type?: string }> }) {
  const ctx = await requireCtx();
  const control = canControl(ctx), risks = canRisks(ctx);
  if (!control && !risks) notFound();
  const { vue, site, type } = await searchParams;
  const asked = VIEWS.find((v) => v === vue);
  const [found, coming] = await Promise.all([control ? listFindings(ctx) : [], risks ? orNotFound(listRisks(ctx, { siteId: site || undefined, rule: type || undefined })) : []]);
  // Sans choix : la partie qui a quelque chose à montrer.
  const view = asked && (asked === "risques" ? risks : asked === "traites" || control) ? asked : control && (found.length || !coming.length) ? "documents" : "risques";
  const done = view === "traites";
  const [gaps, sites, team, settled, gone] = await Promise.all([
    control && view === "avancement" ? varianceOverview(ctx) : [],
    risks && view === "risques" ? listSites(ctx, {}) : [],
    can(ctx, "team.read") ? listWorkers(ctx, { activeOnly: true }) : [],
    done && control ? listFindings(ctx, { done: true }) : [],
    done && risks ? listRisks(ctx, { done: true }) : [],
  ]);
  const workers = team.map((w) => ({ value: w.id, label: `${w.firstName} ${w.lastName}`.trim() }));
  const plan = can(ctx, "tasks.write");
  const points = found.filter((f) => f.kind === "incoherence"), extra = found.filter((f) => f.kind === "extra_work");
  const list = { can: { plan, quote: can(ctx, "quotes.write") }, workers, showSite: true };
  const q = `${site ? `&site=${site}` : ""}${type ? `&type=${type}` : ""}`;
  const parts = [
    control && { key: "documents", icon: Files, title: "Ce qui ne colle pas", text: "Un devis, une commande ou une facture disent deux choses différentes.", n: found.length, unit: "à vérifier", bad: points.some((f) => f.certainty === "certain") },
    risks && { key: "risques", icon: TriangleAlert, title: "Ce qui peut arriver", text: "Un retard, un impayé, un manque de monde : vous le voyez avant.", n: coming.length, unit: "à anticiper", bad: coming.some((r) => r.level === 1) },
  ].filter((p) => p !== false);
  return (
    <>
      <PageHeader title="À surveiller" subtitle="L'IA compare vos documents et vos chantiers toutes les heures. Vous décidez, elle retient." actions={view === "risques" && can(ctx, "sites.write") ? <ActionForm action={checkRisksAction} submit="Vérifier maintenant" variant="secondary" className="[&>div]:mt-0" /> : undefined} />
      {parts.length > 1 && (
        <nav aria-label="Deux parties" className="mb-4 grid gap-3 sm:grid-cols-2">
          {parts.map((p) => (
            <Link key={p.key} href={`/a-surveiller?vue=${p.key}`} aria-current={view === p.key ? "page" : undefined} className="card press flex items-center gap-4 p-4 hover:border-line-2 aria-[current=page]:border-[var(--mod)] sm:p-5">
              <span aria-hidden className="tile-module flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl"><p.icon size={22} /></span>
              <span className="min-w-0 flex-1"><span className="block text-lg font-semibold leading-tight">{p.title}</span><span className="mt-0.5 block text-sm text-ink-2">{p.text}</span></span>
              <span className="shrink-0 text-right"><strong className={`block text-3xl font-semibold leading-none tabular-nums ${p.n ? (p.bad ? "text-danger" : "text-warn") : "text-ok"}`}>{p.n}</strong><span className="text-xs text-ink-2">{p.n ? p.unit : "rien"}</span></span>
            </Link>
          ))}
        </nav>
      )}
      <Tabs label="À surveiller" current={view} items={[
        ...(control && !risks ? [{ key: "documents", href: "/a-surveiller?vue=documents", label: "Ce qui ne colle pas" }] : []),
        ...(risks && !control ? [{ key: "risques", href: `/a-surveiller?vue=risques${q}`, label: "Ce qui peut arriver" }] : []),
        ...(control ? [{ key: "avancement", href: "/a-surveiller?vue=avancement", label: "Prévu et réel" }] : []),
        { key: "traites", href: "/a-surveiller?vue=traites", label: "Déjà traités" },
      ]} />

      {view === "documents" && (
        <div className="space-y-4">
          <Card title="Vos documents se contredisent" count={points.length}><FindingList {...list} rows={points} empty="Tout concorde. Rien à vérifier." /></Card>
          {extra.length > 0 && <Card title="Travaux qui semblent en plus du devis" count={extra.length}><FindingList {...list} rows={extra} empty="" /></Card>}
          {can(ctx, "admin.settings") && (
            <details className="card p-4 sm:p-5">
              <summary className="cursor-pointer text-sm font-medium">Lecture des documents par l&apos;IA : {ctx.settings.autoReviewSites ? "activée" : "arrêtée"}</summary>
              <ActionForm action={autoReviewAction} className="mt-3">
                <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={!!ctx.settings.autoReviewSites} className="mt-1" /><span>L&apos;IA relit les pièces d&apos;un chantier quand un document est ajouté, une fois par jour au plus. Consomme du crédit IA.</span></label>
              </ActionForm>
            </details>
          )}
        </div>
      )}

      {view === "risques" && (
        <>
          {(coming.length > 5 || site || type) && (
            <form className="mb-4 flex flex-wrap items-end gap-2">
              <input type="hidden" name="vue" value="risques" />
              <Select label="Chantier" name="site" defaultValue={site ?? ""} className="min-w-40 flex-1 sm:max-w-xs" options={[{ value: "", label: "Tous" }, ...sites.map((s) => ({ value: s.id, label: s.name }))]} />
              <Select label="Sujet" name="type" defaultValue={type ?? ""} className="min-w-40 flex-1 sm:max-w-xs" options={[{ value: "", label: "Tous" }, ...Object.entries(RISK_RULES).filter(([, r]) => !r.need || can(ctx, r.need)).map(([value, r]) => ({ value, label: r.label }))]} />
              <button className="press rounded-lg border border-line-2 bg-paper px-3.5 py-2 text-sm font-medium">Filtrer</button>
            </form>
          )}
          <RiskList rows={coming} now={today()} plan={plan} workers={workers} empty="Rien à l'horizon. Vos chantiers et vos factures sont calmes." />
        </>
      )}

      {view === "avancement" && (
        <Card title="Chantiers en cours">
          {gaps.length ? (
            <ul className="divide-y divide-line">
              {gaps.map((g) => (
                <li key={g.siteId} className="grid items-center gap-x-6 gap-y-3 py-4 first:pt-0 last:pb-0 lg:grid-cols-[14rem_1fr_16rem]">
                  <div className="min-w-0">
                    <Link href={`/sites/${g.siteId}/controle?tab=ecarts`} className="font-semibold hover:underline">{g.name}</Link>
                    <p className="mt-1 flex flex-wrap gap-1.5">
                      {g.lateDays > 0 ? <Badge tone="red">{g.lateDays} j de retard</Badge> : <Badge tone="green">Dans les temps</Badge>}
                      {g.lateBefore != null && g.lateDays !== g.lateBefore && <Badge tone={g.lateDays > g.lateBefore ? "amber" : "green"}>{g.lateDays > g.lateBefore ? "se creuse" : "se réduit"}</Badge>}
                    </p>
                  </div>
                  <Measure label={`${g.progress} % faits, ${g.expected} % attendus`} max={100} parts={[{ label: "Fait", value: g.progress, color: g.lateDays ? PALETTE.danger : PALETTE.revenue }]} mark={g.expected} markLabel={`attendu : ${g.expected} %`} />
                  <dl className="grid grid-cols-2 gap-2 text-sm">
                    <div><dt className="text-xs text-muted">Heures</dt><dd className={`font-semibold tabular-nums ${g.hoursRatio && g.hoursRatio > 1.15 ? "text-danger" : ""}`}>{g.hoursRatio ? `${g.hoursRatio >= 1 ? "+" : "−"}${Math.abs(Math.round((g.hoursRatio - 1) * 100))} %` : "—"}</dd></div>
                    <div><dt className="text-xs text-muted">{g.projectedCostCents != null ? "Coût final prévu" : "Fin prévue"}</dt><dd className={`font-semibold tabular-nums ${g.projectedCostCents && g.budgetCents && g.projectedCostCents > g.budgetCents * 1.05 ? "text-danger" : ""}`}>{g.projectedCostCents != null ? euros(g.projectedCostCents) : dateFr(g.projectedEnd ?? g.endDate)}</dd>{g.projectedCostCents != null && g.budgetCents != null && <dd className="text-xs text-muted">budget {euros(g.budgetCents)}</dd>}</div>
                  </dl>
                </li>
              ))}
            </ul>
          ) : <Empty>Aucun chantier en cours avec des dates.</Empty>}
        </Card>
      )}

      {done && (
        <div className="space-y-4">
          {control && <Card title="Documents"><FindingList {...list} rows={settled} empty="Rien pour l'instant." /></Card>}
          {risks && <Card title="Risques"><RiskList rows={gone} now={today()} plan={false} workers={[]} empty="Rien pour l'instant." /></Card>}
        </div>
      )}
    </>
  );
}
