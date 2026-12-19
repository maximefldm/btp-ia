import { requireCtx } from "@/server/auth/session";
import { listClients } from "@/server/services/clients";
import { listSites } from "@/server/services/sites";
import { searchPrices } from "@/server/services/billing";
import { ActionForm } from "@/components/action-form";
import { QuoteEditor } from "@/components/quote-editor";
import { Card, Field, PageHeader, Select, TextArea } from "@/components/ui";
import { createQuoteAction } from "@/app/_actions/billing";

export const metadata = { title: "Nouveau devis" };

export default async function NewQuote({ searchParams }: { searchParams: Promise<{ clientId?: string; siteId?: string }> }) {
  const ctx = await requireCtx();
  const { clientId, siteId } = await searchParams;
  const [clients, sites, prices] = await Promise.all([listClients(ctx, { limit: 500 }), listSites(ctx, {}), searchPrices(ctx, undefined, 500)]);
  return (
    <>
      <PageHeader title="Nouveau devis" subtitle="Numéro attribué automatiquement par le serveur." />
      <Card>
        <ActionForm action={createQuoteAction} submit="Créer le devis" className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Objet" name="title" required className="sm:col-span-3" />
            <Select label="Client" name="clientId" defaultValue={clientId} required options={clients.map((c) => ({ value: c.id, label: c.name }))} />
            <Select label="Chantier" name="siteId" defaultValue={siteId ?? ""} options={[{ value: "", label: "— Aucun —" }, ...sites.map((s) => ({ value: s.id, label: s.name }))]} />
            <Field label="Valable jusqu'au" name="validUntil" type="date" />
          </div>
          <QuoteEditor prices={prices} />
          <TextArea label="Conditions / notes" name="notes" />
        </ActionForm>
      </Card>
    </>
  );
}
