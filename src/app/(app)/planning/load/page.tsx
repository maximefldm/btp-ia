import Link from "next/link";
import clsx from "clsx";
import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { suggestTeamMoves, teamLoad } from "@/server/services/forecast";
import { ActionForm } from "@/components/action-form";
import { Card, Empty, PageHeader } from "@/components/ui";
import { teamMoveAction } from "@/app/_actions/trades";
import { dateFr } from "@/lib/format";
import { addDays } from "@/lib/workdays";

export const metadata = { title: "Charge des équipes" };

const WEEKS = 6;
const nowIso = () => new Date().toISOString().slice(0, 10);
const mondayOf = (d: string) => addDays(d, -((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7));
const state = (rate: number | null, planned: number) =>
  rate == null ? (planned > 0 ? { label: "Prévu mais absent", cls: "bg-danger-soft text-danger" } : { label: "Absent", cls: "bg-soft text-muted" })
  : rate > 110 ? { label: "Surchargé", cls: "bg-danger-soft text-danger" }
  : rate >= 70 ? { label: "Bien rempli", cls: "bg-ok-soft text-ok" }
  : rate > 0 ? { label: "Peut prendre plus", cls: "bg-warn-soft text-warn" }
  : { label: "Disponible", cls: "bg-accent-soft text-accent" };

export default async function LoadPage({ searchParams }: { searchParams: Promise<{ w?: string }> }) {
  const ctx = await requireCtx();
  requirePage(ctx, "team.read");
  const { w } = await searchParams;
  const from = mondayOf(w && /^\d{4}-\d{2}-\d{2}$/.test(w) && !Number.isNaN(Date.parse(w)) ? w : nowIso());
  const people = await teamLoad(ctx, from, WEEKS);
  const plan = can(ctx, "tasks.write") ? await suggestTeamMoves(ctx, from, WEEKS) : null;
  const link = "press rounded-lg border border-line bg-paper px-3 py-2 text-sm";
  return (
    <>
      <PageHeader
        title="Charge des équipes"
        subtitle={`Semaines du ${dateFr(from)} au ${dateFr(addDays(from, WEEKS * 7 - 1))}`}
        actions={
          <>
            <Link href={`/planning/load?w=${addDays(from, -28)}`} className={link} aria-label="Quatre semaines plus tôt">←</Link>
            <Link href="/planning/load" className={link}>Aujourd&apos;hui</Link>
            <Link href={`/planning/load?w=${addDays(from, 28)}`} className={link} aria-label="Quatre semaines plus tard">→</Link>
            <Link href="/planning" className={link}>Vue semaine</Link>
          </>
        }
      />
      <Card className="overflow-x-auto">
        {people.length ? (
          <table className="w-full min-w-[820px] border-separate border-spacing-1 text-sm">
            <thead>
              <tr className="text-xs text-muted">
                <th className="text-left font-medium">Personne</th>
                {people[0].weeks.map((x) => <th key={x.from} scope="col" className="font-medium">{dateFr(x.from, { day: "2-digit", month: "short" })}</th>)}
              </tr>
            </thead>
            <tbody>
              {people.map((p) => (
                <tr key={p.workerId}>
                  <th scope="row" className="pr-2 text-left font-normal">
                    <Link href={`/team/${p.workerId}`} className="hover:underline">{p.name}</Link>
                    <div className="text-xs text-muted">{p.trade ?? (p.kind === "subcontractor" ? "Sous-traitant" : "")}</div>
                  </th>
                  {p.weeks.map((x) => {
                    const s = state(x.rate, x.plannedHours);
                    return (
                      <td key={x.from} className={clsx("rounded-md px-2 py-1.5 text-center align-top", s.cls)} title={x.sites.join(", ") || undefined}>
                        <div className="font-semibold tabular-nums">{x.rate == null ? "—" : `${x.rate} %`}</div>
                        <div className="text-[11px]">{s.label}</div>
                        <div className="text-[11px] tabular-nums text-muted">{x.plannedHours.toLocaleString("fr-FR")} h / {x.capacityHours} h</div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        ) : <Empty>Ajoutez des salariés ou des sous-traitants pour voir leur charge.</Empty>}
      </Card>
      {plan && people.length > 0 && (
        <Card title="Répartition proposée" className="mt-4">
          {plan.moves.length ? (
            <ul className="divide-y divide-line">
              {plan.moves.map((m) => (
                <li key={`${m.taskId}-${m.from.id}`} className="flex flex-wrap items-start gap-3 py-3">
                  <div className="min-w-0 flex-1 basis-64">
                    <p className="text-sm">Confier <span className="font-medium">{m.title}</span>{m.siteName && ` (${m.siteName})`} à <span className="font-medium">{m.to.name}</span></p>
                    <p className="mt-0.5 text-xs text-muted">{m.reason}. Du {dateFr(m.start)} au {dateFr(m.end)}.</p>
                    <p className="mt-0.5 text-xs tabular-nums text-muted">{m.from.name} : {m.before == null ? "absence" : `${m.before} %`} → {m.after == null ? "absence" : `${m.after} %`} · {m.to.name} : {m.receiverAfter} % au plus</p>
                  </div>
                  <ActionForm action={teamMoveAction} submit="Appliquer" variant="secondary" className="-mt-3">
                    <input type="hidden" name="taskId" value={m.taskId} />
                    <input type="hidden" name="fromWorkerId" value={m.from.id} />
                    <input type="hidden" name="toWorkerId" value={m.to.id} />
                    <input type="hidden" name="from" value={from} />
                  </ActionForm>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted">{plan.unsolved.length ? "Aucun transfert possible sans dépasser la charge de quelqu'un d'autre." : "Rien à rééquilibrer sur ces semaines."}</p>}
          {plan.unsolved.length > 0 && (
            <div className="mt-3 border-t border-line pt-3 text-sm">
              <p className="font-medium">À régler autrement</p>
              <ul className="mt-1 space-y-0.5 text-xs text-muted">{plan.unsolved.map((u) => <li key={`${u.name}-${u.week}`}>{u.name}, semaine du {dateFr(u.week)} : {u.reason}</li>)}</ul>
            </div>
          )}
          <p className="mt-3 text-xs text-muted">Seules les tâches pas encore commencées sont proposées, entre personnes du même métier (ou ayant cette compétence sur leur fiche). Les dates ne changent pas.</p>
        </Card>
      )}
      <p className="mt-3 text-xs text-muted">Base : 7 h par jour ouvré, absences et jours fériés déduits. Une tâche sans heures estimées compte pour des journées pleines, un jour affecté à un chantier sans tâche aussi.</p>
    </>
  );
}
