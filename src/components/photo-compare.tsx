import Link from "@/components/link";
import type { ZonesView } from "@/server/services/quality";
import { CONFIDENCE, PHOTO_LIMIT, POINT_KINDS } from "@/lib/quality";
import { dateFr } from "@/lib/format";
import { compareReferenceAction, compareTimeAction, deleteZoneAction, reviewComparisonAction, saveZoneAction, setZonePhotosAction } from "@/app/_actions/followup";
import { ActionForm } from "./action-form";
import { Badge, Card, Empty, Field, Select, TextArea } from "./ui";
import { ZonePhoto } from "./zone-photo";

const small = "press rounded-md border border-line-2 px-2.5 py-1.5 text-[13px] font-medium hover:bg-soft";
type Photo = ZonesView["loose"][number];
const shot = (p: Photo) => p.takenAt ?? p.createdAt;

const Thumb = ({ p, size = "h-24 w-32" }: { p: Photo; size?: string }) => (
  <Link href={`/documents/${p.id}`} className="block shrink-0">
    {/* eslint-disable-next-line @next/next/no-img-element -- fichier privé servi après contrôle d'accès */}
    <img src={`/api/documents/${p.id}?size=thumb`} alt={p.name} loading="lazy" className={`${size} rounded-lg border border-line object-cover`} />
    <span className="mt-1 block text-center text-xs text-ink-2">{dateFr(shot(p))}{p.takenAt ? "" : " (reçue)"}</span>
  </Link>
);

