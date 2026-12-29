import { redirect } from "next/navigation";
import Link from "@/components/link";
import { requireCtx } from "@/server/auth/session";
import { orNotFound } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { PLAN_MIMES, listDefects, siteZonesView } from "@/server/services/quality";
import { listDocuments, listFolders } from "@/server/services/documents";
import { PlanMap } from "@/components/plan-map";
import { getSite360 } from "@/server/services/sites";
import { listWorkers } from "@/server/services/workers";
import { ActionForm } from "@/components/action-form";
import { ComparisonList, ReferenceForm, ZoneList } from "@/components/photo-compare";
import { Tabs } from "@/components/tabs";
import { Badge, Card, Empty, Field, LinkButton, PageHeader, Select, TextArea } from "@/components/ui";
import { decideDefectAction, reportDefectAction } from "@/app/_actions/followup";
import { autoInspectAction, planRepairAction } from "@/app/_actions/trades";
import { CONFIDENCE, DEFECT_KINDS, type Confidence, type DefectKind } from "@/lib/quality";
import { DEFECT_SEVERITY, DEFECT_STATUS, dateFr } from "@/lib/format";

export const maxDuration = 300;
export const metadata = { title: "Contrôle qualité" };

export default async function QualityPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ photo?: string; tab?: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  const { id } = await params;
  const { photo, tab: asked } = await searchParams;
  const { site } = await orNotFound(getSite360(ctx, id));
  const manage = can(ctx, "sites.write");
  const [defects, photos, workers] = await Promise.all([
    listDefects(ctx, { siteId: id }),
    can(ctx, "documents.read") ? listDocuments(ctx, { siteId: id, kind: "photo", limit: 100 }) : Promise.resolve([]),
    manage && can(ctx, "team.read") ? listWorkers(ctx, { activeOnly: true }) : Promise.resolve([]),
  ]);
  const canDocs = can(ctx, "documents.read");
  const tab = canDocs && ["endroits", "demande"].includes(asked ?? "") ? asked! : "defauts";
  const zones = canDocs ? await siteZonesView(ctx, id) : null;
  const [files, folders] = canDocs ? await Promise.all([listDocuments(ctx, { siteId: id, limit: 500 }), listFolders(ctx, id)]) : [[], []];
  const planFolder = folders.find((f) => f.name === "Plans")?.id;
  const plans = files.filter((d) => PLAN_MIMES.includes(d.mimeType) && (d.kind === "plan" || (planFolder && d.folderId === planFolder))).map((d) => ({ id: d.id, name: d.name, pdf: d.mimeType === "application/pdf" }));
  const team = [{ value: "", label: "— Plus tard —" }, ...workers.map((w) => ({ value: w.id, label: `${w.firstName} ${w.lastName}`.trim() }))];
  const button = "press rounded-md border border-line px-2.5 py-1 text-xs";
  return (
    <>
      <PageHeader title="Contrôle qualité" subtitle={site.name} actions={<LinkButton href={`/sites/${id}`}>Retour au chantier</LinkButton>} />
      {canDocs && <Tabs label="Contrôle qualité" current={tab} items={[
        { key: "defauts", href: `/sites/${id}/quality`, label: "Défauts et réserves", count: defects.length },
        { key: "endroits", href: `/sites/${id}/quality?tab=endroits`, label: "Suivi par endroit", count: zones?.zones.length },
        { key: "demande", href: `/sites/${id}/quality?tab=demande`, label: "Comparer à la demande" },
      ]} />}
      {tab === "endroits" && zones && (
        <>
          <ZoneList view={zones} siteId={id} can={{ write: can(ctx, "documents.write"), manage }} />
          {ctx.role !== "subcontractor" && <Card title="Comparaisons dans le temps" className="mt-4"><ComparisonList rows={zones.comparisons.filter((c) => c.kind === "time")} manage={manage} /></Card>}
        </>
      )}
      {tab === "demande" && zones && (
        <div className="grid items-start gap-4 lg:grid-cols-[1fr_340px]">
          <Card title="Photos et demandes comparées"><ComparisonList rows={zones.comparisons.filter((c) => c.kind === "reference")} manage={manage} /></Card>
          {can(ctx, "documents.write") && <Card title="Nouvelle comparaison"><ReferenceForm siteId={id} initial={photo} photos={photos.map((p) => ({ value: p.id, label: `${p.name} · ${dateFr(p.createdAt)}` }))} documents={files.filter((d) => ["application/pdf", "image/jpeg", "image/png"].includes(d.mimeType) && d.kind !== "photo" && !["invoice_pdf", "quote_pdf"].includes(d.kind)).map((d) => ({ value: d.id, label: d.name }))} /></Card>}
        </div>
      )}
      {tab === "defauts" && canDocs && (
        <Card title="Défauts sur le plan" className="mb-4">
          {plans.length ? (
            <PlanMap plans={plans} canPlace={can(ctx, "documents.write")} pins={defects.map((f, i) => ({ id: f.id, n: i + 1, title: f.title, status: f.status, planId: f.planId, page: f.planPage, x: f.planX, y: f.planY }))} />
          ) : <p className="text-sm text-muted">Déposez un plan (PDF ou image) dans le dossier « Plans » du chantier : vous pourrez y placer chaque défaut.</p>}
        </Card>
      )}
      {tab === "defauts" && <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <Card title={`Défauts et réserves (${defects.length})`}>
          {defects.length ? (
            <ul className="divide-y divide-line">
              {defects.map((f, i) => (
                <li key={f.id} id={`defaut-${f.id}`} className="flex scroll-mt-4 gap-3 py-3 target:bg-soft">
                  <span className="w-5 shrink-0 text-right text-sm tabular-nums text-muted">{i + 1}</span>
                  {f.documentId && (
                    <Link href={`/documents/${f.documentId}`} aria-label={`Voir la photo : ${f.title}`} className="shrink-0">
                      {/* eslint-disable-next-line @next/next/no-img-element -- fichier privé servi après contrôle d'accès */}
                      <img src={`/api/documents/${f.documentId}?size=thumb`} alt="" loading="lazy" className="h-20 w-20 rounded-lg border border-line object-cover" />
                    </Link>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={DEFECT_STATUS[f.status]?.tone}>{DEFECT_STATUS[f.status]?.label}</Badge>
                      <span className="text-sm font-medium">{f.title}</span>
                      {f.severity !== 2 && <Badge tone={f.severity === 1 ? "red" : "gray"}>{DEFECT_SEVERITY[f.severity]}</Badge>}
                      {f.kind !== "defect" && DEFECT_KINDS[f.kind as DefectKind] && <Badge tone={DEFECT_KINDS[f.kind as DefectKind].tone}>{DEFECT_KINDS[f.kind as DefectKind].label}</Badge>}
                      {f.confidence && f.source === "ai" && <Badge tone={CONFIDENCE[f.confidence as Confidence].tone}>{CONFIDENCE[f.confidence as Confidence].label}</Badge>}
                      {f.source === "ai" && <Badge tone="blue">Repéré par l&apos;IA</Badge>}
                    </div>
                    {f.description && <p className="mt-1 whitespace-pre-wrap text-sm text-ink-2">{f.description}</p>}
                    {f.reason && f.status === "suggested" && <p className="mt-1 text-[13px] text-ink-2">Pourquoi : {f.reason}</p>}
                    <p className="mt-1 text-xs text-muted">
                      {[f.location, `signalé le ${dateFr(f.createdAt)}`, f.dueDate && `à reprendre avant le ${dateFr(f.dueDate)}`, f.taskTitle && "tâche de reprise au planning"].filter(Boolean).join(" · ")}
                    </p>
                    {f.status === "suggested" && manage && (
                      <>
                        <ActionForm action={decideDefectAction} offline={{ form: "defect_decide", label: `Confirmé : ${f.title}` }} submit="Confirmer" className="mt-2">
                          <input type="hidden" name="id" value={f.id} />
                          <input type="hidden" name="action" value="confirm" />
                          <div className="grid max-w-md grid-cols-2 gap-2">
                            {workers.length > 0 && <Select label="Qui reprend ?" name="workerId" options={team} />}
                            <Field label="Avant le" name="dueDate" type="date" />
                          </div>
                        </ActionForm>
                        <ActionForm action={decideDefectAction} offline={{ form: "defect_decide", label: f.title }} hideSubmit className="mt-2">
                          <input type="hidden" name="id" value={f.id} />
                          <button name="action" value="dismiss" className={button}>Ce n&apos;est pas un défaut</button>
                        </ActionForm>
                      </>
                    )}
                    {f.status !== "suggested" && (
                      <ActionForm action={decideDefectAction} offline={{ form: "defect_decide", label: f.title }} hideSubmit className="mt-2 flex flex-wrap items-center gap-2">
                        <input type="hidden" name="id" value={f.id} />
                        {f.status === "open" && can(ctx, "tasks.write") && <button name="action" value="fixed" className={button}>C&apos;est repris</button>}
                        {f.status === "fixed" && manage && <button name="action" value="verified" className={button}>Reprise vérifiée</button>}
                        {["fixed", "verified"].includes(f.status) && manage && <button name="action" value="reopen" className={button}>À refaire</button>}
                        {f.status === "open" && manage && <button name="action" value="dismiss" className={button}>Écarter</button>}
                      </ActionForm>
                    )}
                    {f.status === "open" && !f.taskId && manage && can(ctx, "tasks.write") && (
                      <details className="mt-1">
                        <summary className="cursor-pointer text-xs text-accent">Planifier la reprise</summary>
                        <ActionForm action={planRepairAction} submit="Créer la tâche" variant="secondary" className="mt-2">
                          <input type="hidden" name="id" value={f.id} />
                          <div className="grid max-w-md grid-cols-2 gap-2">
                            {workers.length > 0 && <Select label="Qui reprend ?" name="workerId" options={team} />}
                            <Field label="Avant le" name="dueDate" type="date" defaultValue={f.dueDate ?? ""} />
                          </div>
                        </ActionForm>
                      </details>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : <Empty>Aucun défaut. Ouvrez une photo du chantier pour la faire contrôler, ou signalez un défaut à la main.</Empty>}
        </Card>
        <div className="space-y-4">
          {can(ctx, "documents.write") && (
            <Card title="Signaler un défaut">
              <ActionForm action={reportDefectAction} offline={{ form: "defect_create", label: "Défaut à signaler" }} submit="Signaler" className="space-y-2">
                <input type="hidden" name="siteId" value={id} />
                <Field label="Défaut" name="title" required maxLength={200} placeholder="Carreau fendu" />
                {!!zones?.zones.length && <Select label="Endroit suivi" name="zoneId" options={[{ value: "", label: "— Aucun —" }, ...zones.zones.map((z) => ({ value: z.id, label: z.name }))]} />}
                <Field label="Endroit" name="location" maxLength={200} placeholder="Salle de bains, mur nord" />
                <Select label="Gravité" name="severity" defaultValue="2" options={[1, 2, 3].map((v) => ({ value: String(v), label: DEFECT_SEVERITY[v] }))} />
                {photos.length > 0 && <Select label="Photo" name="documentId" defaultValue={photos.some((p) => p.id === photo) ? photo : ""} options={[{ value: "", label: "— Aucune —" }, ...photos.map((p) => ({ value: p.id, label: `${p.name} · ${dateFr(p.createdAt)}` }))]} />}
                <Field label="À reprendre avant le" name="dueDate" type="date" />
                <TextArea label="Détails" name="description" maxLength={4000} rows={2} />
              </ActionForm>
            </Card>
          )}
          {can(ctx, "admin.settings") && (
            <Card title="Contrôle automatique">
              <ActionForm action={autoInspectAction}>
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" name="enabled" defaultChecked={!!ctx.settings.autoInspectPhotos} className="mt-1" />
                  <span>L&apos;IA contrôle chaque nouvelle photo, sur tous les chantiers</span>
                </label>
                <p className="mt-2 text-xs text-muted">Consomme du crédit IA à chaque photo. Les défauts repérés restent à confirmer par une personne.</p>
              </ActionForm>
            </Card>
          )}
        </div>
      </div>}
    </>
  );
}
