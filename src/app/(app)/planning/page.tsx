import Link from "@/components/link";
import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { listTasks } from "@/server/services/tasks";
import { listAppointments, parisParts } from "@/server/services/appointments";
import { assignmentsBetween, listAbsences, listWorkers } from "@/server/services/workers";
import { listSites } from "@/server/services/sites";
import { AddPanel } from "@/components/add-panel";
import { Asks } from "@/components/asks";
import { asButtons, dayChoices, firstOf } from "@/lib/ask-quick";
import { ActionForm } from "@/components/action-form";
import { Check, PickList } from "@/components/check";
import { Badge, Card, Empty, Field, PageHeader, Select, TextArea } from "@/components/ui";
import { TASK_STATUS, dateFr } from "@/lib/format";
import { createTaskAction } from "@/app/_actions/core";
import { PlanningGrid } from "@/components/planning-grid";

export const metadata = { title: "Planning" };

const iso = (d: Date) => d.toISOString().slice(0, 10);
function monday(s?: string) {
  const d = s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(s + "T12:00:00Z") : new Date();
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day);
  return d;
}

export default async function PlanningPage({ searchParams }: { searchParams: Promise<{ w?: string; mine?: string }> }) {
  const ctx = await requireCtx();
  requirePage(ctx, "tasks.read");
  const { w, mine } = await searchParams;
  const start = monday(w);
  const days = Array.from({ length: 7 }, (_, i) => iso(new Date(start.getTime() + i * 86400000)));
  const [from, to] = [days[0], days[6]];
  const onlyMine = mine === "1" || !can(ctx, "team.read");
  const [tasks, workers, absences, sites, meetings, assignments] = await Promise.all([
    listTasks(ctx, { from, to, mine: onlyMine }),
    can(ctx, "team.read") ? listWorkers(ctx, { activeOnly: true }) : Promise.resolve([]),
    can(ctx, "absences.read") ? listAbsences(ctx, { from, to }) : Promise.resolve([]),
    listSites(ctx, {}),
    listAppointments(ctx, { from, to }),
    can(ctx, "team.read") ? assignmentsBetween(ctx, from, to) : Promise.resolve([]),
  ]);
  const covers = (t: { startDate: string | null; dueDate: string | null }, d: string) => (t.startDate ?? t.dueDate ?? "") <= d && (t.dueDate ?? t.startDate ?? "") >= d;
  const rows = onlyMine ? [{ id: ctx.workerId ?? "", name: "Mes tâches" }] : [...workers.map((wk) => ({ id: wk.id, name: `${wk.firstName} ${wk.lastName}`.trim(), me: wk.id === ctx.workerId })).sort((a, b) => Number(b.me) - Number(a.me)), { id: "", name: "Non affectées" }];
  const prev = iso(new Date(start.getTime() - 7 * 86400000));
  const next = iso(new Date(start.getTime() + 7 * 86400000));

  const people = workers.map((wk) => ({ value: wk.id, label: `${wk.firstName} ${wk.lastName}`.trim() }));

  const siteOptions = [...(ctx.grants.get("tasks.write")?.scope === "all" ? [{ value: "", label: "Hors chantier" }] : []), ...sites.map((s) => ({ value: s.id, label: s.name }))];
  return (
    <>
      <PageHeader
        title="Planning"
        subtitle={`Semaine du ${dateFr(from)} au ${dateFr(to)}`}
        actions={
          <>
            {can(ctx, "tasks.write") && <AddPanel label="Nouvelle tâche"><ActionForm action={createTaskAction} hideSubmit>
              <Asks submit="Créer la tâche" asks={[
                { q: "Que faut-il faire ?", bare: true, fields: <Field label="Titre" name="title" required placeholder="Poser la faïence" /> },
                { q: "Sur quel chantier ?", bare: true, quick: [asButtons("siteId", siteOptions, 6)], fields: <Select label="Chantier" name="siteId" options={siteOptions} /> },
                { q: "Pour quand ?", quick: [{ name: "dueDate", options: dayChoices() }], fields: <><Field label="Début" name="startDate" type="date" /><Field label="Échéance" name="dueDate" type="date" /></> },
                ...(workers.length > 0 ? [{ q: "Qui s'en charge ?", quick: [{ name: "leadWorkerId", options: firstOf(people, 6) }], fields: <><Select label="Responsable" name="leadWorkerId" options={[{ value: "", label: "Aucun" }, ...people]} className="sm:col-span-2" /><div className="sm:col-span-2"><PickList label="Participants" name="assigneeIds" options={people} /></div></> }] : []),
                { q: "Une consigne à ajouter ?", why: "Rien n'est obligatoire.", fields: <div className="space-y-3 sm:col-span-2"><TextArea label="Description" name="description" rows={2} maxLength={10000} /><Check name="requiresProof" label="Demander une photo ou un document avant de terminer" /><Check name="requiresValidation" label="Faire valider par un responsable" /></div> },
              ]} />
            </ActionForm></AddPanel>}
            <Link href={`/planning?w=${prev}${mine ? "&mine=1" : ""}`} className="press rounded-lg border border-line bg-paper px-3 py-2 text-sm" aria-label="Semaine précédente">←</Link>
            <Link href={`/planning${mine ? "?mine=1" : ""}`} className="press rounded-lg border border-line bg-paper px-3 py-2 text-sm">Cette semaine</Link>
            <Link href={`/planning?w=${next}${mine ? "&mine=1" : ""}`} className="press rounded-lg border border-line bg-paper px-3 py-2 text-sm" aria-label="Semaine suivante">→</Link>
            <Link href="/planning/calendar" className="press rounded-lg border border-line bg-paper px-3 py-2 text-sm">Calendrier</Link>
            {can(ctx, "team.read") && <Link href="/planning/load" className="press rounded-lg border border-line bg-paper px-3 py-2 text-sm">Charge</Link>}
            {can(ctx, "absences.read") && <Link href="/team/absences" className="press rounded-lg border border-line bg-paper px-3 py-2 text-sm">Absences</Link>}
            <Link href="/planning/gantt" className="press rounded-lg border border-line bg-paper px-3 py-2 text-sm">Vue Gantt</Link>
            {can(ctx, "team.read") && (
              <Link href={`/planning?w=${from}${onlyMine ? "" : "&mine=1"}`} className="press rounded-lg border border-line bg-paper px-3 py-2 text-sm">{onlyMine ? "Toute l'équipe" : "Mes tâches"}</Link>
            )}
          </>
        }
      />
      <Card className="mb-4 overflow-x-auto p-0">
        <PlanningGrid
          rows={rows}
          days={days}
          today={iso(new Date())}
          onlyMine={onlyMine}
          meetings={meetings.map(({ a, siteName }) => ({ id: a.id, title: a.title, day: parisParts(a.startsAt).day, time: parisParts(a.startsAt).time, siteName, workerIds: a.workerIds.length || a.createdBy !== ctx.userId || !ctx.workerId ? a.workerIds : [ctx.workerId] }))}
          assignments={onlyMine ? assignments.filter((a) => a.workerId === ctx.workerId) : assignments}
          canMove={can(ctx, "tasks.write")}
          tasks={tasks.map((t) => ({ id: t.id, title: t.title, siteId: t.canOpenSite ? t.siteId : null, siteName: t.siteName, status: t.status, startDate: t.startDate, dueDate: t.dueDate, assigneeIds: t.assignees.map((a) => a.id) }))}
          absences={absences.filter((a) => a.a.status !== "rejected").map((a) => ({ workerId: a.a.workerId, startDate: a.a.startDate, endDate: a.a.endDate, requested: a.a.status === "requested" }))}
        />
      </Card>

        <Card title="Tâches de la semaine" count={tasks.length || undefined}>
          <ul className="divide-y divide-line">
            {tasks.map((t) => (
              <li key={t.id} className="flex items-center gap-2 py-2 text-sm">
                <Badge tone={TASK_STATUS[t.status]?.tone}>{TASK_STATUS[t.status]?.label}</Badge>
                <Link href={`/planning/tasks/${t.id}`} className="min-w-0 flex-1 truncate font-medium hover:underline">{t.title}</Link>
                <span className="text-xs text-muted">{t.siteName ?? "—"} · {t.assignees.map((a) => a.name).join(", ") || "non affectée"} · {dateFr(t.dueDate)}</span>
              </li>
            ))}
          </ul>
          {!tasks.length && <Empty>Rien de prévu cette semaine.</Empty>}
        </Card>
    </>
  );
}
