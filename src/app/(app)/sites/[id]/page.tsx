import { redirect } from "next/navigation";
import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { orNotFound } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { getSite360 } from "@/server/services/sites";
import { siteProfitability } from "@/server/services/finance";
import { siteSchedule } from "@/server/services/flows";
import { siteForecasts } from "@/server/services/forecast";
import { defectCounts } from "@/server/services/quality";
import { latestEstimate } from "@/server/services/progress";
import { listLandStudies } from "@/server/services/land";
import { listDrawings } from "@/server/services/drawings";
import { listExpertRequests } from "@/server/services/experts";
import { autoPlanAction, decideEstimateAction, estimateProgressAction, expertStatusAction, sendToExpertAction } from "@/app/_actions/trades";
import { Gauge, Progress, siteColor } from "@/components/charts";
import { listWorkers } from "@/server/services/workers";
import { listDocuments, listFolders } from "@/server/services/documents";
import { DocumentList, NewFolderForm, UploadForm } from "@/components/documents";
import { openSiteChannelAction } from "@/app/_actions/messaging";
import { saveSiteSetupAction } from "@/app/_actions/onboarding";
import { SITE_SETUP_QUESTIONS } from "@/server/services/onboarding";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, Empty, Field, PageHeader, Select, Stat, TextArea } from "@/components/ui";
import { EXPERT_KINDS, EXPERT_STATUS, QUOTE_STATUS, SITE_STATUS, TASK_STATUS, dateFr, datesFr, dateTimeFr, euros, invoiceStatus } from "@/lib/format";
import { SITE_STATUSES } from "@/server/db/schema";
import {
  addSiteEventAction,
  assignWorkersAction,
  createTaskAction,
  deleteSiteAction,
  resolveSiteEventAction,
  setTaskStatusAction,
  shiftSiteAction,
  unassignWorkerAction,
  updateSiteAction,
} from "@/app/_actions/core";

export const metadata = { title: "Chantier" };
// L'estimation d'après les photos attend la réponse de l'IA.
export const maxDuration = 300;

const EVENT_KIND: Record<string, string> = { incident: "Incident", blocker: "Blocage", change_request: "Demande client", report: "Compte rendu", note: "Note" };

