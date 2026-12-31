import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { Asks } from "@/components/asks";
import { CompanyField } from "@/components/company-field";
import { ActionForm } from "@/components/action-form";
import { Card, Field, PageHeader, Select, TextArea } from "@/components/ui";
import { createClientAction } from "@/app/_actions/core";

export const metadata = { title: "Nouveau client" };

export default async function NewClient() {
  requirePage(await requireCtx(), "clients.write");
  return (
    <>
      <PageHeader title="Nouveau client" />
      <Card className="max-w-3xl">
        <ActionForm action={createClientAction} hideSubmit>
          <Asks submit="Créer le client" asks={[
            { q: "Un particulier ou un professionnel ?", bare: true, quick: [{ name: "kind", options: [{ value: "individual", label: "Un particulier" }, { value: "company", label: "Un professionnel" }], only: true, go: true }], fields: <Select label="Type" name="kind" options={[{ value: "individual", label: "Particulier" }, { value: "company", label: "Professionnel" }]} /> },
            { q: "Comment s'appelle-t-il ?", why: "Pour un professionnel, je cherche son adresse et son SIRET.", bare: true, fields: <CompanyField label="Nom" name="name" /> },
            { q: "Comment le joindre ?", why: "L'email sert à lui envoyer ses devis, le téléphone à reconnaître ses appels.", fields: <><Field label="Téléphone" name="phone" type="tel" /><Field label="Email" name="email" type="email" /></> },
            { q: "Quelle adresse ?", fields: <><Field label="Adresse" name="address" className="sm:col-span-2" /><Field label="Code postal" name="postalCode" inputMode="numeric" /><Field label="Ville" name="city" /></> },
            { q: "Et pour ses factures ?", when: { name: "kind", is: ["company"] }, fields: <><Field label="Contact" name="contactName" /><Field label="SIREN / SIRET (entreprise)" name="siret" inputMode="numeric" /><Field label="N° TVA intracommunautaire" name="vatNumber" /></> },
            { q: "Autre chose à savoir ?", why: "Rien n'est obligatoire.", fields: <><Select label="Statut" name="status" options={[{ value: "client", label: "Client" }, { value: "prospect", label: "Prospect" }]} /><TextArea label="Notes" name="notes" className="sm:col-span-2" /></> },
          ]} />
        </ActionForm>
      </Card>
    </>
  );
}
