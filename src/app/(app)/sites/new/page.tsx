import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { agencyChoices } from "@/server/services/agencies";
import { clientChoices, clientPlaces } from "@/server/services/clients";
import { listWorkers } from "@/server/services/workers";
import { Asks } from "@/components/asks";
import { asButtons, dayChoices } from "@/lib/ask-quick";
import { today } from "@/server/services/_base";
import { ActionForm } from "@/components/action-form";
import { Card, Field, PageHeader, Select, TextArea } from "@/components/ui";
import { createSiteAction } from "@/app/_actions/core";

export const metadata = { title: "Nouveau chantier" };

export default async function NewSite({ searchParams }: { searchParams: Promise<{ clientId?: string }> }) {
  const ctx = await requireCtx();
  requirePage(ctx, "sites.write");
  const { clientId } = await searchParams;
  const [clients, places, agencies, workers] = await Promise.all([clientChoices(ctx), clientPlaces(ctx), agencyChoices(ctx), can(ctx, "team.read") ? listWorkers(ctx, { activeOnly: true }) : []]);
  return (
    <>
      <PageHeader title="Nouveau chantier" subtitle="Le dossier et la discussion du chantier se créent tout seuls." />
      <Card className="max-w-3xl">
        <ActionForm action={createSiteAction} hideSubmit>
          <Asks submit="Créer le chantier" compose={{ name: "name", from: ["workType", "clientId"] }} fill={{ from: "clientId", values: Object.fromEntries(places.map((c) => [c.id, { address: c.address ?? "", postalCode: c.postalCode ?? "", city: c.city ?? "" }])) }} asks={[
            { q: "C'est pour quel client ?", why: "Son adresse sera reprise pour le chantier.", bare: true, quick: [{ name: "clientId", options: places.slice(0, 5).map((c) => ({ value: c.id, label: c.name })), go: true }], fields: <Select label="Client" name="clientId" defaultValue={clientId ?? ""} options={[{ value: "", label: "Choisir plus tard" }, ...clients.map((c) => ({ value: c.id, label: c.name }))]} /> },
            { q: "Quels travaux ?", bare: true, quick: [{ name: "workType", options: ["Salle de bains", "Cuisine", "Peinture", "Toiture", "Électricité", "Maçonnerie", "Extension"].map((x) => ({ value: x, label: x })), go: true }], fields: <Field label="Type de travaux" name="workType" placeholder="Rénovation salle de bains…" /> },
            { q: "Comment l'appeler ?", why: "Je propose un nom, changez-le si vous voulez.", bare: true, fields: <Field label="Nom du chantier" name="name" required /> },
            { q: "Où est-il ?", fields: <><Field label="Adresse" name="address" className="sm:col-span-2" /><Field label="Code postal" name="postalCode" inputMode="numeric" /><Field label="Ville" name="city" /></> },
            { q: "Quand commence-t-il ?", why: "À peu près suffit. Les dates se décalent d'un geste.", quick: [{ name: "startDate", options: dayChoices(today()) }], fields: <><Field label="Début" name="startDate" type="date" /><Field label="Fin prévue" name="endDate" type="date" /></> },
            ...(workers.length > 1 ? [{ q: "Qui s'en occupe ?", bare: true, quick: [asButtons("managerEmployeeId", workers.map((w) => ({ value: w.id, label: `${w.firstName} ${w.lastName}`.trim() })))], fields: <Select label="Responsable du chantier" name="managerEmployeeId" options={[{ value: "", label: "À choisir plus tard" }, ...workers.map((w) => ({ value: w.id, label: `${w.firstName} ${w.lastName}`.trim() }))]} /> }] : []),
            { q: "Autre chose à savoir ?", why: "Rien n'est obligatoire.", fields: <><Field label="Budget (€ HT)" name="budget" inputMode="decimal" />{agencies.length > 0 && <Select label="Établissement" name="agencyId" options={[{ value: "", label: "Aucun" }, ...agencies.map((a) => ({ value: a.id, label: a.name }))]} />}<TextArea label="Description" name="description" className="sm:col-span-2" /><TextArea label="Consignes pour les équipes" name="instructions" className="sm:col-span-2" /></> },
          ]} />
        </ActionForm>
      </Card>
    </>
  );
}
