import { Field, Select, TextArea } from "@/components/ui";

type C = Partial<Record<"kind" | "status" | "name" | "contactName" | "email" | "phone" | "address" | "city" | "postalCode" | "siret" | "vatNumber" | "notes", string | null>>;
export function ClientFields({ c = {} }: { c?: C }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Nom" name="name" defaultValue={c.name ?? ""} required className="sm:col-span-2" />
      <Select label="Type" name="kind" defaultValue={c.kind ?? "individual"} options={[{ value: "individual", label: "Particulier" }, { value: "company", label: "Professionnel" }]} />
      <Select label="Statut" name="status" defaultValue={c.status ?? "client"} options={[{ value: "client", label: "Client" }, { value: "prospect", label: "Prospect" }]} />
      <Field label="Contact" name="contactName" defaultValue={c.contactName ?? ""} />
      <Field label="Téléphone" name="phone" type="tel" defaultValue={c.phone ?? ""} />
      <Field label="Email" name="email" type="email" defaultValue={c.email ?? ""} className="sm:col-span-2" />
      <Field label="Adresse" name="address" defaultValue={c.address ?? ""} className="sm:col-span-2" />
      <Field label="Code postal" name="postalCode" defaultValue={c.postalCode ?? ""} />
      <Field label="Ville" name="city" defaultValue={c.city ?? ""} />
      <Field label="SIREN / SIRET (entreprise)" name="siret" inputMode="numeric" defaultValue={c.siret ?? ""} hint="Requis pour la facture électronique entre entreprises" />
      <Field label="N° TVA intracommunautaire" name="vatNumber" defaultValue={c.vatNumber ?? ""} />
      <TextArea label="Notes" name="notes" defaultValue={c.notes ?? ""} className="sm:col-span-2" />
    </div>
  );
}
