import { requireCtx } from "@/server/auth/session";
import { orNotFound, requirePage } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { searchPrices } from "@/server/services/billing";
import { getTemplate } from "@/server/services/quote-templates";
import { ActionForm } from "@/components/action-form";
import { QuoteEditor } from "@/components/quote-editor";
import { Card, Field, LinkButton, PageHeader, TextArea } from "@/components/ui";
import { deleteTemplateAction, updateTemplateAction } from "@/app/_actions/billing";

export const metadata = { title: "Modèle de devis" };

export default async function TemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  requirePage(ctx, "quotes.write");
  const t = await orNotFound(getTemplate(ctx, (await params).id));
  const prices = await searchPrices(ctx, undefined, 500);
  return (
    <>
      <PageHeader title={t.name} subtitle="Modèle de devis" actions={<><LinkButton href="/quotes/templates">Modèles</LinkButton><LinkButton href={`/quotes/new?template=${t.id}`} variant="primary">Faire un devis</LinkButton></>} />
      <Card>
        <ActionForm action={updateTemplateAction} className="space-y-4">
          <input type="hidden" name="id" value={t.id} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nom du modèle" name="name" required maxLength={120} defaultValue={t.name} />
            <Field label="Objet repris sur le devis" name="title" maxLength={300} defaultValue={t.title ?? ""} />
          </div>
          <QuoteEditor initial={t.lines} showCosts={can(ctx, "field.site.budget")} prices={prices} vatExempt={!!ctx.settings.legal?.vatExempt} defaultVat={ctx.settings.defaultVatRate ?? 20} />
          <TextArea label="Conditions / notes" name="notes" defaultValue={t.notes ?? ""} />
        </ActionForm>
      </Card>
      <ActionForm action={deleteTemplateAction} submit="Supprimer ce modèle" variant="danger" className="mt-4"><input type="hidden" name="id" value={t.id} /></ActionForm>
    </>
  );
}
