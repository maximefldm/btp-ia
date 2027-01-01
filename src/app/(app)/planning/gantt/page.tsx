import Link from "@/components/link";
import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { ganttData, previewReplan } from "@/server/services/planning";
import { ActionForm } from "@/components/action-form";
import { Gantt } from "@/components/gantt";
import { Card, Empty, PageHeader, Select } from "@/components/ui";
import { applyReplanAction, chainTasksAction } from "@/app/_actions/planning";
import { isOver, spanOf } from "@/lib/schedule";
import { addDays } from "@/lib/workdays";
import { dateFr, periodFr } from "@/lib/format";
import { can } from "@/server/permissions";

export const metadata = { title: "Planning en barres" };

const DAYS = 56;
const btn = "press rounded-lg border border-line bg-paper px-3 py-2 text-sm";

export default async function GanttPage({ searchParams }: { searchParams: Promise<{ from?: string; site?: string }> }) {
  const ctx = await requireCtx();
  requirePage(ctx, "tasks.read");
  const p = await searchParams;
  const site = p.site && /^[0-9a-f-]{36}$/i.test(p.site) ? p.site : undefined;
  const data = await ganttData(ctx, { siteId: site });
  const plan = can(ctx, "tasks.write") ? await previewReplan(ctx, { siteId: site }) : null;
  const wanted = p.from && /^\d{4}-\d{2}-\d{2}$/.test(p.from) && !Number.isNaN(Date.parse(p.from)) ? p.from : addDays(data.today, -7);
  const from = addDays(wanted, -((new Date(`${wanted}T12:00:00Z`).getUTCDay() + 6) % 7));
  const nav = (days: number) => `/planning/gantt?from=${addDays(from, days)}${site ? `&site=${site}` : ""}`;
  const loose = data.sites.filter((s) => s.canWrite && data.tasks.filter((t) => t.siteId === s.id && !isOver(t) && spanOf(t)).length > 1 && data.tasks.some((t) => t.siteId === s.id && !isOver(t) && spanOf(t) && !t.dependsOnIds.length && data.tasks.some((o) => o.siteId === s.id && spanOf(o) && spanOf(o)!.dueDate < spanOf(t)!.startDate)));
  const outside = data.tasks.some((t) => t.outdoor && !isOver(t));
  const lost = data.sites.filter((s) => !s.located && data.tasks.some((t) => t.siteId === s.id && t.outdoor && !isOver(t)));

  return (
    <>
      <PageHeader
        title="Planning en barres"
        subtitle={site ? data.sites[0]?.name : `Du ${dateFr(from)} au ${dateFr(addDays(from, DAYS - 1))}`}
        actions={
          <>
            <Link href={nav(-28)} className={btn} aria-label="Quatre semaines plus tôt">←</Link>
            <Link href={`/planning/gantt${site ? `?site=${site}` : ""}`} className={btn}>Aujourd&apos;hui</Link>
            <Link href={nav(28)} className={btn} aria-label="Quatre semaines plus tard">→</Link>
            {site && <Link href="/planning/gantt" className={btn}>Tous les chantiers</Link>}
            <Link href="/planning" className={btn}>Vue semaine</Link>
          </>
        }
      />
      {plan && plan.changes.length > 0 && (
        <Card title="Tâches à replacer" count={plan.changes.length} className="mb-4">
          <ul className="divide-y divide-line">
            {plan.changes.slice(0, 12).map((c) => (
              <li key={c.id} className="grid gap-x-4 py-2 text-sm sm:grid-cols-[1fr_auto]">
                <span><strong className="font-medium">{c.title}</strong> <span className="text-muted">· {c.siteName}</span><span className="block text-muted">{c.reasons.join(", ")}</span></span>
                <span className="tabular-nums sm:text-right"><span className="text-muted">{periodFr(c.from.startDate ?? c.from.dueDate, c.from.dueDate)}</span><span className="block font-medium">{periodFr(c.startDate, c.dueDate)}</span></span>
              </li>
            ))}
          </ul>
          {plan.changes.length > 12 && <p className="pt-2 text-sm text-muted">Et {plan.changes.length - 12} autres.</p>}
          {(plan.late.length > 0 || plan.overlaps.length > 0) && (
            <ul className="mt-2 space-y-1 rounded-lg border border-warn-line bg-warn-soft px-3 py-2 text-sm">
              {plan.late.map((l) => <li key={l.siteId}>« {l.name} » finirait le {dateFr(l.newEnd)} au lieu du {dateFr(l.endDate)}. La date promise au client n&apos;est pas modifiée.</li>)}
              {plan.overlaps.slice(0, 5).map((o) => <li key={o}>{o}.</li>)}
            </ul>
          )}
          <ActionForm action={applyReplanAction} submit="Appliquer ce planning">
            {site && <input type="hidden" name="siteId" value={site} />}
            <input type="hidden" name="signature" value={plan.signature} />
          </ActionForm>
        </Card>
      )}
      <Card className="p-0">
        {data.sites.some((s) => s.startDate || s.endDate) || data.tasks.some((t) => spanOf(t)) ? <Gantt data={data} from={from} days={DAYS} /> : <div className="p-5"><Empty>Aucun chantier ni tâche datée.</Empty></div>}
      </Card>
      <p className="mt-3 text-xs text-muted">Gris : à faire. Bleu : en cours. Rouge : bloquée. Vert : terminée. Contour ambre : météo défavorable. La flèche va d&apos;une tâche à celle qui l&apos;attend.</p>
      {outside && (
        <p className="mt-1 text-xs text-muted">
          Météo : <a href="https://www.met.no/en" target="_blank" rel="noopener" className="underline">MET Norway</a> (<a href="https://creativecommons.org/licenses/by/4.0/deed.fr" target="_blank" rel="noopener" className="underline">CC BY 4.0</a>), résumée par jour de travail. Repères indicatifs : l&apos;arrêt du chantier reste votre décision.
          {lost.length > 0 && ` Adresse à compléter pour la météo : ${lost.map((s) => s.name).join(", ")}.`}
        </p>
      )}
      {loose.length > 0 && (
        <Card title="Relier les tâches entre elles" className="mt-4 max-w-xl">
          <p className="mb-3 text-sm">Sans lien, un retard ne repousse rien. Chaque tâche attendra celle qui se termine juste avant elle ; vous pourrez changer chaque lien en ouvrant la tâche.</p>
          <ActionForm action={chainTasksAction} submit="Relier à la suite" variant="secondary">
            <Select label="Chantier" name="siteId" options={loose.map((s) => ({ value: s.id, label: s.name }))} />
          </ActionForm>
        </Card>
      )}
    </>
  );
}
