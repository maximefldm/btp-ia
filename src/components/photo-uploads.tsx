"use client";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { CloudUpload } from "lucide-react";
import { UPLOAD_EVENT, dropOriginal, uploadProgress, wholeFile } from "@/lib/offline/originals";
import { currentOwner } from "@/lib/offline/owner";
import { QUEUE_EVENT, queueAll, type QueuedOp } from "@/lib/offline/store";

type Photo = Extract<QueuedOp, { kind: "photo" }>;
type Original = Extract<QueuedOp, { kind: "original" }>;
const none: ReadonlyMap<string, number> = new Map();

/** Photos de ce chantier encore sur l'appareil : pas parties, ou dont l'original est en route. */
export function useUploads(siteId?: string) {
  const router = useRouter();
  const [ops, setOps] = useState<(Photo | Original)[]>([]);
  const progress = useSyncExternalStore((f) => { window.addEventListener(UPLOAD_EVENT, f); return () => window.removeEventListener(UPLOAD_EVENT, f); }, uploadProgress, () => none);
  useEffect(() => {
    let before = 0;
    const look = () => void queueAll().then((all) => {
      const mine = all.filter((o): o is Photo | Original => (o.kind === "photo" || o.kind === "original") && o.owner === currentOwner() && (!siteId || o.payload.siteId === siteId));
      setOps(mine);
      // Une photo vient d'arriver au serveur : la page la montre à sa place définitive.
      const waiting = mine.filter((o) => o.kind === "photo").length;
      if (waiting < before) router.refresh();
      before = waiting;
    }, () => {});
    const done = (e: Event) => { if ((e as CustomEvent).detail?.done) router.refresh(); };
    const start = setTimeout(look, 0);
    window.addEventListener(QUEUE_EVENT, look);
    window.addEventListener(UPLOAD_EVENT, done);
    return () => { clearTimeout(start); window.removeEventListener(QUEUE_EVENT, look); window.removeEventListener(UPLOAD_EVENT, done); };
  }, [siteId, router]);
  const waiting = useMemo(() => ops.filter((o): o is Photo => o.kind === "photo"), [ops]);
  const originals = useMemo(() => ops.filter((o): o is Original => o.kind === "original"), [ops]);
  return { waiting, originals, progress };
}

const mb = (b: number) => `${Math.max(1, Math.round(b / 1024 / 1024))} Mo`;

/** Ce qui est en route, et les originaux que le serveur n'a pas pu prendre : la personne les récupère avant de les retirer. */
export function UploadStatus({ siteId }: { siteId?: string }) {
  const { waiting, originals, progress } = useUploads(siteId);
  const [busy, setBusy] = useState<string | null>(null);
  const refused = originals.filter((o) => o.payload.refused), moving = originals.filter((o) => !o.payload.refused);
  if (!waiting.length && !originals.length) return null;
  const total = moving.reduce((n, o) => n + o.payload.original.size, 0), sent = moving.reduce((n, o) => n + o.payload.original.size * (progress.get(o.payload.documentId) ?? 0), 0);

  async function save(o: Original) {
    setBusy(o.id);
    try {
      const url = URL.createObjectURL(await wholeFile(o.payload.original)), a = document.createElement("a");
      a.href = url;
      a.download = o.payload.original.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } finally {
      setBusy(null);
    }
  }
  return (
    <section aria-label="Envoi des photos" className="mb-4 space-y-3">
      {(waiting.length > 0 || moving.length > 0) && (
        <div role="status" className="rounded-xl border border-accent-line bg-accent-soft px-4 py-3 text-sm">
          <p className="flex items-center gap-2.5"><CloudUpload size={18} aria-hidden className="shrink-0 text-accent" /><span>{waiting.length > 0 ? <><b className="font-semibold">{waiting.length} photo{waiting.length > 1 ? "s" : ""} à envoyer.</b> Elles partent dès qu&apos;il y a du réseau.</> : <><b className="font-semibold">{moving.length} original{moving.length > 1 ? "aux" : ""} en route</b>, {mb(sent)} sur {mb(total)}. Vous pouvez continuer à travailler.</>}</span></p>
          {total > 0 && <progress aria-label="Originaux envoyés" value={sent} max={total} className="mt-2.5 block h-1.5 w-full overflow-hidden rounded-full [&::-moz-progress-bar]:bg-brand [&::-webkit-progress-bar]:bg-track [&::-webkit-progress-value]:bg-brand" />}
        </div>
      )}
      {refused.map((o) => (
        <div key={o.id} role="alert" className="rounded-xl border border-warn-line bg-warn-soft px-4 py-3 text-sm">
          <p><b className="font-semibold">{o.payload.original.name}</b> est resté sur cet appareil. {o.payload.refused}.</p>
          <p className="mt-2 flex flex-wrap gap-2">
            <button type="button" disabled={busy === o.id} onClick={() => void save(o)} className="press rounded-lg border border-line-2 bg-paper px-3 py-1.5 text-[13px] font-medium">{busy === o.id ? "Un instant…" : "Enregistrer le fichier"}</button>
            <button type="button" onClick={() => { if (window.confirm("Retirer l'original de cet appareil ? Il ne pourra plus être récupéré ici.")) void dropOriginal(o); }} className="press rounded-lg px-3 py-1.5 text-[13px] font-medium text-danger">Retirer</button>
          </p>
        </div>
      ))}
    </section>
  );
}
