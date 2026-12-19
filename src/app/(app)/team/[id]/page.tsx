import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { getWorker } from "@/server/services/workers";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { ABSENCE_TYPE, SITE_STATUS, TASK_STATUS, dateFr, dateTimeFr, euros } from "@/lib/format";

export const metadata = { title: "Intervenant" };

export default async function WorkerPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  const { id } = await params;
  const { worker: w, assignments, tasks, absences, timeEntries } = await getWorker(ctx, id);
  return (
    <>
      <PageHeader title={`${w.firstName} ${w.lastName}`.trim()} subtitle={[w.companyName, w.jobTitle ?? w.trade, w.phone, w.email, w.hourlyCostCents != null ? `${euros(w.hourlyCostCents)}/h` : null].filter(Boolean).join(" · ")} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Affectations">
          {assignments.length ? assignments.map((a) => (
            <Link key={a.a.id} href={`/sites/${a.site.id}`} className="flex items-center gap-2 py-1 text-sm hover:underline">
              <Badge tone={SITE_STATUS[a.site.status]?.tone}>{SITE_STATUS[a.site.status]?.label}</Badge> {a.site.name}
              <span className="text-xs text-muted">{dateFr(a.a.startDate ?? a.site.startDate)} → {dateFr(a.a.endDate ?? a.site.endDate)}</span>
            </Link>
          )) : <Empty>Aucune affectation.</Empty>}
        </Card>
        <Card title="Tâches en cours">
          {tasks.length ? tasks.map((t) => (
            <div key={t.t.id} className="flex items-center gap-2 py-1 text-sm">
              <Badge tone={TASK_STATUS[t.t.status]?.tone}>{TASK_STATUS[t.t.status]?.label}</Badge> {t.t.title} <span className="text-xs text-muted">{t.siteName} · {dateFr(t.t.dueDate)}</span>
            </div>
          )) : <Empty>Aucune tâche.</Empty>}
        </Card>
        <Card title="Absences">
          {absences.length ? absences.map((a) => (
            <div key={a.id} className="py-1 text-sm">{ABSENCE_TYPE[a.type]} · {dateFr(a.startDate)} → {dateFr(a.endDate)} {a.reason && <span className="text-muted">({a.reason})</span>}</div>
          )) : <Empty>Aucune absence.</Empty>}
        </Card>
        <Card title="Derniers pointages">
          {timeEntries.length ? timeEntries.map((t) => (
            <div key={t.id} className="py-1 text-sm">{dateTimeFr(t.startedAt)} → {t.endedAt ? dateTimeFr(t.endedAt) : "en cours"}</div>
          )) : <Empty>Aucun pointage.</Empty>}
        </Card>
      </div>
    </>
  );
}
