import Link from "@/components/link";
import { Clock } from "lucide-react";
import { addDays, format, parseISO, startOfWeek } from "date-fns";
import { requireCtx } from "@/server/auth/session";
import { can, grantOf } from "@/server/permissions";
import { MAX_SHIFT_HOURS, currentEntry, listTime, parisDay, timeToConfirm, totalsByWorker } from "@/server/services/time";
import { listSites } from "@/server/services/sites";
import { listWorkers } from "@/server/services/workers";
import { AddPanel } from "@/components/add-panel";
import { Asks } from "@/components/asks";
import { asButtons } from "@/lib/ask-quick";
import { ActionForm } from "@/components/action-form";
import { ShiftTimes } from "@/components/shift-times";
import { ClockInForm } from "@/components/clock-in";
import { Badge, Card, Empty, Field, PageHeader, Select, Table, Td } from "@/components/ui";
import { clockInAction, clockOutAction, confirmTimeAction, deleteTimeAction, recordTimeAction, reviewTimeAction } from "@/app/_actions/time";
import { dateFr } from "@/lib/format";
import { Bars, Legend, PALETTE } from "@/components/charts";

export const metadata = { title: "Pointage" };

const STATUS: Record<string, { label: string; tone: "gray" | "green" | "red" | "amber" }> = {
  pending: { label: "À valider", tone: "gray" },
  to_confirm: { label: "À confirmer", tone: "amber" },
  validated: { label: "Validé", tone: "green" },
  rejected: { label: "Refusé", tone: "red" },
};
const hm = (d: Date) => d.toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" });
const plusOne = (a: Date, b: Date) => parisDay(a).day !== parisDay(b).day;
const h = (n: number) => `${n.toFixed(2).replace(".", ",")} h`;

