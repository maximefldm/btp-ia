import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { listTasks } from "@/server/services/tasks";
import { listAbsences, listWorkers } from "@/server/services/workers";
import { listSites } from "@/server/services/sites";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, Field, PageHeader, Select } from "@/components/ui";
import { TASK_STATUS, dateFr } from "@/lib/format";
import { createTaskAction } from "@/app/_actions/core";
import clsx from "clsx";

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
  const { w, mine } = await searchParams;
  const start = monday(w);
  const days = Array.from({ length: 7 }, (_, i) => iso(new Date(start.getTime() + i * 86400000)));
  const [from, to] = [days[0], days[6]];
  const onlyMine = mine === "1" || !can(ctx, "team.read");
  const [tasks, workers, absences, sites] = await Promise.all([
    listTasks(ctx, { from, to, mine: onlyMine }),
    can(ctx, "team.read") ? listWorkers(ctx, { activeOnly: true }) : Promise.resolve([]),
    can(ctx, "absences.read") ? listAbsences(ctx, { from, to }) : Promise.resolve([]),
    listSites(ctx, {}),
  ]);
  const covers = (t: { startDate: string | null; dueDate: string | null }, d: string) => (t.startDate ?? t.dueDate ?? "") <= d && (t.dueDate ?? t.startDate ?? "") >= d;
  const rows = onlyMine ? [{ id: ctx.workerId ?? "", name: "Mes tâches" }] : [...workers.map((wk) => ({ id: wk.id, name: `${wk.firstName} ${wk.lastName}`.trim() })), { id: "", name: "Non affectées" }];
  const prev = iso(new Date(start.getTime() - 7 * 86400000));
  const next = iso(new Date(start.getTime() + 7 * 86400000));

  return (
    <>
      <PageHeader
        title="Planning"
        subtitle={`Semaine du ${dateFr(from)} au ${dateFr(to)}`}
        actions={
          <>
            <Link href={`/planning?w=${prev}${mine ? "&mine=1" : ""}`} className="press rounded-lg border border-line bg-paper px-3 py-2 text-sm">←</Link>
            <Link href={`/planning${mine ? "?mine=1" : ""}`} className="press rounded-lg border border-line bg-paper px-3 py-2 text-sm">Cette semaine</Link>
            <Link href={`/planning?w=${next}${mine ? "&mine=1" : ""}`} className="press rounded-lg border border-line bg-paper px-3 py-2 text-sm">→</Link>
            {can(ctx, "team.read") && (
              <Link href={`/planning?w=${from}${onlyMine ? "" : "&mine=1"}`} className="press rounded-lg border border-line bg-paper px-3 py-2 text-sm">{onlyMine ? "Toute l'équipe" : "Mes tâches"}</Link>
            )}
          </>
        }
      />
      <Card className="mb-4 overflow-x-auto p-0">
        <table className="w-full min-w-[900px] table-fixed text-xs">
          <thead>
            <tr className="border-b border-line text-left text-muted">
              <th className="w-40 p-2 font-medium">Intervenant</th>
              {days.map((d) => (
                <th key={d} className={clsx("p-2 font-medium", d === iso(new Date()) && "text-accent")}>
                  {dateFr(d, { weekday: "short", day: "2-digit", month: "2-digit" })}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => (
              <tr key={r.id || "none"}>
                <td className="p-2 align-top text-sm font-medium">{r.id ? <Link href={`/team/${r.id}`} className="hover:underline">{r.name}</Link> : r.name}</td>
                {days.map((d) => {
                  const abs = absences.find((a) => a.a.workerId === r.id && a.a.startDate <= d && a.a.endDate >= d && a.a.status !== "rejected");
                  const list = tasks.filter((t) => covers(t, d) && (onlyMine ? true : r.id ? t.assignees.some((a) => a.id === r.id) : t.assignees.length === 0));
                  return (
                    <td key={d} className={clsx("space-y-1 p-1.5 align-top", abs && "bg-[#fdf5e8]")}>
                      {abs && <div className="rounded bg-[#f3e1bf] px-1.5 py-0.5 text-[11px] text-warn">Absent</div>}
                      {list.map((t) => (
                        <Link key={t.id} href={t.siteId ? `/sites/${t.siteId}` : "#"} className={clsx("block rounded-md border px-1.5 py-1 leading-tight hover:bg-soft", t.status === "blocked" ? "border-[#f6d2d2]" : "border-line")}>
                          <div className="truncate font-medium">{t.title}</div>
                          <div className="truncate text-muted">{t.siteName ?? "—"}</div>
                        </Link>
                      ))}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title={`Tâches de la semaine (${tasks.length})`} className="lg:col-span-2">
          <ul className="divide-y divide-line">
            {tasks.map((t) => (
              <li key={t.id} className="flex items-center gap-2 py-2 text-sm">
                <Badge tone={TASK_STATUS[t.status]?.tone}>{TASK_STATUS[t.status]?.label}</Badge>
                <span className="flex-1 truncate">{t.title}</span>
                <span className="text-xs text-muted">{t.siteName ?? "—"} · {t.assignees.map((a) => a.name).join(", ") || "non affectée"} · {dateFr(t.dueDate)}</span>
              </li>
            ))}
          </ul>
        </Card>
        {can(ctx, "tasks.write") && (
          <Card title="Nouvelle tâche">
            <ActionForm action={createTaskAction} submit="Créer" className="space-y-3">
              <Field label="Titre" name="title" required />
              <Select label="Chantier" name="siteId" options={[...(ctx.grants.get("tasks.write")?.scope === "all" ? [{ value: "", label: "— Hors chantier —" }] : []), ...sites.map((s) => ({ value: s.id, label: s.name }))]} />
              <div className="grid grid-cols-2 gap-2">
                <Field label="Début" name="startDate" type="date" />
                <Field label="Échéance" name="dueDate" type="date" />
              </div>
              {workers.length > 0 && <Select label="Affecter à" name="assigneeIds" multiple options={workers.map((wk) => ({ value: wk.id, label: `${wk.firstName} ${wk.lastName}`.trim() }))} />}
            </ActionForm>
          </Card>
        )}
      </div>
    </>
  );
}
