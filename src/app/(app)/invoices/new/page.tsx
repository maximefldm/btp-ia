import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { requirePerm } from "@/server/permissions";
import { clientChoices } from "@/server/services/clients";
import { listSites } from "@/server/services/sites";
import { searchPrices } from "@/server/services/billing";
import { ActionForm } from "@/components/action-form";
import { ClientPicker } from "@/components/client-picker";
import { ReverseCharge } from "@/components/reverse-charge";
import { QuoteEditor } from "@/components/quote-editor";
import { Card, Field, PageHeader, Select, TextArea } from "@/components/ui";
import { createInvoiceAction } from "@/app/_actions/billing";

export const metadata = { title: "Nouvelle facture" };

export default async function NewInvoice({ searchParams }: { searchParams: Promise<{ clientId?: string }> }) {
  const ctx = await requireCtx();
  requirePage(ctx, "invoices.write");
  requirePerm(ctx, "invoices.write");
  const { clientId } = await searchParams;
  const [clients, sites, prices] = await Promise.all([clientChoices(ctx), listSites(ctx, {}), searchPrices(ctx, undefined, 500)]);
  return (
    <>
      <PageHeader title="Nouvelle facture" subtitle="Enregistrée en brouillon : vous la relisez avant de l'émettre." />
      <Card>
        <ActionForm action={createInvoiceAction} submit="Créer le brouillon" className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Objet" name="title" placeholder="Dépannage chauffe-eau" required className="sm:col-span-3" />
            <ClientPicker clients={clients.map((c) => ({ id: c.id, name: c.name }))} defaultValue={clientId} canCreate={false} />
            <Select label="Chantier" name="siteId" defaultValue="" options={[{ value: "", label: "— Aucun —" }, ...sites.map((s) => ({ value: s.id, label: s.name }))]} />
            <Field label="Échéance" name="dueDate" type="date" hint={`${ctx.settings.paymentTermsDays ?? 30} jours si vide`} />
          </div>
          <QuoteEditor withDetails={false} prices={prices} vatExempt={!!ctx.settings.legal?.vatExempt} defaultVat={ctx.settings.defaultVatRate ?? 20} />
          {!ctx.settings.legal?.vatExempt && <ReverseCharge />}
          <TextArea label="Notes" name="notes" />
        </ActionForm>
      </Card>
    </>
  );
}
