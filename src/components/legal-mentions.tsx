import Link from "@/components/link";
import type { DocLegal } from "@/server/db/schema";
import { isEnergy, type MentionInput, type Missing } from "@/lib/legal-mentions";
import { Field, Select } from "@/components/ui";

/** Mentions obligatoires absentes, avec l'endroit où les écrire. */
export function MissingMentions({ list, clientId, admin }: { list: Missing[]; clientId: string; admin: boolean }) {
  if (!list.length) return null;
  const blocked = list.some((m) => m.blocks);
  return (
    <section aria-label="Mentions à compléter" className="mb-4 rounded-lg border border-warn-line bg-warn-soft px-3 py-2 text-sm">
      <p className="font-medium text-warn">{blocked ? "À compléter avant d'émettre" : "Mentions légales à compléter"}</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5">
        {list.map((m) => (
          <li key={m.text}>
            {m.text}
            {m.where === "settings" && (admin ? <> · <Link href="/settings#mentions" className="underline">Paramètres</Link></> : " (demandez à la direction)")}
            {m.where === "client" && <> · <Link href={`/clients/${clientId}`} className="underline">Fiche client</Link></>}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Mentions propres à un devis. */
export function QuoteLegalFields({ doc, mention }: { doc: DocLegal; mention: Pick<MentionInput, "lines" | "reverseCharge"> & { vatExempt: boolean } }) {
  const low = !mention.vatExempt && !mention.reverseCharge && mention.lines.some((l) => l.vatRate === 10 || l.vatRate === 5.5);
  return (
    <div className="space-y-3">
      {low && (
        <>
          <Select label="TVA à 10 ou 5,5 %" name="vatCase" required defaultValue={doc.vatCase ?? ""} options={[{ value: "", label: "Choisir" }, { value: "housing", label: "Logement de plus de 2 ans" }, { value: "other", label: "Autre cas" }]} />
          <p className="text-xs text-muted">Le client le certifie en signant. Il n&apos;y a plus d&apos;attestation à remplir.</p>
          <Field label="Autre cas : lequel ?" name="vatReason" maxLength={200} defaultValue={doc.vatReason ?? ""} />
        </>
      )}
      <Field label="Début et durée des travaux" name="schedule" maxLength={200} placeholder="Dès le 15 mars, 3 semaines" defaultValue={doc.schedule ?? ""} />
      <Field label="Déchets : quantité" name="wasteQuantity" maxLength={120} placeholder="2 m³ de gravats" defaultValue={doc.wasteQuantity ?? ""} />
      <Field label="Déchets : coût" name="wasteCost" maxLength={120} placeholder="180 € HT, compris" defaultValue={doc.wasteCost ?? ""} />
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="energy" value="1" defaultChecked={isEnergy({ doc, lines: mention.lines })} className="mt-1" /> Travaux de rénovation énergétique</label>
      <Field label="Sous-traitants" name="subcontractors" maxLength={500} placeholder="Nom, travaux confiés, RGE ou non" hint="Vide = aucun." defaultValue={doc.subcontractors ?? ""} />
    </div>
  );
}
