import type { AdChannel } from "@/server/services/ads";
import { Field, TextArea } from "@/components/ui";

type A = { name?: string; headline?: string; body?: string; keywords?: string[]; photoIds?: string[]; city?: string | null; radiusKm?: number; budgetCents?: number; days?: number; landingUrl?: string | null };
type Photo = { id: string; name: string; siteName: string | null };

function PhotoPicker({ photos, name, legend, value, optional }: { photos: Photo[]; name: string; legend: string; value?: string; optional?: boolean }) {
  return (
    <fieldset>
      <legend className="mb-1 text-xs font-medium text-ink-2">{legend}</legend>
      <div className="flex gap-2 overflow-x-auto p-1">
        {optional && (
          <label className="shrink-0">
            <input type="radio" name={name} value="" defaultChecked={!value} className="peer sr-only" />
            <span className="flex h-20 w-20 cursor-pointer items-center justify-center rounded-lg border border-line text-xs text-muted peer-checked:ring-2 peer-checked:ring-accent peer-focus-visible:outline-2">Aucune</span>
          </label>
        )}
        {photos.map((p) => (
          <label key={p.id} className="shrink-0" title={[p.name, p.siteName].filter(Boolean).join(" · ")}>
            <input type="radio" name={name} value={p.id} defaultChecked={value === p.id} className="peer sr-only" />
            {/* eslint-disable-next-line @next/next/no-img-element -- fichier privé servi avec contrôle d'accès */}
            <img src={`/api/documents/${p.id}?size=thumb`} alt={p.name} loading="lazy" className="h-20 w-20 cursor-pointer rounded-lg border border-line object-cover peer-checked:ring-2 peer-checked:ring-accent peer-focus-visible:outline-2" />
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function AdFields({ channel, a = {}, photos = [] }: { channel: AdChannel; a?: A; photos?: Photo[] }) {
  const google = channel === "google";
  const paid = google || channel === "meta";
  return (
    <div className="space-y-4">
      <input type="hidden" name="channel" value={channel} />
      <Field label="Nom (visible par vous seul)" name="name" required maxLength={100} defaultValue={a.name} placeholder="Ex. Salles de bains Boulogne" />
      {google ? (
        <>
          <TextArea label="Recherches de vos clients, une par ligne" name="keywords" rows={5} required defaultValue={a.keywords?.join("\n")} placeholder={"plombier boulogne\nfuite d'eau urgence\nrénovation salle de bains"} />
          <TextArea label="Titres : 3 à 15, un par ligne, 30 caractères maximum" name="headline" rows={5} required maxLength={600} defaultValue={a.headline} placeholder={"Plombier à Boulogne\nDevis gratuit sous 24 h\nArtisan assuré en décennale"} />
          <TextArea label="Descriptions : 2 à 4, une par ligne, 90 caractères maximum" name="body" rows={3} required maxLength={400} defaultValue={a.body} />
          <Field label="Votre site (facultatif)" name="landingUrl" type="url" placeholder="https://" defaultValue={a.landingUrl ?? ""} hint="Vide : le clic ouvre votre page de demande de devis BTP IA, et chaque demande arrive dans vos prospects." />
        </>
      ) : (
        <>
          <Field label="Titre" name="headline" required maxLength={100} defaultValue={a.headline} placeholder={channel === "leboncoin" ? "Ex. Rénovation de salle de bains, Boulogne" : "Ex. Votre salle de bains refaite en 3 semaines"} />
          <TextArea label="Texte" name="body" rows={7} required maxLength={4000} defaultValue={a.body} />
          {channel === "leboncoin" && <p className="text-xs text-muted">Leboncoin interdit téléphone, email et lien dans le texte. Votre numéro se règle dans votre compte Leboncoin.</p>}
          {channel === "facebook_group" && <p className="text-xs text-muted">Votre lien de demande de devis est ajouté à la fin du message.</p>}
        </>
      )}
      {channel === "meta" &&
        (photos.length ? (
          <>
            <PhotoPicker photos={photos} name="photo1" legend="Photo (ou « avant »)" value={a.photoIds?.[0]} />
            <PhotoPicker photos={photos} name="photo2" legend="Photo « après » (facultatif)" value={a.photoIds?.[1]} optional />
            <p className="text-xs text-muted">Demandez l&apos;accord du client avant de montrer son logement.</p>
          </>
        ) : (
          <p className="rounded-lg bg-soft px-3 py-2 text-sm text-ink-2">Aucune photo JPEG ou PNG dans vos chantiers. Ajoutez-en une depuis la fiche d&apos;un chantier, puis revenez ici.</p>
        ))}
      {paid && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Autour de (ville)" name="city" required maxLength={120} defaultValue={a.city ?? ""} placeholder="Ex. Boulogne-Billancourt 92100" />
          <Field label="Rayon (km)" name="radiusKm" type="number" min={5} max={80} required defaultValue={a.radiusKm ?? 25} />
          <Field label="Budget total (€)" name="budget" inputMode="decimal" required defaultValue={a.budgetCents ? String(a.budgetCents / 100).replace(".", ",") : ""} placeholder="Ex. 150" hint="Pour toute la durée. La diffusion s'arrête quand il est atteint." />
          <Field label="Durée (jours)" name="days" type="number" min={3} max={60} required defaultValue={a.days ?? 14} />
        </div>
      )}
    </div>
  );
}
