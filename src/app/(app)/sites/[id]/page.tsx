import { redirect } from "next/navigation";
import Link from "@/components/link";
import { requireCtx } from "@/server/auth/session";
import { orNotFound } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { clientUpdate } from "@/server/services/auto-send";
import { sendClientUpdateAction, setClientUpdatesAction } from "@/app/_actions/automations";
import { canCapture } from "@/server/services/captures";
import { canPassport } from "@/server/services/passport";
import { canTwin, zoneChoices } from "@/server/services/twin";
import { passportForSiteAction } from "@/app/_actions/twin";
import { canDispute } from "@/server/services/disputes";
import { canRisks } from "@/server/services/risks";
import { canSource } from "@/server/services/sourcing";
import { getSite360 } from "@/server/services/sites";
import { siteProfitability } from "@/server/services/finance";
import { siteSchedule } from "@/server/services/flows";
import { siteForecasts } from "@/server/services/forecast";
import { findingCounts } from "@/server/services/findings";
import { defectCounts } from "@/server/services/quality";
import { latestEstimate } from "@/server/services/progress";
import { listLandStudies } from "@/server/services/land";
import { listDrawings } from "@/server/services/drawings";
import { listExpertRequests } from "@/server/services/experts";
import { autoPlanAction, decideEstimateAction, estimateProgressAction, expertStatusAction, sendToExpertAction } from "@/app/_actions/trades";
import { Legend, Measure, PALETTE, Progress, Timeline, siteColor } from "@/components/charts";
import { listWorkers } from "@/server/services/workers";
import { listDocuments, listFolders } from "@/server/services/documents";
import { DocumentList, NewFolderForm, UploadForm } from "@/components/documents";
import { openSiteChannelAction } from "@/app/_actions/messaging";
import { saveSiteSetupAction } from "@/app/_actions/onboarding";
import { SITE_SETUP_QUESTIONS } from "@/server/services/onboarding";
import { ActionForm } from "@/components/action-form";
import { Check, PickList } from "@/components/check";
import { SiteConnect } from "@/components/site-connect";
import { canConnect, listConnected, siteMeasures } from "@/server/services/connect";
import { SiteMap } from "@/components/site-map";
import { SiteSupplies } from "@/components/site-supplies";
import { agencyChoices } from "@/server/services/agencies";
import { LinkButton, Avatar, Badge, Card, Empty, Field, IconTile, KeyPoints, PageHeader, Select, Stat, TextArea, type KeyPoint } from "@/components/ui";
import { Box, Camera, Clock, HardHat, Target, Wallet, ClipboardCheck, ClipboardList, FileText, FolderOpen, History, Info, ListChecks, MapPinned, MessageSquare, NotebookPen, Ruler, UsersRound, CalendarDays, ShieldCheck, Wrench, FolderCheck, Recycle, ShieldAlert, Scale, Gavel, Building2, ScanEye, Send } from "lucide-react";
import { WEEKDAYS } from "@/lib/auto-send";
import { EXPERT_KINDS, EXPERT_STATUS, HISTORY_LABEL, quoteStatus, SITE_STATUS, TASK_STATUS, dateFr, datesFr, dateTimeFr, euros, invoiceStatus } from "@/lib/format";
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