export default async function TimePage({ searchParams }: { searchParams: Promise<{ week?: string; site?: string }> }) {
  const ctx = await requireCtx();
  if (!can(ctx, "time.read")) return <PageHeader title="Pointage" subtitle="Vous n'avez pas accès au pointage." />;
  const sp = await searchParams;
  const base = sp.week && /^\d{4}-\d{2}-\d{2}$/.test(sp.week) ? parseISO(sp.week) : new Date();
  const monday = startOfWeek(base, { weekStartsOn: 1 });
  const from = format(monday, "yyyy-MM-dd");
  const to = format(addDays(monday, 6), "yyyy-MM-dd");
  const siteId = sp.site && /^[0-9a-f-]{36}$/.test(sp.site) ? sp.site : undefined;

  const [rows, current, toConfirm, sites] = await Promise.all([listTime(ctx, { from, to, siteId }), currentEntry(ctx), timeToConfirm(ctx), can(ctx, "sites.read") ? listSites(ctx, {}) : Promise.resolve([])]);
  const activeSites = sites.filter((s) => !["completed", "archived"].includes(s.status)).map((s) => ({ id: s.id, name: s.name }));
  const writeScope = grantOf(ctx, "time.write")?.scope;
  const forOthers = writeScope === "all" || writeScope === "assigned";
  const workers = forOthers && can(ctx, "team.read") ? await listWorkers(ctx, { activeOnly: true }) : [];
  const canReview = can(ctx, "time.validate");
  const totals = totalsByWorker(rows);
  const pending = rows.filter((r) => r.entry.status === "pending" && r.entry.endedAt);
  // Patron et administrateur : leurs heures sont validées d'office, ils les corrigent eux-mêmes.
  const boss = ctx.role === "owner" || ctx.role === "admin";
  const mine = (r: (typeof rows)[number]) => r.entry.workerId === ctx.workerId && !!r.entry.endedAt && (r.entry.status === "pending" || (boss && r.entry.status === "validated"));
  const week = (n: number) => `/time?week=${format(addDays(monday, n * 7), "yyyy-MM-dd")}${siteId ? `&site=${siteId}` : ""}`;

  return (
    <>
      <PageHeader
        title="Pointage"
        subtitle={`Semaine du ${dateFr(from)} au ${dateFr(to)}`}
        actions={
          <div className="flex flex-wrap gap-2">
            {can(ctx, "time.write") && activeSites.length > 0 && (ctx.workerId || workers.length > 0) && <AddPanel label="Saisir des heures"><ActionForm action={recordTimeAction} hideSubmit>
                <Asks submit="Enregistrer" asks={[
                  ...(workers.length > 0 ? [{ q: "Pour qui ?", bare: true, quick: [asButtons("workerId", workers.map((w) => ({ value: w.id, label: `${w.firstName} ${w.lastName}`.trim() })))], fields: <Select label="Personne" name="workerId" defaultValue={ctx.workerId ?? ""} options={workers.map((w) => ({ value: w.id, label: `${w.firstName} ${w.lastName}`.trim() }))} /> }] : []),
                  { q: "Sur quel chantier ?", bare: true, quick: [asButtons("siteId", activeSites.map((s) => ({ value: s.id, label: s.name })), 6)], fields: <Select label="Chantier" name="siteId" options={activeSites.map((s) => ({ value: s.id, label: s.name }))} /> },
                  { q: "Quel jour, de quand à quand ?", why: "Une journée habituelle est déjà écrite.", fields: <div className="space-y-3 sm:col-span-2"><Field label="Date du début" name="date" type="date" required defaultValue={format(new Date(), "yyyy-MM-dd")} /><ShiftTimes max={MAX_SHIFT_HOURS} /><Field label="Note" name="note" maxLength={500} /></div> },
                ]} />
              </ActionForm></AddPanel>}
            <Link href={week(-1)} className="press rounded-lg border border-line bg-paper px-3 py-2 text-sm" aria-label="Semaine précédente">
              ←
            </Link>
            <Link href="/time" className="press rounded-lg border border-line bg-paper px-3 py-2 text-sm">
              Cette semaine
            </Link>
            <Link href={week(1)} className="press rounded-lg border border-line bg-paper px-3 py-2 text-sm" aria-label="Semaine suivante">
              →
            </Link>
            {grantOf(ctx, "time.validate")?.scope === "all" && (
              <a href={`/api/export/payroll?month=${format(monday, "yyyy-MM")}`} className="press rounded-lg border border-line bg-paper px-3 py-2 text-sm" title="Heures validées du mois, normales et supplémentaires">
                Export paie ({format(monday, "MM/yyyy")})
              </a>
            )}
          </div>
        }
      />
      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <div className="space-y-4">
          {toConfirm.length > 0 && (
            <Card title="Heure de fin à confirmer" icon={<Clock size={17} />}>
              <p className="mb-2 text-sm">Ces pointages n&apos;ont pas été terminés. Ils ont été arrêtés à une heure estimée : indiquez l&apos;heure réelle.</p>
              <ul className="divide-y divide-line">
                {toConfirm.map((t) => (
                  <li key={t.id} className="py-3 last:pb-0">
                    <p className="mb-2 text-sm">
                      <strong>{t.mine ? "Vous" : t.workerName}</strong>, {dateFr(t.startedAt, { weekday: "long", day: "2-digit", month: "2-digit" })} à partir de {hm(t.startedAt)}
                      {t.siteName && <> · {t.siteName}</>}
                    </p>
                    <ActionForm action={confirmTimeAction} submit="Confirmer">
                      <input type="hidden" name="id" value={t.id} />
                      <ShiftTimes start={hm(t.startedAt)} end={hm(t.endedAt)} pause={String(t.breakMinutes)} max={MAX_SHIFT_HOURS} />
                    </ActionForm>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {canReview && pending.length > 0 && (
            <p className="rounded-lg border border-line bg-soft px-3 py-2 text-sm">{pending.length} pointage{pending.length > 1 ? "s" : ""} à valider cette semaine.</p>
          )}
          {totals.length > 0 && (
            <Card title="Total de la semaine" actions={<Legend series={[{ label: "Validées", color: PALETTE.ok }, { label: "À valider", color: PALETTE.expenses }]} />}>
              <Bars mark={35} markLabel="35 h" rows={totals.map((t) => ({ id: t.workerId, label: t.name, parts: [{ label: "Validées", value: t.validated, color: PALETTE.ok }, { label: "À valider", value: t.pending, color: PALETTE.expenses }], text: h(t.hours), detail: t.pending ? `${h(t.pending)} à valider` : undefined }))} />
            </Card>
          )}
          <Card title={`Heures (${rows.length})`}>
            {rows.length === 0 ? (
              <Empty>Aucune heure pointée sur cette semaine.</Empty>
            ) : (
              <ActionForm action={reviewTimeAction} hideSubmit>
                <Table head={[...(canReview ? [""] : []), "Jour", "Personne", "Chantier", "Horaires", "Durée", "Statut", ""]}>
                  {rows.map((r) => (
                    <tr key={r.entry.id}>
                      {canReview && (
                        <Td>{r.entry.status === "pending" && r.entry.endedAt && <input type="checkbox" name="ids" value={r.entry.id} aria-label={`Sélectionner le pointage de ${r.workerName}`} />}</Td>
                      )}
                      <Td>{dateFr(r.entry.startedAt, { weekday: "short", day: "2-digit", month: "2-digit" })}</Td>
                      <Td>{r.workerName}</Td>
                      <Td>{r.siteName ?? "—"}</Td>
                      <Td>
                        {hm(r.entry.startedAt)} – {r.entry.endedAt ? hm(r.entry.endedAt) : "en cours"}
                        {r.entry.endedAt && plusOne(r.entry.startedAt, r.entry.endedAt) && <span className="text-xs text-muted" title="Fin le lendemain"> (+1 j)</span>}
                        {r.entry.breakMinutes ? <span className="text-xs text-muted"> · pause {r.entry.breakMinutes} min</span> : null}
                      </Td>
                      <Td className="whitespace-nowrap">{r.hours != null ? h(r.hours) : "—"}</Td>
                      <Td>
                        <Badge tone={STATUS[r.entry.status]?.tone}>{STATUS[r.entry.status]?.label}</Badge>
                      </Td>
                      <Td>{r.entry.note && <span className="text-xs text-muted">{r.entry.note}</span>}</Td>
                    </tr>
                  ))}
                </Table>
                {canReview && pending.length > 0 && (
                  <div className="mt-3 flex gap-2">
                    <button name="status" value="validated" className="press rounded-lg bg-brand px-3.5 py-2 text-sm font-medium text-white">
                      Valider la sélection
                    </button>
                    <button name="status" value="rejected" className="press rounded-lg border border-line bg-paper px-3.5 py-2 text-sm">
                      Refuser la sélection
                    </button>
                  </div>
                )}
              </ActionForm>
            )}
          </Card>
        </div>

        <div className="space-y-4">
          {ctx.workerId && can(ctx, "time.write") && (
            <Card title={current ? "Pointage en cours" : "Pointer"}>
              {current ? (
                <ActionForm action={clockOutAction} submit="Terminer">
                  <p className="mb-3 text-sm">
                    Depuis {hm(current.entry.startedAt)} sur <strong>{current.siteName ?? "—"}</strong>
                  </p>
                  <Field label="Pause (minutes)" name="breakMinutes" type="number" min={0} max={600} defaultValue="0" />
                  <Field label="Note (facultatif)" name="note" className="mt-2" maxLength={500} />
                </ActionForm>
              ) : (
                <ClockInForm action={clockInAction} sites={activeSites} />
              )}
            </Card>
          )}
          {rows.some(mine) && (
            <Card title="Corriger mes heures">
              <p className="mb-2 text-xs text-muted">{boss ? "Supprimez une ligne fausse, puis saisissez-la à nouveau." : "Seules les heures pas encore validées peuvent être supprimées."}</p>
              <ul className="space-y-2">
                {rows
                  .filter(mine)
                  .map((r) => (
                    <li key={r.entry.id} className="flex items-center justify-between gap-2 text-sm">
                      <span>
                        {dateFr(r.entry.startedAt, { weekday: "short", day: "2-digit", month: "2-digit" })} · {r.hours != null ? h(r.hours) : ""}
                      </span>
                      <ActionForm action={deleteTimeAction} submit="Supprimer" variant="danger">
                        <input type="hidden" name="id" value={r.entry.id} />
                      </ActionForm>
                    </li>
                  ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
