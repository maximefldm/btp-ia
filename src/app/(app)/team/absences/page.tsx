import Link from "@/components/link";
import { Stethoscope, CalendarClock, CalendarDays, CalendarOff } from "lucide-react";
import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { today } from "@/server/services/_base";
import { listAbsences, listWorkers, pendingAbsences, sickLeaves } from "@/server/services/workers";
import { AbsenceFields, ProofInput } from "@/components/absence-fields";
import { AddPanel } from "@/components/add-panel";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, Empty, Field, PageHeader, Select } from "@/components/ui";
import { ABSENCE_STATUS, ABSENCE_TYPE, periodFr } from "@/lib/format";
import { acknowledgeSickAction, createAbsenceAction, decideAbsenceAction, deleteAbsenceAction, sickProofAction, updateAbsenceAction } from "@/app/_actions/core";

export const metadata = { title: "Absences" };

/** Modifier et supprimer, sous la ligne : rien ne s'ouvre tant qu'on ne le demande pas. */
function Change({ a, remove }: { a: { id: string; type: string; startDate: string; endDate: string; reason: string | null }; remove: string }) {
  return (
    <details className="group w-full sm:w-auto sm:[&[open]]:w-full">
      <summary className="press inline-flex cursor-pointer list-none rounded-lg border border-line-2 px-3 py-1.5 text-[13px] font-medium hover:bg-soft [&::-webkit-details-marker]:hidden"><span className="group-open:hidden">Modifier</span><span className="hidden group-open:inline">Fermer</span></summary>
      <div className="mt-3 max-w-md rounded-xl bg-soft p-4">
        <ActionForm key={`${a.type}${a.startDate}${a.endDate}`} action={updateAbsenceAction} submit="Enregistrer les changements" className="space-y-3">
          <input type="hidden" name="id" value={a.id} />
          <AbsenceFields mine={false} now={a} />
        </ActionForm>
        <ActionForm action={deleteAbsenceAction} submit={remove} variant="danger"><input type="hidden" name="id" value={a.id} /></ActionForm>
      </div>
    </details>
  );
}

const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;

