import Link from "next/link";
import clsx from "clsx";
import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { listTasks } from "@/server/services/tasks";
import { listSites } from "@/server/services/sites";
import { Card, Empty, PageHeader } from "@/components/ui";
import { TASK_STATUS, dateFr } from "@/lib/format";

export const metadata = { title: "Planning Gantt" };

const DAYS = 56;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const ms = (d: string) => Date.parse(`${d}T12:00:00Z`);
const nowMs = () => Date.now();
const BAR: Record<string, string> = { todo: "bg-line-2", in_progress: "bg-serie-1", blocked: "bg-danger", done: "bg-serie-3", validated: "bg-serie-3", cancelled: "bg-line" };

export default async function GanttPage({ searchParams }: { searchParams: Promise<{ from?: string; site?: string }> }) {
  const ctx = await requireCtx();
  requirePage(ctx, "tasks.read");
  const p = await searchParams;
  const base = p.from && /^\d{4}-\d{2}-\d{2}$/.test(p.from) ? ms(p.from) : nowMs() - 7 * 86_400_000;
  const monday = base - ((new Date(base).getUTCDay() + 6) % 7) * 86_400_000;
  const from = iso(monday);
  const to = iso(monday + (DAYS - 1) * 86_400_000);
  const [sites, tasks] = await Promise.all([listSites(ctx, {}), listTasks(ctx, { from, to, siteId: p.site })]);
  const active = sites.filter((s) => (!p.site || s.id === p.site) && !["cancelled", "archived"].includes(s.status));
  const pos = (s: string | null, e: string | null) => {
    const a = Math.max(0, (ms(s ?? e!) - monday) / 86_400_000);
    const b = Math.min(DAYS, (ms(e ?? s!) - monday) / 86_400_000 + 1);
    return b <= 0 || a >= DAYS ? null : { left: `${(a / DAYS) * 100}%`, width: `${(Math.max(b - a, 0.6) / DAYS) * 100}%` };
  };
  const weeks = Array.from({ length: DAYS / 7 }, (_, i) => iso(monday + i * 7 * 86_400_000));
  const todayPct = ((nowMs() - monday) / 86_400_000 / DAYS) * 100;
  const title = new Map(tasks.map((t) => [t.id, t.title]));
  const groups = active
    .map((s) => ({ site: s, tasks: tasks.filter((t) => t.siteId === s.id && (t.startDate || t.dueDate)) }))
    .filter((g) => g.tasks.length || pos(g.site.startDate, g.site.endDate));
  const nav = (days: number) => `/planning/gantt?from=${iso(monday + days * 86_400_000)}${p.site ? `&site=${p.site}` : ""}`;

  return (
    <>
      <PageHeader
        title="Planning Gantt"
        subtitle={`Du ${dateFr(from)} au ${dateFr(to)} · chantiers et tâches datées`}
        actions={
          <>
            <Link href={nav(-28)} className="press rounded-lg border border-line bg-paper px-3 py-2 text-sm" aria-label="Quatre semaines plus tôt">←</Link>
            <Link href={`/planning/gantt${p.site ? `?site=${p.site}` : ""}`} className="press rounded-lg border border-line bg-paper px-3 py-2 text-sm">Aujourd&apos;hui</Link>
            <Link href={nav(28)} className="press rounded-lg border border-line bg-paper px-3 py-2 text-sm" aria-label="Quatre semaines plus tard">→</Link>
            <Link href="/planning" className="press rounded-lg border border-line bg-paper px-3 py-2 text-sm">Vue semaine</Link>
          </>
        }
      />
      <Card className="overflow-x-auto p-0">
        {groups.length === 0 ? (
          <div className="p-5"><Empty>Aucun chantier ni tâche datée sur cette période.</Empty></div>
        ) : (
          <div className="min-w-[960px] text-xs">
            <div className="grid grid-cols-[240px_1fr] border-b border-line text-muted">
              <div className="p-2 font-medium">Chantier / tâche</div>
              <div className="relative grid" style={{ gridTemplateColumns: `repeat(${weeks.length}, 1fr)` }}>
                {weeks.map((w) => <div key={w} className="border-l border-line p-2">{dateFr(w, { day: "2-digit", month: "short" })}</div>)}
              </div>
            </div>
            {groups.map(({ site, tasks: list }) => {
              const sp = pos(site.startDate, site.endDate);
              return (
                <div key={site.id} className="border-b border-line">
                  <div className="grid grid-cols-[240px_1fr] bg-soft/60">
                    <Link href={`/sites/${site.id}`} className="truncate p-2 text-sm font-semibold hover:underline">{site.name}</Link>
                    <div className="relative">
                      {todayPct >= 0 && todayPct <= 100 && <div className="absolute inset-y-0 w-px bg-accent" style={{ left: `${todayPct}%` }} aria-hidden />}
                      {sp && <div className="absolute top-2.5 h-3 rounded-sm bg-ink/80" style={sp} title={`${site.name} : ${dateFr(site.startDate)} → ${dateFr(site.endDate)}`} />}
                    </div>
                  </div>
                  {list.map((t) => {
                    const tp = pos(t.startDate, t.dueDate);
                    const deps = t.dependsOnIds.map((id) => title.get(id)).filter(Boolean);
                    return (
                      <div key={t.id} className="grid grid-cols-[240px_1fr]">
                        <div className="truncate py-1.5 pl-5 pr-2" title={t.title}>
                          <Link href={`/planning/tasks/${t.id}`} className="hover:underline">{t.title}</Link>
                          {deps.length > 0 && <span className="block truncate text-[11px] text-muted">après : {deps.join(", ")}</span>}
                        </div>
                        <div className="relative">
                          {todayPct >= 0 && todayPct <= 100 && <div className="absolute inset-y-0 w-px bg-accent/40" style={{ left: `${todayPct}%` }} aria-hidden />}
                          {tp && (
                            <div
                              className={clsx("absolute top-2 h-4 rounded", BAR[t.status] ?? "bg-line")}
                              style={tp}
                              title={`${t.title} · ${TASK_STATUS[t.status]?.label ?? t.status} · ${dateFr(t.startDate)} → ${dateFr(t.dueDate)} · ${t.assignees.map((a) => a.name).join(", ") || "non affectée"}`}
                            />
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        )}
      </Card>
      <p className="mt-3 text-xs text-muted">Première barre : période du chantier. Couleurs des tâches : gris à faire, bleu en cours, rouge bloquée, vert terminée. Trait bleu : aujourd&apos;hui.</p>
    </>
  );
}
