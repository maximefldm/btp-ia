import { Field, Select, TextArea } from "./ui";
import { BUILDING_KINDS } from "@/lib/passport";

type Building = { name: string; kind: string; clientId: string | null; address: string | null; postalCode: string | null; city: string | null; builtYear: number | null; surfaceM2: number | null; cadastralRef: string | null; notes: string | null };
export function BuildingFields({ b, clients }: { b?: Building; clients: { value: string; label: string }[] }) {
  return (
    <>
      <Field label="Nom" name="name" required maxLength={200} defaultValue={b?.name} placeholder="Maison Martin, 12 rue des Lilas" className="col-span-2" />
      <Select label="Type" name="kind" defaultValue={b?.kind ?? "house"} options={Object.entries(BUILDING_KINDS).map(([value, label]) => ({ value, label }))} />
      {clients.length > 0 ? <Select label="Client" name="clientId" defaultValue={b?.clientId ?? ""} options={[{ value: "", label: "Aucun" }, ...clients]} /> : b?.clientId ? <input type="hidden" name="clientId" value={b.clientId} /> : <span />}
      <Field label="Adresse" name="address" maxLength={300} defaultValue={b?.address ?? ""} className="col-span-2" />
      <Field label="Code postal" name="postalCode" maxLength={12} defaultValue={b?.postalCode ?? ""} />
      <Field label="Ville" name="city" maxLength={120} defaultValue={b?.city ?? ""} />
      <Field label="Année de construction" name="builtYear" inputMode="numeric" defaultValue={b?.builtYear ?? ""} />
      <Field label="Surface (m²)" name="surfaceM2" inputMode="decimal" defaultValue={b?.surfaceM2 ?? ""} />
      <Field label="Référence cadastrale" name="cadastralRef" maxLength={60} defaultValue={b?.cadastralRef ?? ""} className="col-span-2" />
      <TextArea label="Notes internes" name="notes" rows={2} defaultValue={b?.notes ?? ""} className="col-span-2" />
    </>
  );
}
