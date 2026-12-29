import { Field, Select, TextArea } from "@/components/ui";

type P = { kind?: string; name?: string; contactName?: string | null; email?: string | null; phone?: string | null; city?: string | null; segment?: string | null; legalBasis?: string; consentAt?: Date | null; consentSource?: string | null; notes?: string | null; nextActionAt?: Date | null };

/** Champs d'une fiche prospect : uniquement les données utiles à la prospection. */
export function ProspectFields({ p = {} }: { p?: P }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Nom (entreprise ou personne)" name="name" required maxLength={200} defaultValue={p.name} />
      <Select label="Type" name="kind" defaultValue={p.kind ?? "company"} options={[{ value: "company", label: "Professionnel" }, { value: "individual", label: "Particulier" }]} />
      <Field label="Contact" name="contactName" defaultValue={p.contactName ?? ""} />
      <Field label="Email" name="email" type="email" defaultValue={p.email ?? ""} />
      <Field label="Téléphone" name="phone" type="tel" defaultValue={p.phone ?? ""} />
      <Field label="Ville" name="city" defaultValue={p.city ?? ""} />
      <Field label="Segment" name="segment" placeholder="Ex. syndic, architecte" defaultValue={p.segment ?? ""} />
      <Select
        label="Base légale"
        name="legalBasis"
        defaultValue={p.legalBasis ?? "legitimate_interest"}
        options={[
          { value: "legitimate_interest", label: "Intérêt légitime (professionnel)" },
          { value: "consent", label: "Consentement recueilli" },
          { value: "request", label: "Demande reçue (réponse seulement)" },
        ]}
      />
      <Field label="Accord donné le" name="consentAt" type="date" defaultValue={p.consentAt ? p.consentAt.toISOString().slice(0, 10) : ""} />
      <Field label="Comment l'accord a été donné" name="consentSource" maxLength={300} placeholder="Ex. formulaire du site, salon du 12/03" hint="Obligatoires pour une campagne email ou pour appeler un particulier. Pour un appel, l'accord vaut un an." defaultValue={p.consentSource ?? ""} />
      <Field label="Prochaine action le" name="nextActionAt" type="date" defaultValue={p.nextActionAt ? p.nextActionAt.toISOString().slice(0, 10) : ""} />
      <TextArea label="Notes" name="notes" rows={2} maxLength={4000} defaultValue={p.notes ?? ""} className="sm:col-span-2" />
    </div>
  );
}
