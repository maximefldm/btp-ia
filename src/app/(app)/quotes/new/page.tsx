import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { clientChoices } from "@/server/services/clients";
import { listSites } from "@/server/services/sites";
import { searchPrices } from "@/server/services/billing";
import { ActionForm } from "@/components/action-form";
import { ClientPicker } from "@/components/client-picker";
import { ReverseCharge } from "@/components/reverse-charge";
import { QuoteEditor } from "@/components/quote-editor";
import { Card, Field, PageHeader, Select, TextArea } from "@/components/ui";
import { createQuoteAction } from "@/app/_actions/billing";

export const metadata = { title: "Nouveau devis" };

export default async function NewQuote({ searchParams }: { searchParams: Promise<{ clientId?: string; siteId?: string }> }) {
  const ctx = await requireCtx();
  requirePage(ctx, "quotes.write");
  const { clientId, siteId } = await searchParams;
  const [clients, sites, prices] = await Promise.all([clientChoices(ctx), listSites(ctx, {}), searchPrices(ctx, undefined, 500)]);
  return (
    <>
      <PageHeader title="Nouveau devis" />
      <Card>
        <ActionForm action={createQuoteAction} submit="Créer le devis" className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Objet" name="title" placeholder="Rénovation de la salle de bains" required className="sm:col-span-3" />
            <ClientPicker clients={clients.map((c) => ({ id: c.id, name: c.name }))} defaultValue={clientId ?? sites.find((s) => s.id === siteId)?.clientId ?? undefined} canCreate={can(ctx, "clients.write")} />
            <Select label="Chantier" name="siteId" defaultValue={siteId ?? ""} options={[{ value: "", label: "— Aucun —" }, ...sites.map((s) => ({ value: s.id, label: s.name }))]} />
            <Field label="Valable jusqu'au" name="validUntil" type="date" hint="30 jours si vide" />
          </div>
          <QuoteEditor prices={prices} vatExempt={!!ctx.settings.legal?.vatExempt} defaultVat={ctx.settings.defaultVatRate ?? 20} />
          {!ctx.settings.legal?.vatExempt && <ReverseCharge />}
          <TextArea label="Conditions / notes" name="notes" />
        </ActionForm>
      </Card>
    </>
  );
}
