import Link from "@/components/link";
import { notFound } from "next/navigation";
import { ArrowRight, FilePlus2, ScanSearch, TriangleAlert } from "lucide-react";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { canControl, listFindings } from "@/server/services/findings";
import { varianceOverview } from "@/server/services/variance";
import { listWorkers } from "@/server/services/workers";
import { FindingList } from "@/components/findings";
import { Tabs } from "@/components/tabs";
import { Measure, PALETTE } from "@/components/charts";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, Empty, PageHeader, Stat } from "@/components/ui";
import { autoReviewAction } from "@/app/_actions/insights";
import { dateFr, euros } from "@/lib/format";

export const metadata = { title: "Contrôle" };

export default async function ControlPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const ctx = await requireCtx();
  if (!canControl(ctx)) notFound();
  const { tab: asked } = await searchParams;
  const tab = ["travaux", "ecarts", "regles"].includes(asked ?? "") ? asked! : "points";
  const [open, gaps, team, settled] = await Promise.all([
    listFindings(ctx), varianceOverview(ctx), can(ctx, "team.read") ? listWorkers(ctx, { activeOnly: true }) : [], tab === "regles" ? listFindings(ctx, { done: true }) : [],
  ]);
  const points = open.filter((f) => f.kind === "incoherence"), extra = open.filter((f) => f.kind === "extra_work");
  const certain = points.filter((f) => f.certainty === "certain").length;
  const late = gaps.filter((g) => g.lateDays > 0).length;
  const list = { can: { plan: can(ctx, "tasks.write"), quote: can(ctx, "quotes.write") }, workers: team.map((w) => ({ value: w.id, label: `${w.firstName} ${w.lastName}`.trim() })), showSite: true };
  return (
    <>
      <PageHeader
        title="Contrôle"
        subtitle="Vos documents, commandes et factures comparés entre eux, chaque heure."
        stats={<>
          <Stat label="Contradictions certaines" icon={<TriangleAlert size={17} />} value={certain} tone={certain ? "danger" : undefined} />
          <Stat label="Points à vérifier" icon={<ScanSearch size={17} />} value={points.length - certain} hint="des indices, pas des erreurs prouvées" />
          <Stat label="Travaux hors devis ?" icon={<FilePlus2 size={17} />} value={extra.length} />
          <Stat label="Chantiers en retard" icon={<ArrowRight size={17} />} value={late} hint={`sur ${gaps.length} en cours`} />
        </>}
      />
      <Tabs label="Contrôle" current={tab} items={[
        { key: "points", href: "/controle", label: "Incohérences", count: points.length },
        { key: "travaux", href: "/controle?tab=travaux", label: "Travaux en plus", count: extra.length },
        { key: "ecarts", href: "/controle?tab=ecarts", label: "Prévu et réel" },
        { key: "regles", href: "/controle?tab=regles", label: "Déjà traités" },
      ]} />
      {tab === "ecarts" ? (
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
      ) : (
        <div className={tab === "points" && can(ctx, "admin.settings") ? "grid items-start gap-4 lg:grid-cols-[1fr_300px]" : undefined}>
          <Card title={tab === "points" ? "Ce qui ne colle pas" : tab === "travaux" ? "Travaux qui semblent hors devis" : "Déjà traités"}>
            <FindingList {...list} rows={tab === "points" ? points : tab === "travaux" ? extra : settled} empty={tab === "points" ? "Aucune incohérence repérée." : tab === "travaux" ? "Aucun travail en plus repéré." : "Rien pour l'instant."} />
          </Card>
          {tab === "points" && can(ctx, "admin.settings") && (
            <Card title="Lecture par l'IA">
              <ActionForm action={autoReviewAction}>
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" name="enabled" defaultChecked={!!ctx.settings.autoReviewSites} className="mt-1" />
                  <span>L&apos;IA relit les pièces d&apos;un chantier quand un document est ajouté</span>
                </label>
                <p className="mt-2 text-xs text-muted">Une fois par jour et par chantier au plus. Consomme du crédit IA.</p>
              </ActionForm>
            </Card>
          )}
        </div>
      )}
    </>
  );
}
