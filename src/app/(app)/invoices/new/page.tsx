import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { requirePerm } from "@/server/permissions";
import { clientChoices } from "@/server/services/clients";
import { listSites } from "@/server/services/sites";
import { searchPrices } from "@/server/services/billing";
import { Asks } from "@/components/asks";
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
        <ActionForm action={createInvoiceAction} hideSubmit>
          <Asks submit="Créer le brouillon" asks={[
            { q: "Qui doit la payer ?", quick: [{ name: "clientId", options: clients.slice(0, 5).map((c) => ({ value: c.id, label: c.name })), go: true }], fields: <ClientPicker clients={clients.map((c) => ({ id: c.id, name: c.name }))} defaultValue={clientId} canCreate={false} /> },
            { q: "Pour quel travail ?", bare: true, fields: <Field label="Objet" name="title" placeholder="Dépannage chauffe-eau" required /> },
            { q: "Combien ?", any: { in: "[aria-label^='Désignation']", say: "Écrivez au moins une ligne : ce que vous avez fait, et son prix." }, why: "Tapez les premières lettres : vos prix se remplissent tout seuls.", fields: <div className="space-y-4 sm:col-span-2"><QuoteEditor withDetails={false} prices={prices} vatExempt={!!ctx.settings.legal?.vatExempt} defaultVat={ctx.settings.defaultVatRate ?? 20} />{!ctx.settings.legal?.vatExempt && <ReverseCharge />}</div> },
            { q: "Autre chose à préciser ?", why: `Rien n'est obligatoire. Sans date, le client a ${ctx.settings.paymentTermsDays ?? 30} jours pour payer.`, fields: <><Select label="Chantier" name="siteId" defaultValue="" options={[{ value: "", label: "Aucun" }, ...sites.map((s) => ({ value: s.id, label: s.name }))]} /><Field label="Échéance" name="dueDate" type="date" /><TextArea label="Notes" name="notes" className="sm:col-span-2" /></> },
          ]} />
        </ActionForm>
      </Card>
    </>
  );
}
