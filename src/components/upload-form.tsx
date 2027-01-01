"use client";
import { ActionForm } from "@/components/action-form";
import { Field, Select } from "@/components/ui";
import { finishUploadAction, startUploadAction, uploadDocumentsAction } from "@/app/_actions/documents";
import { DOC_CATEGORY, VISIBILITY_LABEL } from "@/lib/format";
import type { ActionState } from "@/lib/forms";
import { currentOwner } from "@/lib/offline/owner";
import { queueAdd } from "@/lib/offline/store";
import { act, KEPT } from "@/lib/offline/sync";
import { lighten, type Prepared } from "@/lib/photo";

/** Au-delà de 4 Mo, l'hébergeur refuse un envoi classique : le fichier part directement au stockage quand celui-ci le permet. */
const DIRECT_FROM = 4_000_000;

/** Le navigateur ne montre pas ces formats : une image légère les accompagne. */
const heavy = (f: File) => f.type.startsWith("video/") || /\.(heic|heif|mov)$/i.test(f.name);

async function send(prev: ActionState, fd: FormData): Promise<ActionState> {
  const files = fd.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  const big = files.filter((f) => f.size > DIRECT_FROM || heavy(f));
  const siteId = (fd.get("siteId") as string) || null;
  const meta = new FormData();
  for (const [k, v] of fd) if (k !== "files") meta.append(k, v);
  const rest = files.filter((f) => !big.includes(f));
  if (!navigator.onLine) return later(files, meta, siteId);
  let done = 0;
  try {
    for (const f of big) {
      const light = await lighten(f).catch(() => null);
      const { upload, error } = await startUploadAction({ siteId, size: f.size });
      if (error) return { error: `« ${f.name} » : ${error}` };
      if (!upload) { rest.push(f); continue; }
      const put = await fetch(upload.url, { method: "PUT", body: f, headers: { "Content-Type": "application/octet-stream" } }).catch(() => null);
      if (!put?.ok) return { error: `« ${f.name} » n'a pas pu être envoyé. Vérifiez la connexion et recommencez.` };
      const r = await finishUploadAction({ key: upload.key, until: upload.until, ticket: upload.ticket, name: f.name }, withPreview(meta, light));
      if (r?.error) return { error: `« ${f.name} » : ${r.error}` };
      done++;
    }
    if (rest.length || !big.length) {
      const last = new FormData();
      for (const [k, v] of meta) last.append(k, v);
      rest.forEach((f) => last.append("files", f));
      const r = await uploadDocumentsAction(prev, last);
      if (r?.error) return { error: done ? `${done} fichier(s) ajouté(s), puis : ${r.error}` : r.error };
      done += rest.length;
    }
  } catch (e) {
    console.error("[envoi]", e);
    return { error: "Envoi interrompu. Si un fichier dépasse 4 Mo, réessayez avec une version plus légère." };
  }
  return { ok: done > 1 ? `${done} fichiers ajoutés` : "Fichier ajouté" };
}

/** Sans réseau : photos et vidéos passent par la file des photos (originaux compris), les autres fichiers attendent avec leur formulaire. */
async function later(files: File[], meta: FormData, siteId: string | null): Promise<ActionState> {
  const owner = currentOwner();
  if (!owner) return { error: "Pas de réseau. Votre saisie reste à l'écran, réessayez au retour." };
  const media = siteId ? files.filter((f) => /^(image|video)\//.test(f.type) || heavy(f)) : [];
  for (const f of media) {
    const { file, name, original } = await lighten(f);
    await queueAdd({ id: crypto.randomUUID(), owner, kind: "photo", at: new Date().toISOString(), label: f.name, payload: { siteId: siteId!, description: (meta.get("description") as string) || null, file, name, original } });
  }
  const refused: string[] = [];
  for (const f of files.filter((f) => !media.includes(f))) {
    const fd = new FormData();
    for (const [k, v] of meta) fd.append(k, v);
    fd.append("files", f);
    const r = await act("document_add", { fields: fd }, `Document : ${f.name}`);
    if (r.error) refused.push(`« ${f.name} » : ${r.error}`);
  }
  return refused.length ? { error: refused.join(" ") } : { ok: KEPT };
}

function withPreview(meta: FormData, light: Prepared | null) {
  const o = light?.original;
  if (!o) return meta;
  const fd = new FormData();
  for (const [k, v] of meta) fd.append(k, v);
  fd.set("preview", new File([light.file], "apercu.jpg", { type: "image/jpeg" }));
  fd.set("media", JSON.stringify({ video: o.video, size: o.size, width: o.width, height: o.height, durationS: o.durationS }));
  return fd;
}

export function UploadForm({ siteId, clientId, folders, canShare, sites, clients }: { sites?: { id: string; name: string }[]; clients?: { id: string; name: string }[]; siteId?: string; clientId?: string; folders?: { id: string; name: string }[]; canShare: boolean }) {
  return (
    <ActionForm action={send} ownQueue submit="Envoyer">
      {siteId && <input type="hidden" name="siteId" value={siteId} />}
      {clientId && <input type="hidden" name="clientId" value={clientId} />}
      <label className="block text-sm">
        <span className="mb-1 block text-xs font-medium text-muted">Fichiers, photos, vidéos, plans (PDF, DWG, DXF), maquettes (IFC, GLB), relevés de drone (TIFF, LAS, LAZ)</span>
        <input
          type="file"
          name="files"
          multiple
          required
          accept="image/jpeg,image/png,image/webp,image/heic,.heic,video/mp4,video/quicktime,video/webm,.mov,application/pdf,.dwg,.dxf,.glb,.docx,.xlsx,.pptx,.odt,.ods,.csv,.txt,.ifc,.tif,.tiff,.las,.laz"
          className="block w-full text-sm file:mr-3 file:rounded-lg file:border file:border-line file:bg-paper file:px-3 file:py-1.5 file:text-sm"
        />
      </label>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {sites && <Select label="Chantier" name="siteId" options={sites.map((s) => ({ value: s.id, label: s.name }))} />}
        {clients && clients.length > 0 && <Select label="Client" name="clientId" options={[{ value: "", label: "Aucun" }, ...clients.map((c) => ({ value: c.id, label: c.name }))]} />}
        <Select label="Catégorie" name="kind" options={[{ value: "", label: "Selon le fichier" }, ...Object.entries(DOC_CATEGORY).map(([value, label]) => ({ value, label }))]} />
        {folders && folders.length > 0 && <Select label="Dossier" name="folderId" options={[{ value: "", label: "Aucun" }, ...folders.map((f) => ({ value: f.id, label: f.name }))]} />}
        {canShare && <Select label="Visibilité" name="visibility" options={Object.entries(VISIBILITY_LABEL).map(([value, label]) => ({ value, label }))} />}
      </div>
      <Field label="Description (facultatif)" name="description" className="mt-2" />
    </ActionForm>
  );
}
