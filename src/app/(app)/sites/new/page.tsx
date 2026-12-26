import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { agencyChoices } from "@/server/services/agencies";
import { clientChoices } from "@/server/services/clients";
import { listWorkers } from "@/server/services/workers";
import { ActionForm } from "@/components/action-form";
import { Card, Field, PageHeader, Select, TextArea } from "@/components/ui";
import { createSiteAction } from "@/app/_actions/core";

export const metadata = { title: "Nouveau chantier" };

export default async function NewSite({ searchParams }: { searchParams: Promise<{ clientId?: string }> }) {
  const ctx = await requireCtx();
  requirePage(ctx, "sites.write");
  const { clientId } = await searchParams;
  const [clients, agencies, workers] = await Promise.all([clientChoices(ctx), agencyChoices(ctx), can(ctx, "team.read") ? listWorkers(ctx, { activeOnly: true }) : []]);
  return (
    <>
      <PageHeader title="Nouveau chantier" subtitle="Le dossier documentaire et le canal de discussion du chantier sont créés automatiquement." />
      <Card className="max-w-3xl">
        <ActionForm action={createSiteAction} submit="Créer le chantier" className="grid gap-3 sm:grid-cols-2">
          <Field label="Nom du chantier" name="name" required className="sm:col-span-2" />
          <Select label="Client" name="clientId" defaultValue={clientId ?? ""} options={[{ value: "", label: "— Aucun —" }, ...clients.map((c) => ({ value: c.id, label: c.name }))]} />
          <Field label="Type de travaux" name="workType" placeholder="Rénovation salle de bains…" />
          <Field label="Adresse" name="address" className="sm:col-span-2" />
          <Field label="Code postal" name="postalCode" />
          <Field label="Ville" name="city" />
          <Field label="Début" name="startDate" type="date" />
          <Field label="Fin prévue" name="endDate" type="date" />
          {workers.length > 0 && <Select label="Responsable du chantier" name="managerEmployeeId" options={[{ value: "", label: "À choisir plus tard" }, ...workers.map((w) => ({ value: w.id, label: `${w.firstName} ${w.lastName}`.trim() }))]} />}
          {agencies.length > 0 && <Select label="Établissement" name="agencyId" options={[{ value: "", label: "Aucun" }, ...agencies.map((a) => ({ value: a.id, label: a.name }))]} />}
          <Field label="Budget (€ HT)" name="budget" inputMode="decimal" />
          <TextArea label="Description" name="description" className="sm:col-span-2" />
          <TextArea label="Consignes pour les équipes" name="instructions" className="sm:col-span-2" />
        </ActionForm>
      </Card>
    </>
  );
}
