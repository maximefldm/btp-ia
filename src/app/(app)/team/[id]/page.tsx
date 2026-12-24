import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { orNotFound } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { getWorker } from "@/server/services/workers";
import { ActionForm } from "@/components/action-form";
import { eraseWorkerAction } from "@/app/_actions/privacy";
import { Badge, Card, Empty, Field, PageHeader } from "@/components/ui";
import { ABSENCE_STATUS, ABSENCE_TYPE, SITE_STATUS, TASK_STATUS, dateFr, datesFr, dateTimeFr, euros } from "@/lib/format";

export const metadata = { title: "Intervenant" };

export default async function WorkerPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  const { id } = await params;
  const { worker: w, assignments, tasks, absences, timeEntries } = await orNotFound(getWorker(ctx, id));
  return (
    <>
      <PageHeader title={`${w.firstName} ${w.lastName}`.trim()} subtitle={[w.companyName, w.jobTitle ?? w.trade, w.phone, w.email, w.hourlyCostCents != null ? `${euros(w.hourlyCostCents)}/h` : null].filter(Boolean).join(" · ")} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Affectations">
          {assignments.length ? assignments.map((a) => (
            <div key={a.a.id} className="flex items-center gap-2 py-1 text-sm">
              <Badge tone={SITE_STATUS[a.site.status]?.tone}>{SITE_STATUS[a.site.status]?.label}</Badge> {a.canOpenSite ? <Link href={`/sites/${a.site.id}`} className="hover:underline">{a.site.name}</Link> : a.site.name}
              <span className="text-xs text-muted">{datesFr(a.a.startDate ?? a.site.startDate, a.a.endDate ?? a.site.endDate)}</span>
            </div>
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
            <div key={a.id} className="py-1 text-sm">{ABSENCE_TYPE[a.type]} · {dateFr(a.startDate)} → {dateFr(a.endDate)} {a.reason && <span className="text-muted">({a.reason})</span>} {a.status !== "approved" && <Badge tone={ABSENCE_STATUS[a.status]?.tone}>{ABSENCE_STATUS[a.status]?.label}</Badge>}</div>
          )) : <Empty>Aucune absence.</Empty>}
        </Card>
        <Card title="Derniers pointages">
          {timeEntries.length ? timeEntries.map((t) => (
            <div key={t.id} className="py-1 text-sm">{dateTimeFr(t.startedAt)} → {t.endedAt ? dateTimeFr(t.endedAt) : "en cours"}</div>
          )) : <Empty>Aucun pointage.</Empty>}
        </Card>
        {(ctx.role === "owner" || ctx.role === "admin") && can(ctx, "team.write") && w.id !== ctx.workerId && (
          <Card title="Cette personne a quitté l'entreprise">
            <p className="mb-3 text-xs text-muted">Efface téléphone, email, compétences, notes et positions GPS, et coupe son accès. Le nom et les heures restent, car ils servent à la paie et aux contrôles. C&apos;est définitif.</p>
            <ActionForm action={eraseWorkerAction} submit="Effacer ses coordonnées" variant="danger">
              <input type="hidden" name="id" value={w.id} />
              <Field label="Tapez EFFACER" name="confirm" required autoComplete="off" />
            </ActionForm>
          </Card>
        )}
      </div>
    </>
  );
}
