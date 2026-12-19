import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { getDocument, listFolders, INLINE_MIMES } from "@/server/services/documents";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, Field, PageHeader, Select, TextArea } from "@/components/ui";
import { VISIBILITY_LABEL, fileSize } from "@/components/documents";
import { commentDocumentAction, deleteDocumentAction, updateDocumentAction } from "@/app/_actions/documents";
import { dateTimeFr } from "@/lib/format";

export const metadata = { title: "Document" };

export default async function DocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  const { id } = await params;
  const { doc, comments } = await getDocument(ctx, id);
  const folders = doc.siteId ? await listFolders(ctx, doc.siteId) : [];
  const staff = ctx.role !== "client" && ctx.role !== "subcontractor";
  const url = `/api/documents/${doc.id}`;
  const isImg = doc.mimeType.startsWith("image/") && INLINE_MIMES.has(doc.mimeType);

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
            <Badge tone={doc.visibility === "internal" ? "gray" : "blue"}>{VISIBILITY_LABEL[doc.visibility]}</Badge>
          </span>
        }
        actions={
          <>
          {isImg && can(ctx, "documents.write") && (
            <Link href={`/documents/${doc.id}/annotate`} className="press rounded-lg border border-line bg-paper px-3.5 py-2 text-sm">Annoter</Link>
          )}
          <a href={`${url}?download=1`} className="press rounded-lg bg-ink px-3.5 py-2 text-sm font-medium text-white">
            Télécharger
          </a>
          </>
        }
      />
      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <Card>
          {isImg ? (
            // eslint-disable-next-line @next/next/no-img-element -- fichier privé servi après contrôle d'accès
            <img src={url} alt={doc.description ?? doc.name} className="mx-auto max-h-[70vh] rounded-lg" />
          ) : doc.mimeType === "application/pdf" ? (
            <iframe src={url} title={doc.name} className="h-[70vh] w-full rounded-lg border border-line" />
          ) : (
            <p className="text-sm text-muted">Aperçu indisponible pour ce type de fichier. Utilisez « Télécharger ».</p>
          )}
          {doc.description && <p className="mt-3 text-sm">{doc.description}</p>}
          {doc.annotatedFromId && (
            <p className="mt-3 text-xs text-muted">
              Version annotée. <Link href={`/documents/${doc.annotatedFromId}`} className="underline">Voir la photo d&apos;origine</Link> (si elle n&apos;a pas été remplacée).
            </p>
          )}
        </Card>
        <div className="space-y-4">
          <Card title={`Commentaires (${comments.length})`}>
            <ul className="mb-3 space-y-2 text-sm">
              {comments.map((c) => (
                <li key={c.id}>
                  <span className="font-medium">{c.author ?? "—"}</span> <span className="text-xs text-muted">{dateTimeFr(c.createdAt)}</span>
                  <p className="whitespace-pre-wrap">{c.body}</p>
                </li>
              ))}
            </ul>
            <ActionForm action={commentDocumentAction} submit="Commenter" variant="secondary">
              <input type="hidden" name="documentId" value={doc.id} />
              <TextArea label="Commentaire" name="body" required maxLength={4000} rows={2} />
            </ActionForm>
          </Card>
          {can(ctx, "documents.write") && (
            <Card title="Modifier">
              <ActionForm action={updateDocumentAction}>
                <input type="hidden" name="id" value={doc.id} />
                <Field label="Nom" name="name" defaultValue={doc.name} required maxLength={200} />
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
          {can(ctx, "documents.delete") && doc.kind !== "invoice_pdf" && (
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
