import Link from "@/components/link";
import { requireCtx } from "@/server/auth/session";
import { orNotFound } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { getDocument, listDocuments, listFolders, DXF_MIME, GLB_MIME, IFC_MIME, INLINE_MIMES, LAS_MIME, TIFF_MIME } from "@/server/services/documents";
import { ActionForm } from "@/components/action-form";
import { CloudViewer } from "@/components/cloud-viewer";
import { DxfViewer } from "@/components/dxf-viewer";
import { GlbViewer } from "@/components/glb-viewer";
import { IfcViewer } from "@/components/ifc-viewer";
import { TiffViewer } from "@/components/tiff-viewer";
import { Badge, Card, Field, LinkButton, PageHeader, Select, TextArea } from "@/components/ui";
import { VISIBILITY_LABEL, fileSize } from "@/components/documents";
import { FileInput } from "@/components/file-input";
import { clientChoices } from "@/server/services/clients";
import { addVersionAction, commentDocumentAction, deleteDocumentAction, updateDocumentAction } from "@/app/_actions/documents";
import { PLAN_MIMES, listDefects } from "@/server/services/quality";
import { drawingsOf } from "@/server/services/drawings";
import { createRendersAction, inspectPhotoAction, planTo3dAction } from "@/app/_actions/trades";
import { MAX_VARIANTS, rendersConfigured } from "@/server/ai/render";
import { DEFECT_STATUS, DOC_CATEGORY, HISTORY_LABEL, dateTimeFr } from "@/lib/format";

export const metadata = { title: "Document" };
// Contrôle d'une photo et création d'images : le service peut répondre lentement.
export const maxDuration = 300;

