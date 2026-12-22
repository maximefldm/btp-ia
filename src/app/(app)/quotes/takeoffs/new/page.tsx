import { requireCtx } from "@/server/auth/session";
import { searchPrices } from "@/server/services/billing";
import { listSites } from "@/server/services/sites";
import { ActionForm } from "@/components/action-form";
import { TakeoffEditor } from "@/components/takeoff-editor";
import { Card, Field, PageHeader, Select, TextArea } from "@/components/ui";
import { saveTakeoffAction } from "@/app/_actions/trades";

export const metadata = { title: "Nouveau métré" };

export default async function NewTakeoff({ searchParams }: { searchParams: Promise<{ siteId?: string }> }) {
  const ctx = await requireCtx();
  const { siteId } = await searchParams;
  const [sites, prices] = await Promise.all([listSites(ctx, {}), searchPrices(ctx, undefined, 500)]);
  return (
    <>
      <PageHeader title="Nouveau métré" />
      <Card>
        <ActionForm action={saveTakeoffAction} submit="Enregistrer le métré" className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nom" name="name" required maxLength={200} placeholder="Extension Bernard, gros œuvre" />
            <Select label="Chantier" name="siteId" defaultValue={siteId ?? ""} options={[{ value: "", label: "— Aucun —" }, ...sites.map((s) => ({ value: s.id, label: s.name }))]} />
          </div>
          <TakeoffEditor prices={prices} />
          <TextArea label="Notes (cotes à vérifier, hypothèses)" name="notes" maxLength={5000} />
        </ActionForm>
      </Card>
    </>
  );
}
