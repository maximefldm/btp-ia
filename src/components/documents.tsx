import Link from "next/link";
import { FileText, Image as ImageIcon, Ruler } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { Badge, Empty, Field, Select } from "@/components/ui";
import { createFolderAction, uploadDocumentsAction } from "@/app/_actions/documents";
import { dateFr } from "@/lib/format";

export const VISIBILITY_LABEL: Record<string, string> = { internal: "Interne", shared: "Partagé sous-traitants", client: "Visible client" };

export type DocRow = {
  id: string;
  name: string;
  kind: string;
  mimeType: string;
  sizeBytes: number;
  siteName?: string | null;
  folderId: string | null;
  visibility: string;
  createdAt: Date;
  uploadedByName?: string | null;
};

export const fileSize = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} Ko` : `${(b / 1024 / 1024).toFixed(1).replace(".", ",")} Mo`);
const isImage = (m: string) => ["image/jpeg", "image/png", "image/webp"].includes(m);

/** Grille de photos + liste de fichiers. */
export function DocumentList({ docs, showSite }: { docs: DocRow[]; showSite?: boolean }) {
  if (!docs.length) return <Empty>Aucun document pour l&apos;instant.</Empty>;
  const photos = docs.filter((d) => isImage(d.mimeType));
  const files = docs.filter((d) => !isImage(d.mimeType));
  return (
    <div className="space-y-4">
      {photos.length > 0 && (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
          {photos.map((p) => (
            <li key={p.id}>
              <Link href={`/documents/${p.id}`} className="block overflow-hidden rounded-lg border border-line bg-soft" title={p.name}>
                {/* eslint-disable-next-line @next/next/no-img-element -- fichier privé servi après contrôle d'accès, pas d'optimisation publique */}
                <img src={`/api/documents/${p.id}`} alt={p.name} loading="lazy" className="aspect-square w-full object-cover" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {files.length > 0 && (
        <ul className="divide-y divide-line">
          {files.map((f) => {
            const Icon = f.kind === "plan" ? Ruler : f.mimeType.startsWith("image/") ? ImageIcon : FileText;
            return (
              <li key={f.id} className="flex items-center gap-3 py-2 text-sm">
                <Icon size={16} className="shrink-0 text-muted" aria-hidden />
                <Link href={`/documents/${f.id}`} className="min-w-0 flex-1 truncate hover:underline">
                  {f.name}
                </Link>
                {showSite && f.siteName && <span className="hidden text-xs text-muted sm:inline">{f.siteName}</span>}
                {f.visibility !== "internal" && <Badge tone="blue">{VISIBILITY_LABEL[f.visibility]}</Badge>}
                <span className="text-xs text-muted">
                  {fileSize(f.sizeBytes)} · {dateFr(f.createdAt)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function UploadForm({ siteId, folders, canShare }: { siteId?: string; folders?: { id: string; name: string }[]; canShare: boolean }) {
  return (
    <ActionForm action={uploadDocumentsAction} submit="Envoyer">
      {siteId && <input type="hidden" name="siteId" value={siteId} />}
      <label className="block text-sm">
        <span className="mb-1 block text-xs font-medium text-muted">Fichiers ou photos (25 Mo max chacun)</span>
        <input
          type="file"
          name="files"
          multiple
          required
          accept="image/jpeg,image/png,image/webp,image/heic,.heic,application/pdf,.dwg,.docx,.xlsx,.pptx,.odt,.ods"
          className="block w-full text-sm file:mr-3 file:rounded-lg file:border file:border-line file:bg-paper file:px-3 file:py-1.5 file:text-sm"
        />
      </label>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {folders && folders.length > 0 && <Select label="Dossier" name="folderId" options={[{ value: "", label: "Aucun" }, ...folders.map((f) => ({ value: f.id, label: f.name }))]} />}
        {canShare && <Select label="Visibilité" name="visibility" options={Object.entries(VISIBILITY_LABEL).map(([value, label]) => ({ value, label }))} />}
      </div>
      <Field label="Description (facultatif)" name="description" className="mt-2" />
    </ActionForm>
  );
}

export function NewFolderForm({ siteId }: { siteId: string }) {
  return (
    <ActionForm action={createFolderAction} submit="Créer le dossier" variant="secondary">
      <input type="hidden" name="siteId" value={siteId} />
      <Field label="Nouveau dossier" name="name" required maxLength={120} />
    </ActionForm>
  );
}
