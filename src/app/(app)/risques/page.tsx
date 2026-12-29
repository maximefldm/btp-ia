import Link from "@/components/link";
import { notFound } from "next/navigation";
import { UserCheck, CalendarClock, ShieldAlert, TriangleAlert } from "lucide-react";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { orNotFound } from "@/server/lib/page";
import { canRisks, listRisks } from "@/server/services/risks";
import { today } from "@/server/services/_base";
import { listSites } from "@/server/services/sites";
import { listWorkers } from "@/server/services/workers";
import { ActionForm } from "@/components/action-form";
import { Tabs } from "@/components/tabs";
import { Badge, Card, Empty, Field, PageHeader, Select, Stat } from "@/components/ui";
import { checkRisksAction, decideRiskAction, planRiskAction } from "@/app/_actions/followup";
import { RISK_CERTAINTY, RISK_LEVEL, RISK_RULES } from "@/lib/risks";
import { dateFr } from "@/lib/format";

export const maxDuration = 120;
export const metadata = { title: "Risques à venir" };
const button = "press rounded-md border border-line-2 px-3 py-1.5 text-sm font-medium";

export default async function RisksPage({ searchParams }: { searchParams: Promise<{ site?: string; rule?: string; tab?: string }> }) {
  const ctx = await requireCtx();
  if (!canRisks(ctx)) notFound();
  const { site, rule, tab: asked } = await searchParams;
  const done = asked === "regles";
  const [rows, sites, workers] = await Promise.all([
    orNotFound(listRisks(ctx, { siteId: site || undefined, rule: rule || undefined, done })), listSites(ctx, {}),
    !done && can(ctx, "tasks.write") && can(ctx, "team.read") ? listWorkers(ctx, { activeOnly: true }) : [],
  ]);
  const now = today();
  const q = `${site ? `&site=${site}` : ""}${rule ? `&rule=${rule}` : ""}`;
  const rules = Object.entries(RISK_RULES).filter(([, r]) => !r.need || can(ctx, r.need));
  return (
    <>
      <PageHeader title="Risques à venir" subtitle={sites.find((s) => s.id === site)?.name ?? "Ce qui peut déraper, avant que ça dérape."} actions={<ActionForm action={checkRisksAction} submit="Recalculer" variant="secondary" />}
        stats={!done && <>
          <Stat label="Élevés" icon={<ShieldAlert size={17} />} value={rows.filter((r) => r.level === 1).length} tone={rows.some((r) => r.level === 1) ? "danger" : "ok"} />
          <Stat label="Constatés" icon={<TriangleAlert size={17} />} value={rows.filter((r) => r.certainty === "confirmed").length} />
          <Stat label="Pris en charge" icon={<UserCheck size={17} />} value={rows.filter((r) => r.status === "accepted").length} />
          <Stat label="Probables" icon={<CalendarClock size={17} />} value={rows.filter((r) => r.certainty === "probable").length} />
        </>} />
      <Tabs label="Risques" current={done ? "regles" : "ouverts"} items={[{ key: "ouverts", href: `/risques?tab=ouverts${q}`, label: "À traiter" }, { key: "regles", href: `/risques?tab=regles${q}`, label: "Réglés ou écartés" }]} />
      <form className="mb-4 flex flex-wrap items-end gap-2">
        {done && <input type="hidden" name="tab" value="regles" />}
        <Select label="Chantier" name="site" defaultValue={site ?? ""} className="min-w-40 flex-1 sm:max-w-xs" options={[{ value: "", label: "Tous" }, ...sites.map((s) => ({ value: s.id, label: s.name }))]} />
        <Select label="Type" name="rule" defaultValue={rule ?? ""} className="min-w-40 flex-1 sm:max-w-xs" options={[{ value: "", label: "Tous" }, ...rules.map(([value, r]) => ({ value, label: r.label }))]} />
        <button className="press rounded-lg border border-line-2 bg-paper px-3.5 py-2 text-sm font-medium">Filtrer</button>
      </form>
      {rows.length ? (
        <div className="space-y-3">
          {rows.map((r) => (
            <Card key={r.id}>
              <div className="flex flex-wrap items-center gap-1.5">
                {!done && <Badge tone={RISK_LEVEL[r.level].tone}>{RISK_LEVEL[r.level].label}</Badge>}
                <Badge tone={RISK_CERTAINTY[r.certainty].tone}>{RISK_CERTAINTY[r.certainty].label}</Badge>
                <Badge>{RISK_RULES[r.rule].label}</Badge>
                {r.status === "accepted" && <Badge tone="blue">Pris en charge{r.decidedByName ? ` par ${r.decidedByName}` : ""}</Badge>}
                {r.status === "gone" && <Badge tone="green">Disparu</Badge>}
                {r.status === "dismissed" && <Badge>Écarté{r.decidedByName ? ` par ${r.decidedByName}` : ""}</Badge>}
              </div>
              <h2 className="mt-2 font-semibold">{r.title}</h2>
              <p className="mt-0.5 text-sm">{r.explanation}</p>
              {(r.siteName || r.expectedOn) && <p className="mt-1 text-sm text-ink-2">{r.siteName && <Link href={`/sites/${r.siteId}`} className="hover:underline">{r.siteName}</Link>}{r.siteName && r.expectedOn && " · "}{r.expectedOn && `${r.certainty === "confirmed" && r.expectedOn < now ? "depuis le" : "attendu le"} ${dateFr(r.expectedOn)}`}</p>}
              {r.data.length > 0 && (
                <dl className="mt-3 grid gap-x-6 gap-y-1.5 rounded-lg bg-soft p-3 text-sm sm:grid-cols-2">
                  {r.data.map((d) => <div key={d.label} className="flex justify-between gap-3"><dt className="text-ink-2">{d.label}</dt><dd className="text-right font-medium">{d.href ? <Link href={d.href} className="hover:underline">{d.value}</Link> : d.value}</dd></div>)}
                </dl>
              )}
              {r.proposal && !done && <p className="mt-3 text-sm"><b className="font-semibold">À faire : </b>{r.proposal}</p>}
              {r.decisionNote && <p className="mt-2 text-sm text-ink-2">{r.decisionNote}</p>}
              {!done && (
                <div className="mt-3 flex flex-wrap items-start gap-2">
                  {r.taskId ? <LinkTask id={r.taskId} /> : can(ctx, "tasks.write") && (
                    <details className="text-sm"><summary className={`${button} cursor-pointer list-none`}>Créer une tâche</summary>
                      <ActionForm action={planRiskAction} offline={{ form: "risk_plan", label: `Tâche : ${r.title}` }} submit="Créer" className="mt-2 grid grid-cols-2 gap-2"><input type="hidden" name="id" value={r.id} />{workers.length > 0 && <Select label="Pour" name="workerId" options={[{ value: "", label: "—" }, ...workers.map((w) => ({ value: w.id, label: `${w.firstName} ${w.lastName}` }))]} />}<Field label="Avant le" name="dueDate" type="date" /></ActionForm>
                    </details>
                  )}
                  {r.status === "open" && <ActionForm action={decideRiskAction} offline={{ form: "risk_decide", label: r.title }} hideSubmit><input type="hidden" name="id" value={r.id} /><input type="hidden" name="seen" value={r.status} /><button name="action" value="accept" className={button}>Je m&apos;en occupe</button></ActionForm>}
                  <details className="text-sm"><summary className={`${button} cursor-pointer list-none`}>Écarter</summary>
                    <ActionForm action={decideRiskAction} offline={{ form: "risk_decide", label: r.title }} submit="Écarter" variant="secondary" className="mt-2 space-y-2"><input type="hidden" name="id" value={r.id} /><input type="hidden" name="seen" value={r.status} /><input type="hidden" name="action" value="dismiss" /><Field label="Pourquoi ?" name="note" maxLength={1000} /></ActionForm>
                  </details>
                </div>
              )}
              {r.status === "dismissed" && <ActionForm action={decideRiskAction} offline={{ form: "risk_decide", label: r.title }} hideSubmit className="mt-3"><input type="hidden" name="id" value={r.id} /><input type="hidden" name="seen" value={r.status} /><button name="action" value="reopen" className={button}>Rouvrir</button></ActionForm>}
            </Card>
          ))}
        </div>
      ) : <Empty>{done ? "Rien ici." : "Aucun risque repéré dans vos données."}</Empty>}
      <p className="mt-4 text-[13px] text-ink-2">« Probable » : une projection, rien n&apos;est arrivé. « Constaté » : vos données le montrent. Calculé toutes les heures par des règles fixes, sans IA.</p>
    </>
  );
}
const LinkTask = ({ id }: { id: string }) => <Link href={`/planning/tasks/${id}`} className={button}>Voir la tâche</Link>;