export default async function AbsencesPage() {
  const ctx = await requireCtx();
  requirePage(ctx, "absences.read");
  const manage = can(ctx, "absences.write");
  const [pending, sick, rows, workers] = await Promise.all([
    manage ? pendingAbsences(ctx) : Promise.resolve([]),
    manage ? sickLeaves(ctx) : Promise.resolve([]),
    listAbsences(ctx, {}),
    manage && can(ctx, "team.read") ? listWorkers(ctx, { activeOnly: true }) : Promise.resolve([]),
  ]);
  const unseen = sick.filter((a) => !a.decidedAt).length;
  const mine = rows.filter((r) => r.a.workerId === ctx.workerId);
  const upcoming = manage ? rows.filter((r) => r.a.status === "approved" && r.a.endDate >= today()).reverse() : [];
  const boss = ctx.role === "owner" || ctx.role === "admin";
  return (
    <>
      <PageHeader title="Absences" subtitle={manage ? `${pending.length ? `${pending.length} demande${pending.length > 1 ? "s" : ""} en attente de réponse` : "Aucune demande en attente"}${unseen ? `, ${unseen} arrêt${unseen > 1 ? "s" : ""} maladie à voir` : ""}` : "Vos demandes et leurs réponses"} actions={(ctx.workerId || workers.length > 0) && <AddPanel label={workers.length ? "Enregistrer une absence" : "Demander une absence"}><ActionForm action={createAbsenceAction} submit={workers.length ? "Enregistrer" : "Envoyer"} className="space-y-4">
              {workers.length > 0 && <Select label="Intervenant" name="workerId" defaultValue={workers.some((w) => w.id === ctx.workerId) ? ctx.workerId! : undefined} options={workers.map((w) => ({ value: w.id, label: `${w.firstName} ${w.lastName}`.trim() }))} />}
              <AbsenceFields mine={!boss && workers.length === 0} />
              {!boss && workers.length > 0 && <p className="text-xs text-muted">Votre propre absence passe par un autre responsable.</p>}
            </ActionForm></AddPanel>} />
        <div className="grid items-start gap-4 xl:grid-cols-2">
          {sick.length > 0 && (
            <Card title="Arrêts maladie" icon={<Stethoscope size={17} />}>
              <ul className="divide-y divide-line">
                {sick.map((a) => (
                  <li key={a.id} className="py-4 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-semibold">{a.workerName}</span>
                      <span className="text-sm">{periodFr(a.startDate, a.endDate)}</span>
                      <Badge tone={a.decidedAt ? "gray" : "red"}>{a.decidedAt ? "Vu" : "À voir"}</Badge>
                      <Badge tone={a.proofAt ? "green" : "amber"}>{a.proofAt ? (a.proofKey ? "Justificatif joint" : "Justificatif papier reçu") : "Justificatif manquant"}</Badge>
                    </div>
                    <p className="mt-1 text-sm">
                      <span className="text-muted">Chantiers touchés :</span> {[...new Set(a.impacted.sites.map((s) => s.name))].join(", ") || "aucun"}
                    </p>
                    {a.own ? (
                      <p className="mt-2 text-sm text-muted">Un autre responsable doit confirmer l&apos;avoir vu.</p>
                    ) : (
                      <div className="flex flex-wrap items-end gap-2">
                        {!a.decidedAt && (
                          <ActionForm action={acknowledgeSickAction} submit="J'ai vu">
                            <input type="hidden" name="id" value={a.id} />
                          </ActionForm>
                        )}
                        {a.proofKey && <a href={`/api/absences/${a.id}/proof`} target="_blank" rel="noreferrer" className="press mt-3 rounded-lg border border-line bg-paper px-3.5 py-2 text-sm">Ouvrir le justificatif</a>}
                        {!a.proofAt && (
                          <ActionForm action={sickProofAction} submit="Papier reçu" variant="secondary">
                            <input type="hidden" name="id" value={a.id} />
                            <input type="hidden" name="paper" value="1" />
                          </ActionForm>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-muted">Un arrêt prescrit par un médecin ne se refuse pas : vous confirmez l&apos;avoir vu.</p>
            </Card>
          )}
          {manage && (
            <Card title="Demandes à traiter" icon={<CalendarClock size={17} />}>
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
                              <button name="decision" value="approve" className="press rounded-lg bg-brand px-3.5 py-2 text-sm font-medium text-white">Accepter</button>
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
            <Card title="Mes absences" icon={<CalendarOff size={17} />}>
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
                      {a.type === "sick" ? <Badge tone={a.decidedAt ? "green" : "amber"}>{a.decidedAt ? "Vu par le responsable" : "Responsable prévenu"}</Badge> : <Badge tone={ABSENCE_STATUS[a.status]?.tone}>{ABSENCE_STATUS[a.status]?.label}</Badge>}
                      {a.type === "sick" && a.proofAt && <Badge tone="green">Justificatif reçu</Badge>}
                      {a.status === "requested" && <Change a={a} remove="Retirer ma demande" />}
                      {a.type === "sick" && !a.proofAt && (
                        <ActionForm action={sickProofAction} submit="Envoyer le justificatif" variant="secondary" className="w-full space-y-2">
                          <input type="hidden" name="id" value={a.id} />
                          <ProofInput required label="Justificatif manquant (photo ou PDF)" />
                        </ActionForm>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
          {manage && (
            <Card title="Absences à venir" icon={<CalendarDays size={17} />}>
              {upcoming.length === 0 ? (
                <Empty>Personne n&apos;est absent.</Empty>
              ) : (
                <ul className="divide-y divide-line text-sm">
                  {upcoming.map((r) => (
                    <li key={r.a.id} className="flex flex-wrap items-center gap-2 py-2.5">
                      <span className="min-w-0 flex-1">
                        {can(ctx, "team.read") ? <Link href={`/team/${r.a.workerId}`} className="font-medium hover:underline">{r.firstName} {r.lastName}</Link> : <span className="font-medium">{r.firstName} {r.lastName}</span>} · {ABSENCE_TYPE[r.a.type]} {periodFr(r.a.startDate, r.a.endDate)}
                      </span>
                      {(boss || r.a.workerId !== ctx.workerId) && <Change a={r.a} remove="Supprimer l'absence" />}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </div>
    </>
  );
}