/** Endroits suivis : leurs photos dans l'ordre du temps, puis la comparaison par l'IA. */
export function ZoneList({ view, siteId, can }: { view: ZonesView; siteId: string; can: { write: boolean; manage: boolean } }) {
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[1fr_320px]">
      <div className="space-y-4">
        {view.zones.map((z) => (
          <Card key={z.id} title={z.name} count={z.photos.length}>
            {z.expected && <p className="mb-3 text-sm"><b className="font-semibold">Demandé :</b> {z.expected}</p>}
            {z.photos.length ? <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-2">{z.photos.map((p) => <Thumb key={p.id} p={p} />)}</div> : <p className="text-sm text-ink-2">Pas encore de photo ici.</p>}
            {can.write && (
              <div className="mt-3 space-y-2">
                <ZonePhoto siteId={siteId} zoneId={z.id} zoneName={z.name} />
                {z.photos.length > 1 && (
                  <ActionForm action={compareTimeAction} submit="Comparer dans le temps" variant="secondary">
                    <input type="hidden" name="siteId" value={siteId} /><input type="hidden" name="zoneId" value={z.id} />
                  </ActionForm>
                )}
                <details>
                  <summary className="cursor-pointer text-sm font-medium text-accent">Modifier</summary>
                  <ActionForm action={saveZoneAction} offline={{ form: "zone_save", label: `Endroit : ${z.name}` }} className="mt-2 max-w-xl space-y-2" variant="secondary">
                    <input type="hidden" name="siteId" value={siteId} /><input type="hidden" name="id" value={z.id} />
                    <Field label="Nom" name="name" required maxLength={120} defaultValue={z.name} />
                    <TextArea label="Ce qui est demandé" name="expected" rows={2} maxLength={4000} defaultValue={z.expected ?? ""} />
                  </ActionForm>
                  {can.manage && <ActionForm action={deleteZoneAction} submit="Retirer cet endroit" variant="danger"><input type="hidden" name="id" value={z.id} /></ActionForm>}
                </details>
              </div>
            )}
          </Card>
        ))}
        {!view.zones.length && <Card><Empty>Créez un endroit à suivre (salle de bains, façade nord…) et prenez-y une photo à chaque étape.</Empty></Card>}
      </div>
      {can.write && (
        <div className="space-y-4">
          <Card title="Nouvel endroit">
            <ActionForm action={saveZoneAction} offline={{ form: "zone_save", label: "Nouvel endroit" }} submit="Ajouter" className="space-y-2">
              <input type="hidden" name="siteId" value={siteId} />
              <Field label="Nom" name="name" required maxLength={120} placeholder="Salle de bains, étage" />
              <TextArea label="Ce qui est demandé (facultatif)" name="expected" rows={2} maxLength={4000} placeholder="Receveur 90 × 120, faïence blanche jusqu'au plafond" />
            </ActionForm>
          </Card>
          {view.zones.length > 0 && view.loose.length > 0 && (
            <Card title="Ranger des photos">
              <ActionForm action={setZonePhotosAction} submit="Ranger" className="space-y-2">
                <input type="hidden" name="siteId" value={siteId} />
                <Select label="Endroit" name="zoneId" options={view.zones.map((z) => ({ value: z.id, label: z.name }))} />
                <fieldset>
                  <legend className="mb-1 text-xs font-medium text-ink-2">Photos sans endroit</legend>
                  <div className="grid max-h-72 grid-cols-3 gap-2 overflow-auto">
                    {view.loose.slice(0, 60).map((p) => (
                      <label key={p.id} className="relative block cursor-pointer">
                        <input type="checkbox" name="photoIds" value={p.id} aria-label={`${p.name}, ${dateFr(shot(p))}`} className="absolute left-1.5 top-1.5 h-5 w-5 accent-[var(--color-brand)]" />
                        {/* eslint-disable-next-line @next/next/no-img-element -- fichier privé servi après contrôle d'accès */}
                        <img src={`/api/documents/${p.id}?size=thumb`} alt="" loading="lazy" className="aspect-square w-full rounded-lg border border-line object-cover" />
                      </label>
                    ))}
                  </div>
                </fieldset>
              </ActionForm>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}

/** Une photo face à un document ou à une consigne écrite. */
export function ReferenceForm({ siteId, photos, documents, initial }: { siteId: string; photos: { value: string; label: string }[]; documents: { value: string; label: string }[]; initial?: string }) {
  if (!photos.length) return <Empty>Ajoutez d&apos;abord une photo au chantier.</Empty>;
  return (
    <ActionForm action={compareReferenceAction} submit="Comparer" className="space-y-3">
      <input type="hidden" name="siteId" value={siteId} />
      <Select label="Photo" name="photoId" options={photos} defaultValue={initial} />
      <Select label="Document" name="referenceId" options={[{ value: "", label: "— Aucun, j'écris la consigne —" }, ...documents]} />
      <TextArea label="Consigne" name="instruction" rows={3} maxLength={4000} placeholder="Prises à 30 cm du sol, deux par mur" />
    </ActionForm>
  );
}

/** Comparaisons faites : ce que l'IA a vu, avec quelle confiance, et la décision d'une personne. */
export function ComparisonList({ rows, manage }: { rows: ZonesView["comparisons"]; manage: boolean }) {
  if (!rows.length) return <Empty>Aucune comparaison pour l&apos;instant.</Empty>;
  return (
    <>
      <p className="mb-3 text-sm font-medium">{PHOTO_LIMIT}</p>
      <ul className="divide-y divide-line">
        {rows.map((c) => (
          <li key={c.id} className="py-4 first:pt-0 last:pb-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-[15px] font-semibold tracking-normal">{c.kind === "time" ? `${c.zoneName ?? "Photos"} dans le temps` : c.referenceName ?? "Consigne écrite"}</h3>
              <Badge tone="blue">Lu par l&apos;IA</Badge>
              {c.reviewedAt ? <Badge tone="green">Relu</Badge> : <Badge tone="amber">À relire</Badge>}
              <span className="text-[13px] text-ink-2">{dateFr(c.createdAt)}{c.author ? `, ${c.author}` : ""}</span>
            </div>
            <div className="mt-2 flex gap-3 overflow-x-auto pb-1">{c.photos.map((p) => <Thumb key={p.id} p={p} size="h-28 w-36" />)}</div>
            <p className="mt-2 text-sm [overflow-wrap:anywhere]">{c.summary}</p>
            {c.instruction && <p className="mt-1 text-[13px] text-ink-2 [overflow-wrap:anywhere]">Consigne : {c.instruction}</p>}
            <ul className="mt-3 grid gap-2 md:grid-cols-2">
              {c.points.map((p, i) => (
                <li key={i} className="min-w-0 rounded-lg bg-soft p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-1.5"><Badge tone={POINT_KINDS[p.kind].tone}>{POINT_KINDS[p.kind].label}</Badge><Badge tone={CONFIDENCE[p.confidence].tone}>{CONFIDENCE[p.confidence].label}</Badge></div>
                  <p className="mt-1.5 font-semibold [overflow-wrap:anywhere]">{p.title}</p>
                  <p className="mt-0.5 [overflow-wrap:anywhere]">{p.detail}</p>
                  {p.location && <p className="mt-1 text-[13px] text-ink-2">Où : {p.location}</p>}
                  {p.quote && <p className="mt-1 text-[13px] text-ink-2">Demandé : « {p.quote} »{p.quoteFound === null && " (lu sur un plan, à vérifier)"}</p>}
                  {p.defectId ? <p className="mt-2 text-[13px] font-medium text-ok">Réserve créée</p> : manage && ["worse", "new", "missing", "different", "unclear"].includes(p.kind) && (
                    <ActionForm action={reviewComparisonAction} hideSubmit className="mt-2">
                      <input type="hidden" name="id" value={c.id} /><input type="hidden" name="point" value={i} />
                      <button className={small}>Créer une réserve</button>
                    </ActionForm>
                  )}
                </li>
              ))}
            </ul>
            {c.unsure && <p className="mt-2 text-sm"><b className="font-semibold">Non visible :</b> {c.unsure}</p>}
            {manage && !c.reviewedAt && (
              <ActionForm action={reviewComparisonAction} hideSubmit className="mt-2"><input type="hidden" name="id" value={c.id} /><button className={small}>J&apos;ai vérifié sur place</button></ActionForm>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