export default async function SitePage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  const { id } = await params;
  const d = await orNotFound(getSite360(ctx, id));
  const s = d.site;
  const canWrite = can(ctx, "sites.write");
  const workers = can(ctx, "team.read") ? await listWorkers(ctx, { activeOnly: true }) : [];
  const profit = can(ctx, "finance.read") ? await siteProfitability(ctx, id).catch(() => null) : null;
  const mapsUrl = s.latitude != null ? `https://www.google.com/maps/search/?api=1&query=${s.latitude},${s.longitude}` : s.address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([s.address, s.postalCode, s.city].filter(Boolean).join(" "))}` : null;
  const schedule = can(ctx, "invoices.read") ? await siteSchedule(ctx, id).catch(() => []) : [];
  const [forecast] = await siteForecasts(ctx, id);
  const defects = await defectCounts(ctx, id);
  const estimate = canWrite ? await latestEstimate(ctx, id) : null;
  const lands = can(ctx, "quotes.read") ? await listLandStudies(ctx, id) : [];
  const staffDocs = ctx.role !== "subcontractor" && can(ctx, "documents.read");
  const [drawings, experts] = staffDocs ? await Promise.all([listDrawings(ctx, id), listExpertRequests(ctx, id)]) : [[], []];
  const undated = d.tasks.filter((t) => !t.startDate && !t.dueDate && !["done", "validated", "cancelled"].includes(t.status)).length;
  const canDocs = can(ctx, "documents.read");
  const [docs, folders] = canDocs ? await Promise.all([listDocuments(ctx, { siteId: id }), listFolders(ctx, id)]) : [[], []];
  const workerOpts = workers.map((w) => ({ value: w.id, label: `${w.firstName} ${w.lastName}`.trim() + (w.trade ? ` · ${w.trade}` : "") }));

  return (
    <>
      <PageHeader
        title={s.name}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={SITE_STATUS[s.status]?.tone}>{SITE_STATUS[s.status]?.label}</Badge>
            <span>{s.reference}</span>
            {d.client && (
              can(ctx, "clients.read") ? <Link href={`/clients/${d.client.id}`} className="hover:underline">· {d.client.name}</Link> : <span>· {d.client.name}</span>
            )}
            <span>
              · {datesFr(s.startDate, s.endDate)}
            </span>
          </span>
        }
      />

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Avancement" value={`${s.progress} %`} visual={<Progress value={s.progress} color={siteColor(s)} className="w-20" />} hint={`${d.tasks.filter((t) => ["done", "validated"].includes(t.status)).length}/${d.tasks.length} tâches terminées`} />
        <Stat label="Heures pointées" value={`${Math.round(d.hours.minutes / 60)} h`} hint={d.hours.costCents != null ? `Coût ${euros(d.hours.costCents)}` : undefined} />
        {profit ? (
          <>
            <Stat label="Marge prévue" value={euros(profit.planned.marginCents)} hint={profit.planned.marginRate != null ? `${Math.round(profit.planned.marginRate * 100)} %` : "pas de devis accepté"} />
            <Stat label="Marge réelle" value={euros(profit.actual.marginCents)} visual={profit.budgetUsedRate != null ? <Gauge ratio={profit.budgetUsedRate} label="budget" size={84} /> : undefined} hint={`Coûts ${euros(profit.actual.totalCostCents)}${s.budgetCents ? ` / budget ${euros(s.budgetCents)}` : ""}`} tone={profit.actual.marginCents < 0 ? "danger" : profit.actual.marginRate != null ? "ok" : undefined} />
          </>
        ) : (
          <Stat label="Équipe" value={d.team.length} />
        )}
      </div>
      {profit?.missing.length ? <p className="-mt-2 mb-4 text-xs text-warn">Données manquantes : {profit.missing.join(" ; ")}</p> : null}

      {d.alerts.length > 0 && (
        <Card title="Alertes du chantier" className="mb-4 border-[#f6d2d2]">
          {d.alerts.map((a) => (
            <div key={a.id} className="py-1 text-sm">
              <span className="font-medium">{a.title}</span> {a.body && <span className="text-muted">— {a.body}</span>}
            </div>
          ))}
        </Card>
      )}

      {forecast && (forecast.projectedEnd || forecast.projectedCostCents != null) && (
        <Card title="Prévision au rythme actuel" className="mb-4">
          <div className="flex flex-wrap items-start gap-x-8 gap-y-3 text-sm">
            <div>
              <div className="text-xs text-muted">Avancement attendu aujourd&apos;hui</div>
              <div className="tabular-nums">{forecast.expectedProgress} % <span className="text-muted">(réel {forecast.progress} %)</span></div>
            </div>
            {forecast.projectedEnd && (
              <div>
                <div className="text-xs text-muted">Fin projetée</div>
                <div className="flex items-center gap-2">{dateFr(forecast.projectedEnd)} {["late", "both"].includes(forecast.risk) ? <Badge tone="amber">{forecast.lateDays} jours ouvrés de retard</Badge> : <Badge tone="green">Dans les temps</Badge>}</div>
              </div>
            )}
            {forecast.projectedCostCents != null && (
              <div>
                <div className="text-xs text-muted">Coût final projeté</div>
                <div className="flex items-center gap-2 tabular-nums">{euros(forecast.projectedCostCents)}{forecast.budgetCents != null && <span className="text-muted">/ {euros(forecast.budgetCents)}</span>} {["cost", "both"].includes(forecast.risk) && <Badge tone="amber">Dépassement probable</Badge>}</div>
              </div>
            )}
          </div>
          <p className="mt-2 text-xs text-muted">Projection d&apos;après {forecast.basis === "tasks" ? "les tâches datées" : "le temps écoulé"} et les coûts enregistrés. Des achats faits en début de chantier peuvent gonfler le coût projeté.</p>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title={`Tâches (${d.tasks.length})`}>
            {d.tasks.length ? (
              <ul className="divide-y divide-line">
                {d.tasks.map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center gap-2 py-2">
                    <Badge tone={TASK_STATUS[t.status]?.tone}>{TASK_STATUS[t.status]?.label}</Badge>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm">{t.title}</div>
                      <div className="text-xs text-muted">
                        {datesFr(t.startDate, t.dueDate)} · {t.assigneeIds.map((aid) => d.team.find((m) => m.workerId === aid)?.worker.firstName ?? workers.find((w) => w.id === aid)?.firstName).filter(Boolean).join(", ") || "non affectée"}
                        {t.blockedReason && <span className="text-danger"> · {t.blockedReason}</span>}
                      </div>
                    </div>
                    {can(ctx, "tasks.write") && !["validated", "cancelled"].includes(t.status) && (
                      <ActionForm action={setTaskStatusAction} hideSubmit className="flex gap-1">
                        <input type="hidden" name="taskId" value={t.id} />
                        {t.status !== "in_progress" && t.status !== "done" && (
                          <button name="status" value="in_progress" className="press rounded-md border border-line px-2 py-1 text-xs">
                            Démarrer
                          </button>
                        )}
                        {t.status !== "done" && (
                          <button name="status" value="done" className="press rounded-md border border-line px-2 py-1 text-xs">
                            Terminer
                          </button>
                        )}
                        {t.status === "done" && can(ctx, "tasks.validate") && (
                          <button name="status" value="validated" className="press rounded-md bg-ink px-2 py-1 text-xs text-white">
                            Valider
                          </button>
                        )}
                      </ActionForm>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>Aucune tâche.</Empty>
            )}
            {undated > 0 && ["owner", "admin", "site_manager"].includes(ctx.role) && can(ctx, "tasks.write") && (
              <ActionForm action={autoPlanAction} submit="Dater automatiquement" variant="secondary" className="mt-3 rounded-lg bg-soft p-3">
                <input type="hidden" name="siteId" value={s.id} />
                <p className="text-xs text-muted">{undated} tâche(s) sans date. BTP Pro les place à la suite selon les heures estimées, l&apos;équipe et les jours fériés. Les tâches déjà datées ne bougent pas.</p>
              </ActionForm>
            )}
            {can(ctx, "tasks.write") && (
              <details className="mt-3">
                <summary className="cursor-pointer text-sm text-accent">Ajouter une tâche</summary>
                <ActionForm action={createTaskAction} submit="Créer la tâche" className="mt-3 grid gap-3 sm:grid-cols-2">
                  <input type="hidden" name="siteId" value={s.id} />
                  <Field label="Titre" name="title" required className="sm:col-span-2" />
                  <Field label="Début" name="startDate" type="date" />
                  <Field label="Échéance" name="dueDate" type="date" />
                  <Field label="Heures estimées" name="estimatedHours" inputMode="decimal" />
                  <Select label="Priorité" name="priority" defaultValue="2" options={[{ value: "1", label: "Haute" }, { value: "2", label: "Normale" }, { value: "3", label: "Basse" }]} />
                  {workerOpts.length > 0 && <Select label="Affecter à" name="assigneeIds" multiple options={workerOpts} className="sm:col-span-2" />}
                </ActionForm>
              </details>
            )}
          </Card>

          <Card title="Journal : incidents, blocages, comptes rendus">
            {d.events.length ? (
              <ul className="divide-y divide-line">
                {d.events.map((e) => (
                  <li key={e.id} className="py-2">
                    <div className="flex items-center gap-2">
                      <Badge tone={e.kind === "blocker" || e.kind === "incident" ? (e.status === "open" ? "red" : "gray") : "blue"}>{EVENT_KIND[e.kind] ?? e.kind}</Badge>
                      <span className="text-sm font-medium">{e.title}</span>
                      <span className="ml-auto text-xs text-muted">{dateTimeFr(e.createdAt)}</span>
                    </div>
                    {e.body && <p className="mt-1 whitespace-pre-wrap text-sm text-ink-2">{e.body}</p>}
                    {e.source?.type && e.source.type !== "manual" && <p className="text-xs text-muted">Source : {e.source.type}{e.source.excerpt ? ` « ${e.source.excerpt} »` : ""}</p>}
                    {e.status === "open" && ["incident", "blocker"].includes(e.kind) && canWrite && (
                      <ActionForm action={resolveSiteEventAction} submit="Marquer résolu" variant="secondary">
                        <input type="hidden" name="eventId" value={e.id} />
                      </ActionForm>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>Rien de signalé.</Empty>
            )}
            <details className="mt-3">
              <summary className="cursor-pointer text-sm text-accent">Signaler / ajouter</summary>
              <ActionForm action={addSiteEventAction} submit="Ajouter" className="mt-3 grid gap-3 sm:grid-cols-2">
                <input type="hidden" name="siteId" value={s.id} />
                <Select label="Type" name="kind" options={Object.entries(EVENT_KIND).map(([value, label]) => ({ value, label }))} />
                <Select label="Gravité" name="severity" defaultValue="2" options={[{ value: "1", label: "Urgent" }, { value: "2", label: "Important" }, { value: "3", label: "Mineur" }]} />
                <Field label="Titre" name="title" required className="sm:col-span-2" />
                <TextArea label="Détails" name="body" className="sm:col-span-2" />
              </ActionForm>
            </details>
          </Card>

          {(d.quotes.length > 0 || d.invoices.length > 0 || d.expenses.length > 0) && (
            <Card title="Devis, factures et dépenses">
              {d.quotes.map((q) => (
                <Link key={q.id} href={`/quotes/${q.id}`} className="flex items-center gap-2 py-1 text-sm hover:underline">
                  <Badge tone={QUOTE_STATUS[q.status]?.tone}>{QUOTE_STATUS[q.status]?.label}</Badge> Devis {q.number} · {q.title} · {euros(q.totalHtCents)} HT
                </Link>
              ))}
              {d.invoices.map((i) => (
                <Link key={i.id} href={`/invoices/${i.id}`} className="flex items-center gap-2 py-1 text-sm hover:underline">
                  <Badge tone={invoiceStatus(i).tone}>{invoiceStatus(i).label}</Badge> {i.kind === "credit_note" ? "Avoir" : "Facture"} {i.number ?? "(brouillon)"} · {euros(i.totalTtcCents)} TTC
                </Link>
              ))}
              {d.expenses.map((e) => (
                <div key={e.id} className="flex items-center gap-2 py-1 text-sm">
                  <Badge>Dépense</Badge> {e.label} · {euros(e.amountHtCents)} HT · {dateFr(e.spentOn)}
                </div>
              ))}
            </Card>
          )}

          {schedule.length > 0 && (
            <Card title="Échéancier de paiement">
              <ul className="space-y-1.5 text-sm">
                {schedule.map((e) => (
                  <li key={e.id} className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2">
                      <Badge tone={e.invoiceId ? "green" : e.dueDate && e.dueDate < new Date().toISOString().slice(0, 10) ? "red" : "amber"}>{e.invoiceId ? "Facturée" : "À facturer"}</Badge>
                      {e.label}
                    </span>
                    <span className="tabular-nums text-muted">{e.amountCents != null ? euros(e.amountCents) : ""}{e.dueDate ? ` · ${dateFr(e.dueDate)}` : ""}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-muted">Préparé automatiquement à l&apos;acceptation du devis.</p>
            </Card>
          )}

          {canWrite && (
            <Card title={`Fiche de démarrage (${SITE_SETUP_QUESTIONS.filter((q) => s.setup[q.key]).length}/${SITE_SETUP_QUESTIONS.length})`}>
              <details>
                <summary className="cursor-pointer text-sm text-muted">Ce que l&apos;équipe doit savoir pour bien démarrer. Vous pouvez aussi répondre à l&apos;assistant.</summary>
                <ActionForm action={saveSiteSetupAction} className="mt-3 grid gap-3 sm:grid-cols-2">
                  <input type="hidden" name="siteId" value={id} />
                  {SITE_SETUP_QUESTIONS.map((q) => (
                    <TextArea key={q.key} label={q.label} name={q.key} rows={2} maxLength={2000} placeholder={q.hint} defaultValue={typeof s.setup[q.key] === "string" ? (s.setup[q.key] as string) : ""} />
                  ))}
                </ActionForm>
              </details>
            </Card>
          )}

          {can(ctx, "messaging.read") && (
            <Card title="Conversations du chantier">
              <div className="flex flex-wrap gap-2">
                {(ctx.role === "subcontractor" ? [["subcontractors", "Échanger avec l'équipe"]] : [["site", "Équipe"], ["subcontractors", "Sous-traitants"], ["client", "Client"]]).map(([kind, label]) => (
                  <ActionForm key={kind} action={openSiteChannelAction} submit={label} variant="secondary">
                    <input type="hidden" name="siteId" value={id} />
                    <input type="hidden" name="kind" value={kind} />
                  </ActionForm>
                ))}
              </div>
            </Card>
          )}

          {canDocs && (
            <Card title={`Documents et photos (${docs.length})`}>
              {folders.length > 0 && docs.length > 0 && (
                <p className="mb-3 flex flex-wrap gap-1.5 text-xs text-muted">
                  {folders
                    .map((f) => ({ f, n: docs.filter((x) => x.folderId === f.id).length }))
                    .filter((x) => x.n > 0)
                    .map(({ f, n }) => (
                      <span key={f.id} className="rounded-full border border-line px-2 py-0.5">
                        {f.name} · {n}
                      </span>
                    ))}
                </p>
              )}
              <DocumentList docs={docs} />
              {can(ctx, "documents.write") && (
                <details className="mt-4">
                  <summary className="cursor-pointer text-sm font-medium">Ajouter des fichiers ou des photos</summary>
                  <div className="mt-3 space-y-4">
                    <UploadForm siteId={id} folders={folders} canShare={ctx.role !== "subcontractor"} />
                    <NewFolderForm siteId={id} />
                  </div>
                </details>
              )}
            </Card>
          )}

          {d.history.length > 0 && (
            <Card title="Historique">
              <ul className="space-y-1 text-xs">
                {d.history.map((h) => (
                  <li key={h.id} className="flex gap-2">
                    <span className="text-muted">{dateTimeFr(h.createdAt)}</span>
                    <span>{h.action}</span>
                    {h.actor !== "user" && <Badge tone="blue">{h.actor === "ai" ? `IA${h.agent ? ` · ${h.agent}` : ""}` : "système"}</Badge>}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>

        <div className="space-y-4">
          <Card title="Informations">
            <dl className="space-y-2 text-sm">
              <div>
                <dt className="text-xs text-muted">Adresse</dt>
                <dd>
                  {[s.address, s.postalCode, s.city].filter(Boolean).join(", ") || "—"}
                  {mapsUrl && (
                    <a href={mapsUrl} target="_blank" rel="noopener noreferrer" className="ml-2 text-xs text-accent">
                      Itinéraire
                    </a>
                  )}
                  {s.address && s.latitude == null && <div className="text-xs text-warn">Adresse non géolocalisée (à vérifier)</div>}
                </dd>
              </div>
              {d.client && (
                <div>
                  <dt className="text-xs text-muted">Client</dt>
                  <dd>
                    {d.client.name}
                    {d.client.phone && <a href={`tel:${d.client.phone}`} className="block text-accent">{d.client.phone}</a>}
                  </dd>
                </div>
              )}
              {s.workType && (
                <div>
                  <dt className="text-xs text-muted">Travaux</dt>
                  <dd>{s.workType}</dd>
                </div>
              )}
              {s.instructions && (
                <div>
                  <dt className="text-xs text-muted">Consignes</dt>
                  <dd className="whitespace-pre-wrap">{s.instructions}</dd>
                </div>
              )}
            </dl>
            {canWrite && (
              <details className="mt-3">
                <summary className="cursor-pointer text-sm text-accent">Modifier</summary>
                <ActionForm action={updateSiteAction} className="mt-3 space-y-3">
                  <input type="hidden" name="id" value={s.id} />
                  <input type="hidden" name="version" value={s.version} />
                  <Field label="Nom" name="name" defaultValue={s.name} required />
                  <Select label="Statut" name="status" defaultValue={s.status} options={SITE_STATUSES.map((k) => ({ value: k, label: SITE_STATUS[k].label }))} />
                  <Field label="Avancement (%)" name="progress" type="number" min={0} max={100} defaultValue={s.progress} />
                  <Field label="Adresse" name="address" defaultValue={s.address ?? ""} />
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="Code postal" name="postalCode" defaultValue={s.postalCode ?? ""} />
                    <Field label="Ville" name="city" defaultValue={s.city ?? ""} />
                    <Field label="Début" name="startDate" type="date" defaultValue={s.startDate ?? ""} />
                    <Field label="Fin" name="endDate" type="date" defaultValue={s.endDate ?? ""} />
                  </div>
                  {can(ctx, "field.site.budget") && <Field label="Budget (€ HT)" name="budget" defaultValue={s.budgetCents != null ? String(s.budgetCents / 100) : ""} />}
                  <TextArea label="Consignes" name="instructions" defaultValue={s.instructions ?? ""} />
                  <TextArea label="Accès au chantier" name="accessInfo" defaultValue={s.accessInfo ?? ""} />
                </ActionForm>
              </details>
            )}
            {canWrite && (
              <details className="mt-2">
                <summary className="cursor-pointer text-sm text-accent">Décaler le chantier</summary>
                <ActionForm action={shiftSiteAction} submit="Décaler" className="mt-2">
                  <input type="hidden" name="id" value={s.id} />
                  <Field label="Nombre de jours (négatif pour avancer)" name="days" type="number" required />
                  <p className="mt-1 text-xs text-muted">Tâches ouvertes, rendez-vous à venir et affectations suivent automatiquement.</p>
                </ActionForm>
              </details>
            )}
          </Card>

          <Card title="Contrôle qualité" actions={<Link href={`/sites/${s.id}/quality`} className="text-xs text-accent hover:underline">Ouvrir</Link>}>
            {defects.suggested + defects.open + defects.fixed + defects.verified === 0 ? (
              <p className="text-sm text-muted">Aucun défaut signalé.</p>
            ) : (
              <p className="flex flex-wrap gap-1.5">
                {defects.suggested > 0 && <Badge tone="blue">{defects.suggested} à confirmer</Badge>}
                {defects.open > 0 && <Badge tone="red">{defects.open} à reprendre</Badge>}
                {defects.fixed > 0 && <Badge tone="amber">{defects.fixed} à vérifier</Badge>}
                {defects.verified > 0 && <Badge tone="green">{defects.verified} vérifié(s)</Badge>}
              </p>
            )}
          </Card>

          {canWrite && canDocs && can(ctx, "ai.use") && (
            <Card title="Avancement d'après les photos">
              {estimate?.status === "suggested" ? (
                <>
                  <p className="text-sm"><span className="font-semibold tabular-nums">{estimate.percent} %</span> <span className="text-muted">estimés le {dateFr(estimate.createdAt)}, contre {s.progress} % enregistrés</span></p>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-ink-2">{estimate.summary}</p>
                  <p className="mt-1 text-xs text-muted">Photos regardées : {estimate.documentIds.map((p, i) => <Link key={p} href={`/documents/${p}`} className="mr-1.5 text-accent hover:underline">{i + 1}</Link>)}</p>
                  <ActionForm key={estimate.id} action={decideEstimateAction} hideSubmit className="mt-3 space-y-2">
                    <input type="hidden" name="id" value={estimate.id} />
                    {can(ctx, "tasks.write") && estimate.doneTasks.length > 0 && (
                      <fieldset className="space-y-1.5">
                        <legend className="mb-1 text-xs font-medium text-ink-2">Tâches qui semblent finies : cochez celles qui le sont</legend>
                        {estimate.doneTasks.map((t) => (
                          <label key={t.taskId} className="flex items-start gap-2 text-sm">
                            <input type="checkbox" name="taskIds" value={t.taskId} className="mt-1" />
                            <span>{t.title} <span className="text-xs text-muted">{t.reason}</span></span>
                          </label>
                        ))}
                      </fieldset>
                    )}
                    <Field label="Avancement à enregistrer (%)" name="percent" type="number" min={0} max={100} required defaultValue={estimate.percent} />
                    <div className="flex flex-wrap gap-2">
                      <button name="decision" value="apply" className="press rounded-lg bg-ink px-3 py-1.5 text-sm font-medium text-white">Confirmer</button>
                      <button name="decision" value="dismiss" formNoValidate className="press rounded-lg border border-line px-3 py-1.5 text-sm">Écarter</button>
                    </div>
                  </ActionForm>
                </>
              ) : (
                <p className="text-sm text-muted">L&apos;IA regarde les photos des 30 derniers jours et propose un avancement. Rien ne change sans votre accord.</p>
              )}
              <ActionForm action={estimateProgressAction} submit={estimate?.status === "suggested" ? "Refaire l'estimation" : "Estimer"} variant="secondary">
                <input type="hidden" name="siteId" value={s.id} />
              </ActionForm>
            </Card>
          )}

          {ctx.role !== "subcontractor" && can(ctx, "quotes.read") && (
            <Card title="Étude du terrain" actions={can(ctx, "quotes.write") && <Link href={`/sites/land?siteId=${s.id}`} className="text-xs text-accent hover:underline">Nouvelle étude</Link>}>
              {lands.length ? <ul className="space-y-1 text-sm">{lands.map(({ s: l }) => <li key={l.id}><Link href={`/sites/land/${l.id}`} className="hover:underline">{l.address}</Link> <span className="text-xs text-muted">{dateFr(l.createdAt)}</span></li>)}</ul> : <p className="text-sm text-muted">Cadastre, urbanisme, risques et dénivelé du terrain.</p>}
            </Card>
          )}

          {staffDocs && (
            <Card title="Plans et 3D" actions={can(ctx, "documents.write") && <Link href={`/sites/drawings?siteId=${s.id}`} className="text-xs text-accent hover:underline">Nouveau plan</Link>}>
              {drawings.length ? <ul className="space-y-1 text-sm">{drawings.map((p) => <li key={p.id}><Link href={`/sites/drawings/${p.id}`} className="hover:underline">{p.name}</Link> <span className="text-xs text-muted">{p.rooms} pièce(s)</span> · <Link href={`/sites/drawings/${p.id}?vue=3d`} className="text-accent hover:underline">Voir en 3D</Link></li>)}</ul> : <p className="text-sm text-muted">Plan, vue 3D, réseaux et métré à partir des dimensions.</p>}
            </Card>
          )}

          {staffDocs && canWrite && (
            <Card title="Bureau d'études">
              {experts.length > 0 && (
                <ul className="mb-3 divide-y divide-line">
                  {experts.map((e) => (
                    <li key={e.id} className="py-2 text-sm">
                      <div className="flex flex-wrap items-center gap-2"><Badge tone={EXPERT_STATUS[e.status]?.tone}>{EXPERT_STATUS[e.status]?.label}</Badge><span className="font-medium">{EXPERT_KINDS[e.kind]}</span></div>
                      <p className="text-xs text-muted">{e.recipientName} · {dateFr(e.createdAt)}{e.openedAt ? ` · ouvert le ${dateFr(e.openedAt)}` : ""}</p>
                      {e.status !== "revoked" && (
                        <ActionForm action={expertStatusAction} hideSubmit className="flex flex-wrap gap-1">
                          <input type="hidden" name="id" value={e.id} />
                          {e.status === "prepared" && <button name="status" value="sent" className="press mt-1 rounded-md border border-line px-2 py-1 text-xs">Je l&apos;ai transmis</button>}
                          {e.status === "sent" && <button name="status" value="answered" className="press mt-1 rounded-md border border-line px-2 py-1 text-xs">Réponse reçue</button>}
                          <button name="status" value="revoked" className="press mt-1 rounded-md border border-line px-2 py-1 text-xs">Couper le lien</button>
                        </ActionForm>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <details>
                <summary className="cursor-pointer text-sm text-accent">Envoyer le dossier</summary>
                <ActionForm action={sendToExpertAction} submit="Envoyer" className="mt-3 space-y-2">
                  <input type="hidden" name="siteId" value={s.id} />
                  <Select label="Demande" name="kind" options={Object.entries(EXPERT_KINDS).map(([value, label]) => ({ value, label }))} />
                  <Field label="Destinataire" name="recipientName" required maxLength={200} placeholder="Bureau d'études Martin" />
                  <Field label="Email" name="recipientEmail" type="email" required maxLength={200} />
                  <TextArea label="Message" name="message" required maxLength={5000} rows={4} placeholder="Ouverture de 3 m dans un mur porteur : merci de dimensionner la poutre et les appuis." />
                  {docs.length > 0 && (
                    <fieldset className="max-h-48 min-w-0 space-y-1 overflow-y-auto rounded-md border border-line p-2">
                      <legend className="px-1 text-xs text-muted">Documents à joindre (30 maximum)</legend>
                      {docs.map((x) => <label key={x.id} className="flex items-center gap-2 text-sm"><input type="checkbox" name="documentIds" value={x.id} /><span className="truncate">{x.name}</span></label>)}
                    </fieldset>
                  )}
                  <p className="text-xs text-muted">Le destinataire reçoit un lien valable 30 jours, que vous pouvez couper. Il verra l&apos;adresse du chantier et seulement les documents cochés.</p>
                </ActionForm>
              </details>
            </Card>
          )}

          <Card title={`Équipe (${d.team.length})`}>
            {d.team.length ? (
              <ul className="space-y-1.5">
                {d.team.map((m) => (
                  <li key={m.id} className="flex items-center gap-2 text-sm">
                    <span className="flex-1">
                      {can(ctx, "team.read") ? <Link href={`/team/${m.workerId}`} className="hover:underline">{m.worker.firstName} {m.worker.lastName}</Link> : `${m.worker.firstName} ${m.worker.lastName}`}
                      <span className="text-xs text-muted"> {m.role ?? m.worker.trade ?? ""}</span>
                    </span>
                    {canWrite && (
                      <ActionForm action={unassignWorkerAction} hideSubmit>
                        <input type="hidden" name="siteId" value={s.id} />
                        <input type="hidden" name="workerId" value={m.workerId} />
                        <button className="text-xs text-muted hover:text-danger" aria-label="Retirer">
                          Retirer
                        </button>
                      </ActionForm>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>Personne n&apos;est affecté.</Empty>
            )}
            {canWrite && workerOpts.length > 0 && (
              <details className="mt-3">
                <summary className="cursor-pointer text-sm text-accent">Affecter</summary>
                <ActionForm action={assignWorkersAction} submit="Affecter" className="mt-2 space-y-2">
                  <input type="hidden" name="siteId" value={s.id} />
                  <Select label="Intervenants" name="workerIds" multiple options={workerOpts} />
                  <Field label="Rôle" name="role" placeholder="chef, ouvrier…" />
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="Du" name="startDate" type="date" defaultValue={s.startDate ?? ""} />
                    <Field label="Au" name="endDate" type="date" defaultValue={s.endDate ?? ""} />
                  </div>
                </ActionForm>
              </details>
            )}
          </Card>

          {(d.appointments.length > 0 || can(ctx, "tasks.write")) && (
            <Card title="Rendez-vous">
              {d.appointments.map((a) => (
                <div key={a.id} className="text-sm">
                  {dateTimeFr(a.startsAt)} · {a.title}
                </div>
              ))}
              {d.appointments.length === 0 && <p className="text-sm text-muted">Aucun rendez-vous.</p>}
              {can(ctx, "tasks.write") && (
                <Link href={`/planning/calendar?site=${s.id}#nouveau`} className="mt-2 inline-block text-sm text-accent hover:underline">Planifier un rendez-vous</Link>
              )}
            </Card>
          )}

          {can(ctx, "sites.delete") && (
            <Card title="Zone sensible">
              <ActionForm action={deleteSiteAction} submit="Supprimer le chantier" variant="danger">
                <input type="hidden" name="id" value={s.id} />
                <p className="text-xs text-muted">Suppression restaurable. Refusée si des factures ont été émises.</p>
                <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" required /> Je confirme la suppression</label>
              </ActionForm>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
