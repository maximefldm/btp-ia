import Link from "@/components/link";
import { Box, FileText, Image as ImageIcon, Map as MapIcon, Play, Ruler } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { Badge, Empty, Field } from "@/components/ui";
import { createFolderAction } from "@/app/_actions/documents";
import { dateFr } from "@/lib/format";

import { DOC_CATEGORY, VISIBILITY_LABEL } from "@/lib/format";
export { VISIBILITY_LABEL };
export { UploadForm } from "./upload-form";

export type DocRow = {
  id: string;
  name: string;
  kind: string;
  mimeType: string;
  sizeBytes: number;
  siteName?: string | null;
  clientName?: string | null;
  versionNo?: number;
  folderId: string | null;
  visibility: string;
  createdAt: Date;
  uploadedByName?: string | null;
  viewable: boolean;
  durationS: number | null;
};

export const fileSize = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} Ko` : `${(b / 1024 / 1024).toFixed(1).replace(".", ",")} Mo`);

/** Grille de photos + liste de fichiers. */
export function DocumentList({ docs, showSite, large }: { docs: DocRow[]; showSite?: boolean; /** Page Documents : de grands aperçus, avec le chantier dessous. */ large?: boolean }) {
  if (!docs.length) return <Empty>Aucun document pour l&apos;instant.</Empty>;
  const photos = docs.filter((d) => d.viewable);
  const files = docs.filter((d) => !d.viewable);
  return (
    <div className="space-y-4">
      {photos.length > 0 && (
        <ul className={large ? "grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4" : "grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6"}>
          {photos.map((p) => (
            <li key={p.id}>
              <Link href={`/documents/${p.id}`} className="relative block overflow-hidden rounded-lg border border-line bg-soft" title={p.name}>
                {/* eslint-disable-next-line @next/next/no-img-element -- fichier privé servi après contrôle d'accès, pas d'optimisation publique */}
                <img src={`/api/documents/${p.id}?size=thumb`} alt={p.name} loading="lazy" className={`${large ? "aspect-4/3" : "aspect-square"} w-full object-cover`} />
                {p.kind === "video" && <span className="absolute bottom-1.5 right-1.5 flex items-center gap-1 rounded-full bg-black/65 px-2 py-0.5 text-xs font-semibold tabular-nums text-white"><Play size={11} fill="currentColor" aria-hidden />{p.durationS ? `${Math.floor(p.durationS / 60)}:${String(p.durationS % 60).padStart(2, "0")}` : "Vidéo"}</span>}
              </Link>
              {large && <p className="mt-1.5 truncate text-sm"><b className="font-semibold">{p.siteName ?? p.clientName ?? p.name}</b> <span className="text-ink-2">{dateFr(p.createdAt)}</span></p>}
            </li>
          ))}
        </ul>
      )}
      {files.length > 0 && (
        <ul className={large ? "card divide-y divide-line px-4 sm:px-5" : "divide-y divide-line"}>
          {files.map((f) => {
            const Icon = f.kind === "plan" ? Ruler : f.kind === "model" ? Box : f.kind === "survey" ? MapIcon : f.mimeType.startsWith("image/") ? ImageIcon : FileText;
            return (
              <li key={f.id} className="flex items-center gap-3 py-2 text-sm">
                {large ? <span aria-hidden className="tile-module flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"><Icon size={19} /></span> : <Icon size={16} className="shrink-0 text-muted" aria-hidden />}
                <Link href={`/documents/${f.id}`} className="min-w-0 flex-1 truncate hover:underline">
                  {f.name}
                </Link>
                {(f.versionNo ?? 1) > 1 && <Badge>v{f.versionNo}</Badge>}
                {["contract", "report"].includes(f.kind) && <Badge tone="blue">{DOC_CATEGORY[f.kind]}</Badge>}
                {showSite && (f.siteName || f.clientName) && <span className="hidden max-w-48 truncate text-xs text-muted sm:inline">{f.siteName ?? f.clientName}</span>}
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

export function NewFolderForm({ siteId }: { siteId: string }) {
  return (
    <ActionForm action={createFolderAction} submit="Créer le dossier" variant="secondary">
      <input type="hidden" name="siteId" value={siteId} />
      <Field label="Nouveau dossier" name="name" required maxLength={120} />
    </ActionForm>
  );
}
