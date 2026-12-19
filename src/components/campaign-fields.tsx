import { Field, TextArea } from "@/components/ui";

type C = { name?: string; subject?: string; body?: string; segment?: { segment?: string | null; city?: string | null; statuses?: string[] } };

export function CampaignFields({ c = {} }: { c?: C }) {
  const st = c.segment?.statuses ?? ["new"];
  return (
    <div className="space-y-3">
      <Field label="Nom de la campagne" name="name" required maxLength={120} defaultValue={c.name} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Segment" name="segment" placeholder="Tous" defaultValue={c.segment?.segment ?? ""} />
        <Field label="Ville" name="city" placeholder="Toutes" defaultValue={c.segment?.city ?? ""} />
      </div>
      <fieldset>
        <legend className="mb-1 text-xs font-medium text-ink-2">Prospects visés</legend>
        <div className="flex flex-wrap gap-4 text-sm">
          {[["new", "Nouveaux"], ["contacted", "Déjà contactés (relance)"], ["replied", "Ayant répondu"]].map(([v, l]) => (
            <label key={v} className="flex items-center gap-1.5">
              <input type="checkbox" name="statuses" value={v} defaultChecked={st.includes(v)} /> {l}
            </label>
          ))}
        </div>
      </fieldset>
      <Field label="Objet" name="subject" required maxLength={150} defaultValue={c.subject} />
      <TextArea
        label="Message"
        name="body"
        required
        rows={8}
        maxLength={5000}
        defaultValue={c.body ?? "Bonjour {{contact}},\n\n"}
      />
      <p className="text-xs text-muted">Variables : {"{{nom}}"}, {"{{contact}}"}, {"{{ville}}"}. Votre nom, celui de l&apos;entreprise et un lien d&apos;opposition sont ajoutés automatiquement en bas de chaque email.</p>
    </div>
  );
}