export default async function DocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  const { id } = await params;
  const { doc, comments, versions, history } = await orNotFound(getDocument(ctx, id));
  const folders = doc.siteId ? await listFolders(ctx, doc.siteId) : [];
  const chat = doc.visibility === "chat"; // fichier d'une conversation privée : rien d'autre à en faire que le lire
  const canEdit = can(ctx, "documents.write") && !chat;
  const clients = canEdit && can(ctx, "clients.read") ? await clientChoices(ctx) : [];
  const clientName = clients.find((c) => c.id === doc.clientId)?.name;
  const current = versions.find((v) => !v.replacedAt);
  const staff = ctx.role !== "client" && ctx.role !== "subcontractor";
  const sharedWith = doc.visibility === "client" ? "Visible par le client et les sous-traitants" : "Visible par les sous-traitants";
  const url = `/api/documents/${doc.id}`;
  const isVideo = doc.kind === "video";
  // Une photo d'iPhone (HEIC) se montre par sa version légère, l'original se télécharge.
  const isImg = !isVideo && doc.mimeType.startsWith("image/") && (INLINE_MIMES.has(doc.mimeType) || !!doc.previewKey);
  const canTakeoff = staff && can(ctx, "quotes.write");
  const quality = isImg && doc.siteId && doc.kind !== "render" && ctx.role !== "client" && can(ctx, "sites.read");
  const renders = isImg && staff && can(ctx, "documents.write") && can(ctx, "ai.use");
  const made = renders ? await listDocuments(ctx, { fromId: doc.id, kind: "render", limit: 30 }) : [];
  const defects = quality ? await listDefects(ctx, { documentId: doc.id }) : [];

  const isPlan = staff && (doc.mimeType === DXF_MIME || (PLAN_MIMES.includes(doc.mimeType) && (doc.kind === "plan" || (doc.kind === "file" && doc.mimeType === "application/pdf"))));
  const can3d = isPlan && can(ctx, "documents.write") && can(ctx, "ai.use");
  const drawings = isPlan ? await drawingsOf(ctx, doc.id) : [];

  return (
    <>
      <PageHeader
        title={doc.name}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            {doc.siteId && (
              <Link href={`/sites/${doc.siteId}`} className="hover:underline">
                Voir le chantier
              </Link>
            )}
            <span>
              {fileSize(doc.sizeBytes)} · ajouté le {dateTimeFr(doc.createdAt)}
            </span>
            {DOC_CATEGORY[doc.kind] && doc.kind !== "file" && <Badge>{DOC_CATEGORY[doc.kind]}</Badge>}
            {clientName && <Link href={`/clients/${doc.clientId}`} className="hover:underline">{clientName}</Link>}
            {doc.taskId && <Link href={`/planning/tasks/${doc.taskId}`} className="hover:underline">Voir la tâche</Link>}
            <Badge tone={doc.visibility === "internal" ? "gray" : "blue"}>{chat ? "Conversation privée" : VISIBILITY_LABEL[doc.visibility]}</Badge>
            {doc.versionNo > 1 || doc.replacedAt ? <Badge tone={doc.replacedAt ? "amber" : "gray"}>Version {doc.versionNo}{doc.replacedAt ? ", remplacée" : ""}</Badge> : null}
          </span>
        }
        actions={
          <>
          {doc.siteId && staff && ["photo", "video"].includes(doc.kind) && !doc.replacedAt && <LinkButton href={`/sites/${doc.siteId}/photos?photo=${doc.id}`}>Plein écran</LinkButton>}
          {isImg && can(ctx, "documents.write") && (
            <Link href={`/documents/${doc.id}/annotate`} className="press rounded-lg border border-line bg-paper px-3.5 py-2 text-sm">Annoter</Link>
          )}
          {(doc.kind === "plan" || (doc.kind === "file" && doc.mimeType === "application/pdf")) && PLAN_MIMES.includes(doc.mimeType) && staff && can(ctx, "quotes.write") && can(ctx, "ai.use") && <LinkButton href={`/quotes/takeoffs/new?plan=${doc.id}${doc.siteId ? `&siteId=${doc.siteId}` : ""}`}>Faire le métré</LinkButton>}
          <a href={`${url}?download=1`} className="press rounded-lg bg-brand px-3.5 py-2 text-sm font-medium text-white">
            Télécharger
          </a>
          </>
        }
      />
      {doc.replacedAt && current && <p className="mb-4 rounded-lg border border-warn-line bg-warn-soft px-3 py-2 text-sm text-warn">Ce n&apos;est plus la version en cours. <Link href={`/documents/${current.id}`} className="font-semibold underline">Ouvrir la version {current.versionNo}</Link></p>}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Card className="min-w-0">
          {isImg ? (
            <div className="relative mx-auto w-fit">
              {/* eslint-disable-next-line @next/next/no-img-element -- fichier privé servi après contrôle d'accès */}
              <img src={`${url}?size=view`} alt={doc.description ?? doc.name} className="max-h-[70vh] rounded-lg" />
              {defects.map((f, i) => f.x != null && f.y != null && (
                <span key={f.id} title={f.title} aria-hidden className="absolute flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white bg-danger text-xs font-semibold text-white shadow" style={{ left: `${f.x * 100}%`, top: `${f.y * 100}%` }}>{i + 1}</span>
              ))}
            </div>
          ) : isVideo ? (
            doc.originalPending ? <p role="status" className="rounded-lg bg-soft p-4 text-sm">La vidéo est en cours d&apos;envoi depuis le téléphone. Elle se lira ici dès qu&apos;elle sera arrivée.</p> : <video controls playsInline preload="metadata" poster={`${url}?size=view`} src={url} className="mx-auto max-h-[70vh] rounded-lg" aria-label={doc.description ?? doc.name} />
          ) : doc.mimeType === "application/pdf" ? (
            <iframe src={url} title={doc.name} className="h-[70vh] w-full rounded-lg border border-line" />
          ) : doc.mimeType === IFC_MIME ? (
            <IfcViewer documentId={doc.id} name={doc.name} canTakeoff={canTakeoff} />
          ) : doc.mimeType === DXF_MIME ? (
            <DxfViewer documentId={doc.id} name={doc.name} can3d={can3d} />
          ) : doc.mimeType === GLB_MIME ? (
            <GlbViewer documentId={doc.id} name={doc.name} />
          ) : doc.mimeType === LAS_MIME ? (
            <CloudViewer documentId={doc.id} name={doc.name} />
          ) : doc.mimeType === TIFF_MIME ? (
            <TiffViewer documentId={doc.id} name={doc.name} canTakeoff={canTakeoff} />
          ) : (
            <p className="text-sm text-muted">{doc.mimeType === "image/vnd.dwg" ? "Un fichier DWG ne s'affiche pas ici. Demandez le même plan en DXF ou en PDF : il s'ouvrira, se mesurera et pourra passer en 3D." : "Aperçu indisponible pour ce type de fichier. Utilisez « Télécharger »."}</p>
          )}
          {doc.description && <p className="mt-3 text-sm">{doc.description}</p>}
          {doc.kind === "render" && <p className="mt-3 text-xs text-warn">Image créée par IA, sans valeur contractuelle : dimensions, matériaux et couleurs peuvent différer du résultat réel.</p>}
          {made.length > 0 && (
            <div className="mt-4 border-t border-line pt-3">
              <h3 className="mb-2 text-sm font-medium">Projections créées par IA</h3>
              <ul className="grid gap-3 sm:grid-cols-2">
                {made.map((r) => (
                  <li key={r.id}>
                    <Link href={`/documents/${r.id}`}>
                      {/* eslint-disable-next-line @next/next/no-img-element -- fichier privé servi après contrôle d'accès */}
                      <img src={`/api/documents/${r.id}?size=view`} alt={r.description ?? r.name} loading="lazy" className="aspect-[4/3] w-full rounded-lg border border-line object-cover" />
                    </Link>
                    <p className="mt-1 text-xs text-muted">{r.description}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {doc.annotatedFromId && (
            <p className="mt-3 text-xs text-muted">
              {doc.kind === "render" ? "Projection créée par IA." : "Version annotée."} <Link href={`/documents/${doc.annotatedFromId}`} className="underline">Voir la photo d&apos;origine</Link> (si elle n&apos;a pas été remplacée).
            </p>
          )}
        </Card>
        <div className="space-y-4">
          {isPlan && (drawings.length > 0 || (can3d && doc.mimeType !== DXF_MIME)) && (
            <Card title="Plan en 3D">
              {drawings.length > 0 && <ul className="mb-3 space-y-1 text-sm">{drawings.map((d) => <li key={d.id}><Link href={`/sites/drawings/${d.id}?vue=3d`} className="text-accent hover:underline">{d.name}</Link></li>)}</ul>}
              {can3d && doc.mimeType !== DXF_MIME && (
                <ActionForm action={planTo3dAction} submit={drawings.length ? "Relire le plan" : "Passer en 3D avec l'IA"} variant={drawings.length ? "secondary" : "primary"}>
                  <input type="hidden" name="documentId" value={doc.id} />
                  <Field label="Précisions (facultatif)" name="request" maxLength={1000} placeholder="Seulement le rez-de-chaussée" />
                  <p className="mt-2 text-xs text-muted">Une à deux minutes. Les cotes lues restent à vérifier.</p>
                </ActionForm>
              )}
            </Card>
          )}
          {quality && (
            <Card title="Contrôle qualité" actions={<Link href={`/sites/${doc.siteId}/quality?photo=${doc.id}`} className="text-xs text-accent hover:underline">Suivi des défauts</Link>}>
              {defects.length > 0 ? (
                <ol className="space-y-1.5 text-sm">
                  {defects.map((f, i) => (
                    <li key={f.id} className="flex items-start gap-2">
                      <span className="w-4 shrink-0 text-right tabular-nums text-muted">{i + 1}</span>
                      <span className="flex-1">{f.title}</span>
                      <Badge tone={DEFECT_STATUS[f.status]?.tone}>{DEFECT_STATUS[f.status]?.label}</Badge>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-sm text-muted">{doc.inspectedAt ? `Aucun défaut repéré lors du contrôle du ${dateTimeFr(doc.inspectedAt)}.` : "Photo pas encore contrôlée."}</p>
              )}
              {can(ctx, "documents.write") && can(ctx, "ai.use") && (
                <ActionForm action={inspectPhotoAction} submit={doc.inspectedAt ? "Contrôler à nouveau" : "Contrôler avec l'IA"} variant="secondary">
                  <input type="hidden" name="documentId" value={doc.id} />
                </ActionForm>
              )}
              <p className="mt-2 text-xs text-muted">Repérage visuel, à confirmer sur place. Ne remplace pas l&apos;avis d&apos;un professionnel sur une fissure ou la structure.</p>
            </Card>
          )}
          {renders && (
            <Card title="Projection du projet terminé">
              {rendersConfigured() ? (
                <ActionForm action={createRendersAction} submit="Créer les images" variant="secondary" className="space-y-2">
                  <input type="hidden" name="documentId" value={doc.id} />
                  {Array.from({ length: MAX_VARIANTS }, (_, i) => <TextArea key={i} label={i ? `Variante ${i + 1} (facultatif)` : "Résultat voulu"} name="request" required={!i} maxLength={600} rows={2} placeholder={["Enduit blanc cassé, volets bois, terrasse en pierre", "Bardage bois clair, menuiseries anthracite", "Pierres apparentes, volets gris"][i]} />)}
                  <p className="text-xs text-muted">Chaque image est payante et la photo est envoyée à Google, sans sa position GPS. Illustration non contractuelle.</p>
                </ActionForm>
              ) : <p className="text-sm text-muted">En attente d&apos;activation : le service d&apos;images n&apos;est pas encore relié à BTP IA.</p>}
            </Card>
          )}
          <Card title={`Commentaires (${comments.length})`}>
            <ul className="mb-3 space-y-2 text-sm">
              {comments.map((c) => (
                <li key={c.id}>
                  <span className="font-medium">{c.author ?? "—"}</span> <span className="text-xs text-muted">{dateTimeFr(c.createdAt)}</span>
                  {staff && doc.visibility !== "internal" && <> <Badge tone={c.visibility === "shared" ? "blue" : "gray"}>{c.visibility === "shared" ? sharedWith : "Interne"}</Badge></>}
                  <p className="whitespace-pre-wrap">{c.body}</p>
                </li>
              ))}
            </ul>
            <ActionForm action={commentDocumentAction} submit="Commenter" variant="secondary">
              <input type="hidden" name="documentId" value={doc.id} />
              <TextArea label="Commentaire" name="body" required maxLength={4000} rows={2} />
              {staff && doc.visibility !== "internal" && (
                <Select label="Qui peut le lire" name="visibility" className="mt-2" defaultValue="internal" options={[{ value: "internal", label: "Mon équipe seulement" }, { value: "shared", label: sharedWith }]} />
              )}
              {!staff && <p className="mt-2 text-xs text-muted">Votre commentaire est lu par l&apos;entreprise.</p>}
            </ActionForm>
          </Card>
          {(versions.length > 1 || (canEdit && !doc.replacedAt && !["quote_pdf", "invoice_pdf"].includes(doc.kind))) && (
            <Card title="Versions" count={versions.length || 1}>
              {versions.length > 1 && (
                <ol className="mb-3 space-y-1.5 text-sm">
                  {versions.map((v) => (
                    <li key={v.id} className="flex flex-wrap items-baseline gap-x-2">
                      {v.id === doc.id ? <span className="font-semibold">Version {v.versionNo}</span> : <Link href={`/documents/${v.id}`} className="font-medium text-accent hover:underline">Version {v.versionNo}</Link>}
                      {!v.replacedAt && <Badge tone="green">En cours</Badge>}
                      <span className="text-xs text-muted">{dateTimeFr(v.createdAt)}{v.author ? `, ${v.author}` : ""}</span>
                    </li>
                  ))}
                </ol>
              )}
              {canEdit && !doc.replacedAt && !["quote_pdf", "invoice_pdf"].includes(doc.kind) && (
                <ActionForm action={addVersionAction} submit="Remplacer par cette version" variant="secondary">
                  <input type="hidden" name="id" value={doc.id} />
                  <FileInput name="file" label="Nouvelle version du fichier" required accept="image/jpeg,image/png,image/webp,image/heic,.heic,application/pdf,.dwg,.docx,.xlsx,.pptx,.odt,.ods,.ifc,.tif,.tiff,.las,.laz" />
                  <p className="mt-1 text-xs text-muted">L&apos;ancienne version reste consultable ici.</p>
                </ActionForm>
              )}
            </Card>
          )}
          {canEdit && (
            <Card title="Modifier">
              <ActionForm action={updateDocumentAction}>
                <input type="hidden" name="id" value={doc.id} />
                <Field label="Nom" name="name" defaultValue={doc.name} required maxLength={200} />
                {DOC_CATEGORY[doc.kind] && <Select label="Catégorie" name="kind" className="mt-2" defaultValue={doc.kind} options={Object.entries(DOC_CATEGORY).map(([value, label]) => ({ value, label }))} />}
                {clients.length > 0 && <Select label="Client" name="clientId" className="mt-2" defaultValue={doc.clientId ?? ""} options={[{ value: "", label: "Aucun" }, ...clients.map((c) => ({ value: c.id, label: c.name }))]} />}
                {folders.length > 0 && (
                  <Select label="Dossier" name="folderId" className="mt-2" defaultValue={doc.folderId ?? ""} options={[{ value: "", label: "Aucun" }, ...folders.map((f) => ({ value: f.id, label: f.name }))]} />
                )}
                {staff && (
                  <Select label="Visibilité" name="visibility" className="mt-2" defaultValue={doc.visibility} options={Object.entries(VISIBILITY_LABEL).map(([value, label]) => ({ value, label }))} />
                )}
                <TextArea label="Description" name="description" className="mt-2" defaultValue={doc.description ?? ""} maxLength={2000} rows={2} />
              </ActionForm>
            </Card>
          )}
          {history.length > 0 && (
            <Card title="Historique">
              <ul className="space-y-1.5 text-sm">
                {history.map((h) => <li key={h.id}><span>{HISTORY_LABEL[h.action] ?? "Modification"}{h.author ? `, ${h.author}` : ""}{h.actor === "ai" ? " (IA)" : ""}</span> <span className="text-xs text-muted">{dateTimeFr(h.createdAt)}</span></li>)}
              </ul>
            </Card>
          )}
          {can(ctx, "documents.delete") && !chat && doc.kind !== "invoice_pdf" && (
            <Card title="Zone sensible">
              <ActionForm action={deleteDocumentAction} submit="Supprimer le document" variant="danger">
                <input type="hidden" name="id" value={doc.id} />
              </ActionForm>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
