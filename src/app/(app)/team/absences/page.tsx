import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { today } from "@/server/services/_base";
import { listAbsences, listWorkers, pendingAbsences } from "@/server/services/workers";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, Empty, Field, PageHeader, Select } from "@/components/ui";
import { ABSENCE_STATUS, ABSENCE_TYPE, periodFr } from "@/lib/format";
import { createAbsenceAction, decideAbsenceAction, deleteAbsenceAction } from "@/app/_actions/core";

export const metadata = { title: "Absences" };

const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;

export default async function AbsencesPage() {
  const ctx = await requireCtx();
  requirePage(ctx, "absences.read");
  const manage = can(ctx, "absences.write");
  const [pending, rows, workers] = await Promise.all([
    manage ? pendingAbsences(ctx) : Promise.resolve([]),
    listAbsences(ctx, {}),
    manage && can(ctx, "team.read") ? listWorkers(ctx, { activeOnly: true }) : Promise.resolve([]),
  ]);
  const mine = rows.filter((r) => r.a.workerId === ctx.workerId);
  const upcoming = manage ? rows.filter((r) => r.a.status === "approved" && r.a.endDate >= today()).reverse() : [];
  const boss = ctx.role === "owner" || ctx.role === "admin";
  return (
    <>
      <PageHeader title="Absences" subtitle={manage ? `${pending.length} demande(s) en attente de réponse` : "Vos demandes et leurs réponses"} />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-4">
          {manage && (
            <Card title="Demandes à traiter">
              {pending.length === 0 ? (
                <Empty>Aucune demande en attente.</Empty>
              ) : (
                <ul className="divide-y divide-line">
                  {pending.map((a) => {
                    const touched = [...new Set(a.impacted.sites.map((s) => s.name))];
                    return (
                      <li key={a.id} className="py-4 first:pt-0 last:pb-0">
                        <div className="flex flex-wrap items-baseline gap-x-2">
                          <span className="font-semibold">{a.workerName}</span>
                          <span className="text-sm">{ABSENCE_TYPE[a.type]} {periodFr(a.startDate, a.endDate)}</span>
                          <span className="text-sm text-muted">{days(a.startDate, a.endDate)} jour(s)</span>
                        </div>
                        {a.reason && <p className="mt-1 text-sm">{a.reason}</p>}
                        <dl className="mt-2 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
                          <dt className="text-muted">Chantiers touchés</dt>
                          <dd className={touched.length ? "font-medium text-warn" : ""}>{touched.join(", ") || "Aucun"}</dd>
                          <dt className="text-muted">Tâches à réaffecter</dt>
                          <dd className={a.impacted.tasks.length ? "font-medium text-warn" : ""}>{a.impacted.tasks.map((t) => t.title).slice(0, 5).join(", ") || "Aucune"}{a.impacted.tasks.length > 5 && ` et ${a.impacted.tasks.length - 5} autres`}</dd>
                          <dt className="text-muted">Déjà absents</dt>
                          <dd>{a.alsoAbsent.join(", ") || "Personne"}</dd>
                        </dl>
                        {a.own ? (
                          <p className="mt-2 text-sm text-muted">Votre demande doit être acceptée par un autre responsable.</p>
                        ) : (
                          <ActionForm action={decideAbsenceAction} hideSubmit className="mt-3">
                            <input type="hidden" name="id" value={a.id} />
                            <Field label="Message au salarié (facultatif)" name="note" maxLength={500} />
                            <div className="mt-2 flex gap-2">
                              <button name="decision" value="approve" className="press rounded-lg bg-ink px-3.5 py-2 text-sm font-medium text-white">Accepter</button>
                              <button name="decision" value="reject" className="press rounded-lg border border-line bg-paper px-3.5 py-2 text-sm">Refuser</button>
                            </div>
                          </ActionForm>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          )}
          {ctx.workerId && (!manage || mine.length > 0) && (
            <Card title="Mes absences">
              {mine.length === 0 ? (
                <Empty>Aucune demande pour l&apos;instant.</Empty>
              ) : (
                <ul className="divide-y divide-line text-sm">
                  {mine.map(({ a }) => (
                    <li key={a.id} className="flex flex-wrap items-center gap-2 py-2.5">
                      <span className="min-w-0 flex-1">
                        <span className="font-medium">{ABSENCE_TYPE[a.type]}</span> {periodFr(a.startDate, a.endDate)}
                        {a.decisionNote && <span className="block text-muted">Réponse : {a.decisionNote}</span>}
                      </span>
                      <Badge tone={ABSENCE_STATUS[a.status]?.tone}>{ABSENCE_STATUS[a.status]?.label}</Badge>
                      {a.status === "requested" && (
                        <ActionForm action={deleteAbsenceAction} hideSubmit>
                          <input type="hidden" name="id" value={a.id} />
                          <button className="text-xs text-muted underline hover:text-danger">Retirer</button>
                        </ActionForm>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
          {manage && (
            <Card title="Absences à venir">
              {upcoming.length === 0 ? (
                <Empty>Personne n&apos;est absent.</Empty>
              ) : (
                <ul className="divide-y divide-line text-sm">
                  {upcoming.map((r) => (
                    <li key={r.a.id} className="flex flex-wrap items-center gap-2 py-2.5">
                      <span className="min-w-0 flex-1">
                        {can(ctx, "team.read") ? <Link href={`/team/${r.a.workerId}`} className="font-medium hover:underline">{r.firstName} {r.lastName}</Link> : <span className="font-medium">{r.firstName} {r.lastName}</span>} · {ABSENCE_TYPE[r.a.type]} {periodFr(r.a.startDate, r.a.endDate)}
                      </span>
                      {(boss || r.a.workerId !== ctx.workerId) && (
                        <ActionForm action={deleteAbsenceAction} hideSubmit>
                          <input type="hidden" name="id" value={r.a.id} />
                          <button className="text-xs text-muted underline hover:text-danger">Supprimer</button>
                        </ActionForm>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </div>
        {(ctx.workerId || workers.length > 0) && (
          <Card title={workers.length ? "Enregistrer une absence" : "Demander une absence"} className="self-start">
            <ActionForm action={createAbsenceAction} submit={workers.length ? "Enregistrer" : "Envoyer la demande"} className="space-y-3">
              {workers.length > 0 && <Select label="Intervenant" name="workerId" defaultValue={workers.some((w) => w.id === ctx.workerId) ? ctx.workerId! : undefined} options={workers.map((w) => ({ value: w.id, label: `${w.firstName} ${w.lastName}`.trim() }))} />}
              <Select label="Type" name="type" defaultValue="leave" options={Object.entries(ABSENCE_TYPE).map(([value, label]) => ({ value, label }))} />
              <div className="grid grid-cols-2 gap-2">
                <Field label="Du" name="startDate" type="date" required />
                <Field label="Au" name="endDate" type="date" />
              </div>
              <Field label="Motif (facultatif)" name="reason" maxLength={500} />
              {!boss && <p className="text-xs text-muted">Votre propre absence doit être acceptée par un responsable. Un arrêt maladie est enregistré tout de suite, sans motif.</p>}
            </ActionForm>
          </Card>
        )}
      </div>
    </>
  );
}
