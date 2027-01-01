import Link from "@/components/link";
import { requireCtx } from "@/server/auth/session";
import { orNotFound } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { getDocument, INLINE_MIMES } from "@/server/services/documents";
import { PageHeader } from "@/components/ui";
import { PhotoAnnotator } from "@/components/photo-annotator";

export const metadata = { title: "Annoter une photo" };

export default async function AnnotatePage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  const { id } = await params;
  const { doc } = await orNotFound(getDocument(ctx, id));
  const ok = can(ctx, "documents.write") && doc.mimeType.startsWith("image/") && INLINE_MIMES.has(doc.mimeType);
  return (
    <>
      <PageHeader title={`Annoter « ${doc.name} »`} subtitle="Dessinez des flèches, des traits ou ajoutez du texte. L'originale est conservée, sauf si vous choisissez de la remplacer." actions={<Link href={`/documents/${doc.id}`} className="press rounded-lg border border-line bg-paper px-3 py-2 text-sm">Retour</Link>} />
      {ok ? <PhotoAnnotator docId={doc.id} src={`/api/documents/${doc.id}?size=view`} canReplace={can(ctx, "documents.delete")} /> : <p className="text-sm text-muted">Ce document ne peut pas être annoté.</p>}
    </>
  );
}