/** Une ligne de « Outils du chantier » : l'état en gras, l'action à droite, le détail seulement s'il existe. */
function Tool({ icon, title, action, children }: { icon: React.ReactNode; title: string; action?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <li className="py-3 first:pt-0 last:pb-0">
      <div className="flex items-center gap-2.5">
        <IconTile>{icon}</IconTile>
        <h3 className="min-w-0 flex-1 text-sm font-semibold tracking-normal">{title}</h3>
        {action}
      </div>
      {children && <div className="mt-1.5 sm:pl-[42px]">{children}</div>}
    </li>
  );
}
const Amount = ({ value, unit }: { value: string; unit: string }) => <span className="shrink-0 text-right tabular-nums sm:w-32"><span className="font-semibold">{value}</span> <span className="text-xs text-muted">{unit}</span></span>;
const toolLink = "shrink-0 text-sm font-medium text-accent hover:underline";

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
  const update = canWrite && s.clientId ? await clientUpdate(ctx, id).catch(() => null) : null;
  const [forecast] = await siteForecasts(ctx, id);
  const defects = await defectCounts(ctx, id);
  const control = await findingCounts(ctx, id);
  const estimate = canWrite ? await latestEstimate(ctx, id) : null;
  const lands = can(ctx, "quotes.read") ? await listLandStudies(ctx, id) : [];
  const staffDocs = ctx.role !== "subcontractor" && can(ctx, "documents.read");
  const [drawings, experts] = staffDocs ? await Promise.all([listDrawings(ctx, id), listExpertRequests(ctx, id)]) : [[], []];
  const connects = canConnect(ctx);
  const [connected, measures] = await Promise.all([connects && can(ctx, "devices.read") ? listConnected(ctx, { siteId: id }).catch(() => []) : [], connects && can(ctx, "documents.read") ? siteMeasures(ctx, id) : []]);
  const undated = d.tasks.filter((t) => !t.startDate && !t.dueDate && !["done", "validated", "cancelled"].includes(t.status)).length;
  const canDocs = can(ctx, "documents.read");
  const [docs, folders] = canDocs ? await Promise.all([listDocuments(ctx, { siteId: id }), listFolders(ctx, id)]) : [[], []];
  const workerOpts = workers.map((w) => ({ value: w.id, label: `${w.firstName} ${w.lastName}`.trim() + (w.trade ? ` · ${w.trade}` : "") }));

  const zoneOpts = canTwin(ctx) ? (await zoneChoices(ctx, [id])).map((z) => ({ value: z.id, label: z.name })) : [];
  const agencies = canWrite ? await agencyChoices(ctx) : [];
  const managerWorker = [...d.team.map((m) => m.worker), ...workers].find((w) => w.id === s.managerEmployeeId);
  const manager = managerWorker ? `${managerWorker.firstName} ${managerWorker.lastName}`.trim() : null;

  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
  const isOpen = (t: { status: string }) => !["done", "validated", "cancelled"].includes(t.status);
  const lateTasks = d.tasks.filter((t) => isOpen(t) && t.dueDate && t.dueDate < today);
  const datedTasks = d.tasks.filter((t) => t.status !== "cancelled" && (t.startDate || t.dueDate)).sort((a, b) => (a.startDate ?? a.dueDate!).localeCompare(b.startDate ?? b.dueDate!)).slice(0, 12).map((t) => {
    const done = ["done", "validated"].includes(t.status);
    const late = isOpen(t) && !!t.dueDate && t.dueDate < today;
    return { id: t.id, name: t.title, start: t.startDate, end: t.dueDate, progress: done ? 100 : 0, late, note: late ? "En retard" : TASK_STATUS[t.status]?.label };
  });
  const costs = profit?.actual.totalCostCents ?? 0;
  const costParts = profit ? [{ label: "Main-d'œuvre", value: profit.actual.laborCents, color: PALETTE.revenue }, { label: "Achats et dépenses", value: profit.actual.expensesCents, color: PALETTE.expenses }] : [];
  const hasQuote = profit?.planned.marginRate != null;
  // Une phrase de prévision par risque : ce qui va bien n'a pas besoin d'une ligne.
  const points: KeyPoint[] = [
    ...d.alerts.map((a) => ({ tone: a.severity === 1 ? ("red" as const) : ("amber" as const), title: a.title, detail: a.body })),
    ...(lateTasks.length ? [{ tone: "red" as const, title: lateTasks.length === 1 ? "1 tâche en retard" : `${lateTasks.length} tâches en retard`, detail: lateTasks.slice(0, 3).map((t) => t.title).join(", ") + (lateTasks.length > 3 ? "…" : "") }] : []),
    ...(forecast?.projectedEnd && ["late", "both"].includes(forecast.risk) ? [{ tone: "amber" as const, title: `Fin projetée le ${dateFr(forecast.projectedEnd)}`, detail: `${forecast.lateDays} jours ouvrés de retard au rythme actuel : ${forecast.progress} % fait, ${forecast.expectedProgress} % attendu aujourd'hui.` }] : []),
    ...(forecast?.projectedCostCents != null && ["cost", "both"].includes(forecast.risk) ? [{ tone: "amber" as const, title: "Dépassement de budget probable", detail: `Coût final projeté ${euros(forecast.projectedCostCents)}${forecast.budgetCents != null ? ` pour ${euros(forecast.budgetCents)} prévus` : ""}. Des achats faits en début de chantier peuvent gonfler ce chiffre.` }] : []),
    ...(profit?.missing.length ? [{ tone: "amber" as const, title: "Chiffres incomplets", detail: profit.missing.join(" ; ") }] : []),
  ];
  if (!points.length && forecast?.projectedEnd) points.push({ tone: "green", title: "Dans les temps", detail: `Fin projetée le ${dateFr(forecast.projectedEnd)}.` });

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
        stats={<>
        <Stat label="Avancement" icon={<HardHat size={17} />} value={`${s.progress} %`} visual={<Progress value={s.progress} color={siteColor(s)} className="w-20" />} hint={`${d.tasks.filter((t) => ["done", "validated"].includes(t.status)).length}/${d.tasks.length} tâches terminées`} />
        <Stat label="Heures pointées" icon={<Clock size={17} />} value={`${Math.round(d.hours.minutes / 60)} h`} hint={d.hours.costCents != null ? `Coût ${euros(d.hours.costCents)}` : undefined} />
        {profit && hasQuote ? (
          <>
            <Stat label="Marge prévue" icon={<Target size={17} />} value={euros(profit.planned.marginCents)} hint={`${Math.round(profit.planned.marginRate! * 100)} % du devis`} />
            <Stat label="Marge réelle" icon={<Wallet size={17} />} value={euros(profit.actual.marginCents)} hint={`Coûts ${euros(profit.actual.totalCostCents)}${s.budgetCents ? ` / budget ${euros(s.budgetCents)}` : ""}`} tone={profit.actual.marginCents < 0 ? "danger" : profit.actual.marginRate != null ? "ok" : undefined} />
          </>
        ) : (
          <>
            {profit && <Stat label="Coûts engagés" icon={<Wallet size={17} />} value={euros(profit.actual.totalCostCents)} hint={s.budgetCents ? `sur un budget de ${euros(s.budgetCents)}` : "pas de budget fixé"} />}
            <Stat label="Équipe" icon={<UsersRound size={17} />} value={d.team.length} hint={d.team.map((m) => m.worker.firstName).join(", ") || "personne d'affecté"} />
          </>
        )}
        </>}
      />

      <KeyPoints points={points} className="mb-4" />

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          {(datedTasks.length > 1 || profit) && (
            <Card title="Où en est le chantier" icon={null}>
              <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
                <div>
                  <div className="mb-2 flex items-baseline justify-between text-sm"><span className="font-semibold">Travaux</span><span className="tabular-nums text-ink-2">{s.progress} % faits</span></div>
                  <Measure label={`${s.progress} % faits${forecast ? `, ${forecast.expectedProgress} % attendus aujourd'hui` : ""}`} max={100} parts={[{ label: "Fait", value: s.progress, color: siteColor(s) }]} mark={forecast?.expectedProgress} markLabel={forecast ? `attendu : ${forecast.expectedProgress} %` : undefined} />
                </div>
                {profit && costs > 0 && (
                  <div>
                    <div className="mb-2 flex items-baseline justify-between text-sm"><span className="font-semibold">Coûts</span><span className="tabular-nums text-ink-2">{euros(costs)}</span></div>
                    <Measure label={costParts.map((c) => `${c.label} ${euros(c.value)}`).join(", ")} max={Math.max(costs, s.budgetCents ?? 0)} parts={costParts} mark={s.budgetCents} markLabel={s.budgetCents ? `budget : ${euros(s.budgetCents)}` : undefined} />
                    <div className="mt-2.5"><Legend series={costParts} /></div>
                  </div>
                )}
              </div>
              {datedTasks.length > 1 && <div className="mt-6"><Timeline fit today={today} rows={datedTasks} /></div>}
            </Card>
          )}

          <Card title="Tâches" count={d.tasks.length} icon={<ListChecks size={17} />}>
            {d.tasks.length ? (
              <ul className="divide-y divide-line">
                {d.tasks.map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center gap-2 py-2.5">
                    <div className="min-w-0 flex-1 basis-56">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <Link href={`/planning/tasks/${t.id}`} className={isOpen(t) ? "font-semibold hover:underline" : "text-ink-2 hover:underline"}>{t.title}</Link>
                        <Badge tone={TASK_STATUS[t.status]?.tone}>{TASK_STATUS[t.status]?.label}</Badge>
                      </div>
                      <div className="mt-0.5 text-[13px] text-ink-2">
                        <span className={isOpen(t) && t.dueDate && t.dueDate < today ? "font-semibold text-danger" : undefined}>{datesFr(t.startDate, t.dueDate)}</span> · {t.assigneeIds.map((aid) => d.team.find((m) => m.workerId === aid)?.worker.firstName ?? workers.find((w) => w.id === aid)?.firstName).filter(Boolean).join(", ") || "non affectée"}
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
                          <button name="status" value="validated" className="press rounded-md bg-brand px-2 py-1 text-xs text-white">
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
            {undated > 0 && ["owner", "admin", "office", "site_manager"].includes(ctx.role) && can(ctx, "tasks.write") && (
              <ActionForm action={autoPlanAction} submit="Dater automatiquement" variant="secondary" className="mt-3 rounded-lg bg-soft p-3">
                <input type="hidden" name="siteId" value={s.id} />
                <p className="text-xs text-muted">{undated} tâche(s) sans date. BTP IA les place à la suite selon les heures estimées, l&apos;équipe et les jours fériés. Les tâches déjà datées ne bougent pas.</p>
              </ActionForm>
            )}
            {can(ctx, "tasks.write") && (
              <details className="mt-3">
                <summary className="cursor-pointer text-sm text-accent">Ajouter une tâche</summary>
                <ActionForm action={createTaskAction} submit="Créer la tâche" className="mt-3 grid gap-3 sm:grid-cols-2">
                  <input type="hidden" name="siteId" value={s.id} />
                  <Field label="Titre" name="title" required className="sm:col-span-2" />
                  {zoneOpts.length > 0 && <Select label="Zone" name="zoneId" options={[{ value: "", label: "Tout le chantier" }, ...zoneOpts]} className="sm:col-span-2" />}
                  <Field label="Début" name="startDate" type="date" />
                  <Field label="Échéance" name="dueDate" type="date" />
                  <Field label="Heures estimées" name="estimatedHours" inputMode="decimal" />
                  <Select label="Priorité" name="priority" defaultValue="2" options={[{ value: "1", label: "Haute" }, { value: "2", label: "Normale" }, { value: "3", label: "Basse" }]} />
                  <TextArea label="Description" name="description" rows={2} maxLength={10000} className="sm:col-span-2" />
                  {workerOpts.length > 0 && (
                    <>
                      <Select label="Responsable" name="leadWorkerId" options={[{ value: "", label: "Aucun" }, ...workerOpts]} />
                      <PickList label="Participants" name="assigneeIds" options={workerOpts} />
                    </>
                  )}
                  <div className="space-y-2 sm:col-span-2">
                    <Check name="requiresProof" label="Demander une photo ou un document avant de terminer" />
                    <Check name="requiresValidation" label="Faire valider par un responsable" />
                  </div>
                </ActionForm>
              </details>
            )}
          </Card>

          {(d.quotes.length > 0 || d.invoices.length > 0 || d.expenses.length > 0) && (
            <Card title="Devis, factures et dépenses" icon={<FileText size={17} />}>
              <div className="divide-y divide-line">
              {d.quotes.map((q) => (
                <Link key={q.id} href={`/quotes/${q.id}`} className="flex items-center gap-3 py-2 hover:bg-soft">
                  <span className="min-w-0 flex-1"><span className="font-semibold">{q.title}</span> <span className="block text-[13px] text-ink-2">Devis {q.number}</span></span>
                  <Badge tone={quoteStatus(q).tone}>{quoteStatus(q).label}</Badge>
                  <Amount value={euros(q.totalHtCents)} unit="HT" />
                </Link>
              ))}
              {d.invoices.map((i) => (
                <Link key={i.id} href={`/invoices/${i.id}`} className="flex items-center gap-3 py-2 hover:bg-soft">
                  <span className="min-w-0 flex-1 font-semibold">{i.kind === "credit_note" ? "Avoir" : "Facture"} {i.number ?? "(brouillon)"}</span>
                  <Badge tone={invoiceStatus(i).tone}>{invoiceStatus(i).label}</Badge>
                  <Amount value={euros(i.totalTtcCents)} unit="TTC" />
                </Link>
              ))}
              {d.expenses.map((e) => (
                <div key={e.id} className="flex items-center gap-3 py-2">
                  <span className="min-w-0 flex-1"><span className="font-semibold">{e.label}</span> <span className="block text-[13px] text-ink-2">Dépense du {dateFr(e.spentOn)}</span></span>
                  <Amount value={euros(e.amountHtCents)} unit="HT" />
                </div>
              ))}
              </div>
            </Card>
          )}

          {schedule.length > 0 && (
            <Card title="Échéancier de paiement" icon={<CalendarDays size={17} />}>
              <ul className="space-y-1.5 text-sm">
                {schedule.map((e) => (
                  <li key={e.id} className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2">
                      <Badge tone={e.invoiceId ? "green" : e.dueDate && e.dueDate < new Date().toISOString().slice(0, 10) ? "red" : "amber"}>{e.invoiceId ? "Facturée" : "À facturer"}</Badge>
                      {e.label}
                    </span>
                    <span className="text-right tabular-nums"><span className="font-semibold">{e.amountCents != null ? euros(e.amountCents) : ""}</span>{e.dueDate && <span className="block text-xs text-muted">{dateFr(e.dueDate)}</span>}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-muted">Préparé automatiquement à l&apos;acceptation du devis.</p>
            </Card>
          )}

          {ctx.role !== "subcontractor" && can(ctx, "stock.read") && (
            <SiteSupplies siteId={s.id} today={today} orders={d.purchaseOrders} equipment={d.equipment} used={d.used} canOrder={can(ctx, "purchasing.request")} />
          )}

          <SiteConnect siteId={s.id} devices={connected} measures={measures} canMeasure={connects && can(ctx, "documents.write")} />

          {/* Les blocs encore vides tiennent à deux par ligne ; un bloc rempli reprend toute la largeur. */}
          <div className="grid gap-4 sm:grid-flow-dense sm:grid-cols-2">
          <Card title="Journal" className={d.events.length ? "sm:col-span-2" : undefined} icon={<NotebookPen size={17} />}>
            {d.events.length ? (
              <ul className="divide-y divide-line">
                {d.events.map((e) => (
                  <li key={e.id} className="py-2">
                    <div className="flex items-center gap-2">
                      <Badge tone={e.kind === "blocker" || e.kind === "incident" ? (e.status === "open" ? "red" : "gray") : "blue"}>{EVENT_KIND[e.kind] ?? e.kind}</Badge>
                      <span className="font-semibold">{e.title}</span>
                      <span className="ml-auto text-xs text-muted">{dateTimeFr(e.createdAt)}</span>
                    </div>
                    {e.body && <p className="mt-1 whitespace-pre-wrap text-sm text-ink-2">{e.body}</p>}
                    {e.source?.type && e.source.type !== "manual" && <p className="text-xs text-muted">Source : {e.source.type}{e.source.excerpt ? ` « ${e.source.excerpt} »` : ""}</p>}
                    {e.status === "open" && ["incident", "blocker"].includes(e.kind) && canWrite && (
                      <ActionForm action={resolveSiteEventAction} submit="Marquer résolu" variant="secondary">
                        <input type="hidden" name="eventId" value={e.id} />
                        <details className="mt-2"><summary className="cursor-pointer text-sm text-accent">Noter la solution</summary><TextArea label="Elle sera gardée dans la mémoire de l'entreprise" name="solution" rows={2} maxLength={4000} /></details>
                      </ActionForm>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink-2">Aucun incident, blocage ou compte rendu.</p>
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
          {canWrite && (
            <Card title="Fiche de démarrage" icon={<ClipboardList size={17} />} actions={<span className="text-sm font-semibold tabular-nums">{SITE_SETUP_QUESTIONS.filter((q) => s.setup[q.key]).length} / {SITE_SETUP_QUESTIONS.length}</span>}>
              <details>
                <summary className="cursor-pointer text-sm font-medium text-accent">Remplir ce que l&apos;équipe doit savoir</summary>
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
            <Card title="Conversations" icon={<MessageSquare size={17} />}>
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
            <Card title="Documents et photos" className={docs.length ? "sm:col-span-2" : undefined} count={docs.length} icon={<FolderOpen size={17} />} actions={<LinkButton href={`/sites/${s.id}/photos`}>Toutes les photos</LinkButton>}>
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
              {docs.length > 0 ? <DocumentList docs={docs} /> : <p className="text-sm text-ink-2">Aucun document pour l&apos;instant.</p>}
              {can(ctx, "documents.write") && (
                <details className="mt-4">
                  <summary className="cursor-pointer text-sm font-medium text-accent">Ajouter des fichiers ou des photos</summary>
                  <div className="mt-3 space-y-4">
                    <UploadForm siteId={id} folders={folders} canShare={ctx.role !== "subcontractor"} />
                    <NewFolderForm siteId={id} />
                  </div>
                </details>
              )}
            </Card>
          )}
          </div>

          {d.history.length > 0 && (
            <Card title="Historique" count={d.history.length} icon={<History size={17} />}>
              <details>
                <summary className="cursor-pointer text-sm font-medium text-accent">Voir qui a fait quoi</summary>
                <ul className="mt-3 space-y-1.5 text-sm">
                  {d.history.map((h) => (
                    <li key={h.id} className="flex items-baseline gap-3">
                      <span className="shrink-0 text-xs tabular-nums text-muted">{dateTimeFr(h.createdAt)}</span>
                      <span>{HISTORY_LABEL[h.action] ?? "Modification"}{h.actor === "ai" ? " (IA)" : h.actor === "system" ? " (automatique)" : ""}</span>
                      {h.actor !== "user" && <Badge tone="blue">{h.actor === "ai" ? `IA${h.agent ? ` · ${h.agent}` : ""}` : "système"}</Badge>}
                    </li>
                  ))}
                </ul>
              </details>
            </Card>
          )}
        </div>

        <div className="space-y-4">
          <Card title="Informations" icon={<Info size={17} />}>
            {s.latitude != null && s.longitude != null && <SiteMap className="mb-3 h-60" points={[{ id: s.id, name: s.name, lat: s.latitude, lon: s.longitude, detail: s.address ?? undefined, tone: SITE_STATUS[s.status]?.tone }]} />}
            <dl className="space-y-2.5 text-sm [&_dd]:font-medium">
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
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <dt className="text-xs text-muted">Dates prévues</dt>
                  <dd>{datesFr(s.startDate, s.endDate)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">Dates réelles</dt>
                  <dd>{s.actualStartDate ? s.actualEndDate ? datesFr(s.actualStartDate, s.actualEndDate) : `depuis le ${dateFr(s.actualStartDate)}` : "pas commencé"}</dd>
                </div>
              </div>
              {manager && (
                <div>
                  <dt className="text-xs text-muted">Responsable</dt>
                  <dd>{manager}</dd>
                </div>
              )}
              {s.agencyName && (
                <div>
                  <dt className="text-xs text-muted">Établissement</dt>
                  <dd>{s.agencyName}</dd>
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
                  <dd className="whitespace-pre-wrap !font-normal">{s.instructions}</dd>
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
                    <Field label="Début prévu" name="startDate" type="date" defaultValue={s.startDate ?? ""} />
                    <Field label="Fin prévue" name="endDate" type="date" defaultValue={s.endDate ?? ""} />
                    <Field label="Début réel" name="actualStartDate" type="date" defaultValue={s.actualStartDate ?? ""} />
                    <Field label="Fin réelle" name="actualEndDate" type="date" defaultValue={s.actualEndDate ?? ""} />
                  </div>
                  <Field label="Type de travaux" name="workType" defaultValue={s.workType ?? ""} />
                  {workerOpts.length > 0 && <Select label="Responsable du chantier" name="managerEmployeeId" defaultValue={s.managerEmployeeId ?? ""} options={[{ value: "", label: "Aucun" }, ...workerOpts]} />}
                  {agencies.length > 0 && <Select label="Établissement" name="agencyId" defaultValue={s.agencyId ?? ""} options={[{ value: "", label: "Aucun" }, ...agencies.map((a) => ({ value: a.id, label: a.name }))]} />}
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

          <Card title="Équipe" count={d.team.length} icon={<UsersRound size={17} />}>
            {d.team.length ? (
              <ul className="space-y-1.5">
                {d.team.map((m) => (
                  <li key={m.id} className="flex items-center gap-2.5 text-sm [&_form>div]:mt-0">
                    <Avatar name={`${m.worker.firstName} ${m.worker.lastName}`} />
                    <span className="flex-1 font-semibold">
                      {can(ctx, "team.read") ? <Link href={`/team/${m.workerId}`} className="hover:underline">{m.worker.firstName} {m.worker.lastName}</Link> : `${m.worker.firstName} ${m.worker.lastName}`}
                      <span className="block text-xs font-normal text-ink-2">{m.role ?? m.worker.trade ?? ""}</span>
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
              <p className="text-sm font-semibold text-warn">Personne n&apos;est affecté.</p>
            )}
            {canWrite && workerOpts.length > 0 && (
              <details className="mt-3">
                <summary className="cursor-pointer text-sm text-accent">Affecter</summary>
                <ActionForm action={assignWorkersAction} submit="Affecter" className="mt-2 space-y-2">
                  <input type="hidden" name="siteId" value={s.id} />
                  <PickList label="Intervenants" name="workerIds" options={workerOpts} />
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
            <Card title="Rendez-vous" icon={<CalendarDays size={17} />}>
              {d.appointments.map((a) => (
                <div key={a.id} className="text-sm">
                  <span className="font-semibold">{dateTimeFr(a.startsAt)}</span> {a.title}
                </div>
              ))}
              {d.appointments.length === 0 && <p className="text-sm text-ink-2">Aucun rendez-vous.</p>}
              {can(ctx, "tasks.write") && (
                <Link href={`/planning/calendar?site=${s.id}#nouveau`} className="mt-2 inline-block text-sm text-accent hover:underline">Planifier un rendez-vous</Link>
              )}
            </Card>
          )}

          <Card title="Outils du chantier" icon={<Wrench size={17} />}>
            <ul className="divide-y divide-line">
          {ctx.role !== "subcontractor" && (
            <Tool icon={<FileText size={17} />} title="Rapport de chantier">
              <form action={`/api/sites/${s.id}/report`} target="_blank" className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Du" name="du" type="date" defaultValue={new Date(Date.parse(today) - 6 * 86_400_000).toISOString().slice(0, 10)} />
                  <Field label="Au" name="au" type="date" defaultValue={today} />
                </div>
                <Select label="Pour" name="pour" options={[{ value: "equipe", label: "L'entreprise (complet)" }, { value: "client", label: "Le client (travaux et photos partagées)" }]} />
                <button className="press rounded-lg border border-line-2 bg-paper px-3.5 py-2 text-sm font-medium hover:bg-soft">Créer le PDF</button>
              </form>
            </Tool>
          )}
          {update && (
            <Tool icon={<Send size={17} />} title="Point au client" action={update.last && <span className="text-xs text-muted">Envoyé le {dateFr(update.last)}</span>}>
              {update.company.on && (
                <p className="text-[13px] text-ink-2">{!update.on ? "Arrêté pour ce chantier." : !update.email ? "Rien ne part : ce client n'a pas d'adresse email." : !["in_progress", "delayed"].includes(s.status) ? "Partira chaque semaine quand le chantier aura commencé." : update.news ? `Part tout seul le ${WEEKDAYS[update.company.day - 1]} à partir de ${update.company.hour} h.` : "Rien de nouveau depuis le dernier point : il ne partira pas."}</p>
              )}
              <details className="mt-1 text-[13px]">
                <summary className="cursor-pointer text-accent">Lire et envoyer</summary>
                <p className="my-2 whitespace-pre-wrap break-words rounded-lg bg-soft p-3">{update.text}</p>
                {update.email ? <ActionForm action={sendClientUpdateAction} submit="Envoyer maintenant" variant="secondary"><input type="hidden" name="id" value={s.id} /></ActionForm> : <p className="text-warn">Ajoutez une adresse email à la fiche du client.</p>}
              </details>
              {update.company.on && (
                <ActionForm action={setClientUpdatesAction} submit={update.on ? "Ne plus l'envoyer pour ce chantier" : "Reprendre l'envoi chaque semaine"} variant="secondary" className="mt-2">
                  <input type="hidden" name="id" value={s.id} /><input type="hidden" name="on" value={update.on ? "0" : "1"} />
                </ActionForm>
              )}
            </Tool>
          )}
          {control && (
            <Tool icon={<ShieldCheck size={17} />} title="Contrôle du chantier" action={<Link href={`/sites/${s.id}/controle`} className={toolLink}>Ouvrir</Link>}>
              {control.incoherences + control.extra === 0 ? <p className="text-[13px] text-ink-2">Rien à signaler</p> : (
                <p className="flex flex-wrap gap-1.5">
                  {control.certain > 0 && <Badge tone="red">{control.certain} incohérence(s)</Badge>}
                  {control.incoherences > control.certain && <Badge tone="amber">{control.incoherences - control.certain} à vérifier</Badge>}
                  {control.extra > 0 && <Badge tone="blue">{control.extra} hors devis ?</Badge>}
                </p>
              )}
            </Tool>
          )}
          {canTwin(ctx) && <Tool icon={<Box size={17} />} title="Jumeau du chantier" action={<Link href={`/sites/${s.id}/jumeau`} className={toolLink}>Ouvrir</Link>}><p className="text-[13px] text-ink-2">{zoneOpts.length ? `${zoneOpts.length} zone${zoneOpts.length > 1 ? "s" : ""} suivie${zoneOpts.length > 1 ? "s" : ""}` : "Le plan, pièce par pièce, avec ce qui s'y passe"}</p></Tool>}
          {canCapture(ctx) && <Tool icon={<ScanEye size={17} />} title="Montrer et dire" action={<Link href={`/capture?site=${s.id}`} className={toolLink}>Ouvrir</Link>} />}
          {canPassport(ctx) && (s.buildingId ? <Tool icon={<Building2 size={17} />} title="Passeport du bâtiment" action={<Link href={`/passeports/${s.buildingId}`} className={toolLink}>Ouvrir</Link>} />
            : can(ctx, "sites.write") && <Tool icon={<Building2 size={17} />} title="Passeport du bâtiment"><ActionForm action={passportForSiteAction} submit="Créer le passeport" variant="secondary"><input type="hidden" name="siteId" value={s.id} /></ActionForm></Tool>)}
          <Tool icon={<ClipboardCheck size={17} />} title="Contrôle qualité" action={<Link href={`/sites/${s.id}/quality`} className={toolLink}>Ouvrir</Link>}>
            {defects.suggested + defects.open + defects.fixed + defects.verified === 0 ? (
              <p className="text-[13px] text-ink-2">Aucun défaut signalé</p>
            ) : (
              <p className="flex flex-wrap gap-1.5">
                {defects.suggested > 0 && <Badge tone="blue">{defects.suggested} à confirmer</Badge>}
                {defects.open > 0 && <Badge tone="red">{defects.open} à reprendre</Badge>}
                {defects.fixed > 0 && <Badge tone="amber">{defects.fixed} à vérifier</Badge>}
                {defects.verified > 0 && <Badge tone="green">{defects.verified} vérifié(s)</Badge>}
              </p>
            )}
          </Tool>

          {canDocs && ctx.role !== "subcontractor" && <Tool icon={<FolderCheck size={17} />} title="Dossier de fin de chantier" action={<Link href={`/sites/${s.id}/cloture`} className={toolLink}>Ouvrir</Link>} />}
          {can(ctx, "stock.read") && ctx.role !== "subcontractor" && <Tool icon={<Recycle size={17} />} title="Matériaux et déchets" action={<Link href={`/materiaux?site=${s.id}`} className={toolLink}>Ouvrir</Link>} />}
          {canRisks(ctx) && <Tool icon={<ShieldAlert size={17} />} title="Risques à venir" action={<Link href={`/a-surveiller?vue=risques&site=${s.id}`} className={toolLink}>Ouvrir</Link>} />}
          {canSource(ctx) && <Tool icon={<Scale size={17} />} title="Comparer les fournisseurs" action={<Link href={`/purchases/comparer?site=${s.id}`} className={toolLink}>Ouvrir</Link>} />}
          {canDispute(ctx) && <Tool icon={<Gavel size={17} />} title="Litiges et preuves" action={<Link href={`/litiges?site=${s.id}`} className={toolLink}>Ouvrir</Link>} />}

          {canWrite && canDocs && can(ctx, "ai.use") && (
            <Tool icon={<Camera size={17} />} title="Avancement d'après les photos">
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
                      <button name="decision" value="apply" className="press rounded-lg bg-brand px-3 py-1.5 text-sm font-medium text-white">Confirmer</button>
                      <button name="decision" value="dismiss" formNoValidate className="press rounded-lg border border-line px-3 py-1.5 text-sm">Écarter</button>
                    </div>
                  </ActionForm>
                </>
              ) : (
                <p className="text-[13px] text-ink-2">L&apos;IA propose un avancement, vous confirmez.</p>
              )}
              <ActionForm action={estimateProgressAction} submit={estimate?.status === "suggested" ? "Refaire l'estimation" : "Estimer"} variant="secondary">
                <input type="hidden" name="siteId" value={s.id} />
              </ActionForm>
            </Tool>
          )}

          {ctx.role !== "subcontractor" && can(ctx, "quotes.read") && (
            <Tool icon={<MapPinned size={17} />} title="Étude du terrain" action={can(ctx, "quotes.write") && <Link href={`/sites/land?siteId=${s.id}`} className={toolLink}>Nouvelle étude</Link>}>
              {lands.length ? <ul className="space-y-1 text-sm">{lands.map(({ s: l }) => <li key={l.id}><Link href={`/sites/land/${l.id}`} className="hover:underline">{l.address}</Link> <span className="text-xs text-muted">{dateFr(l.createdAt)}</span></li>)}</ul> : <p className="text-[13px] text-ink-2">Cadastre, urbanisme, risques, dénivelé</p>}
            </Tool>
          )}

          {staffDocs && (
            <Tool icon={<Box size={17} />} title="Plans et 3D" action={can(ctx, "documents.write") && <Link href={`/sites/drawings?siteId=${s.id}`} className={toolLink}>Nouveau plan</Link>}>
              {drawings.length ? <ul className="space-y-1 text-sm">{drawings.map((p) => <li key={p.id}><Link href={`/sites/drawings/${p.id}`} className="hover:underline">{p.name}</Link> <span className="text-xs text-muted">{p.rooms} pièce(s)</span> · <Link href={`/sites/drawings/${p.id}?vue=3d`} className="text-accent hover:underline">Voir en 3D</Link></li>)}</ul> : <p className="text-[13px] text-ink-2">Aucun plan pour ce chantier</p>}
            </Tool>
          )}

          {staffDocs && canWrite && (
            <Tool icon={<Ruler size={17} />} title="Bureau d'études">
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
            </Tool>
          )}
            </ul>
          </Card>

          {can(ctx, "sites.delete") && (
            <details className="px-1 text-sm">
              <summary className="cursor-pointer text-muted">Supprimer ce chantier</summary>
              <ActionForm action={deleteSiteAction} submit="Supprimer le chantier" variant="danger">
                <input type="hidden" name="id" value={s.id} />
                <p className="text-xs text-muted">Suppression restaurable. Refusée si des factures ont été émises.</p>
                <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" required /> Je confirme la suppression</label>
              </ActionForm>
            </details>
          )}
        </div>
      </div>
    </>
  );
}
