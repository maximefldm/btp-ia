import Link from "@/components/link";
import { listOpportunities, seesOpportunities } from "@/server/services/crm";
import { listTemplates } from "@/server/services/quote-templates";
import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { clientChoices } from "@/server/services/clients";
import { listSites } from "@/server/services/sites";
import { searchPrices } from "@/server/services/billing";
import { Asks } from "@/components/asks";
import { ActionForm } from "@/components/action-form";
import { ClientPicker } from "@/components/client-picker";
import { ReverseCharge } from "@/components/reverse-charge";
import { QuoteEditor } from "@/components/quote-editor";
import { Card, Field, PageHeader, Select, TextArea } from "@/components/ui";
import { createQuoteAction } from "@/app/_actions/billing";

export const metadata = { title: "Nouveau devis" };

export default async function NewQuote({ searchParams }: { searchParams: Promise<{ clientId?: string; siteId?: string; template?: string; opportunityId?: string }> }) {
  const ctx = await requireCtx();
  requirePage(ctx, "quotes.write");
  const { clientId, siteId, template, opportunityId } = await searchParams;
  const [clients, sites, prices, templates] = await Promise.all([clientChoices(ctx), listSites(ctx, {}), searchPrices(ctx, undefined, 500), listTemplates(ctx)]);
  const t = templates.find((x) => x.id === template);
  const opportunity = opportunityId && clientId && seesOpportunities(ctx) ? (await listOpportunities(ctx, { clientId })).find((o) => o.id === opportunityId) : undefined;
  const link = (id: string) => `/quotes/new?${new URLSearchParams(Object.entries({ clientId, siteId, opportunityId, template: id }).filter((e): e is [string, string] => !!e[1]))}`;
  return (
    <>
      <PageHeader title="Nouveau devis" />
      {templates.length > 0 && (
        <nav aria-label="Modèles" className="mb-4 flex flex-wrap items-center gap-1.5 text-sm">
          <span className="mr-1 text-ink-2">Partir d&apos;un modèle :</span>
          {[{ id: "", name: "Aucun" }, ...templates].map((x) => <Link key={x.id} href={link(x.id)} aria-current={(t?.id ?? "") === x.id || undefined} className={`rounded-lg px-3 py-1.5 ${(t?.id ?? "") === x.id ? "bg-brand text-white" : "border border-line bg-paper hover:bg-soft"}`}>{x.name}</Link>)}
        </nav>
      )}
      <Card key={t?.id}>
        <ActionForm action={createQuoteAction} hideSubmit>
          {t && <input type="hidden" name="templateId" value={t.id} />}
          {opportunity && <input type="hidden" name="opportunityId" value={opportunity.id} />}
          <Asks submit="Créer le devis" asks={[
            { q: "C'est pour quel client ?", quick: [{ name: "clientId", options: clients.slice(0, 5).map((c) => ({ value: c.id, label: c.name })), go: true }, ...(can(ctx, "clients.write") ? [{ name: "clientId", options: [{ value: "new", label: "Nouveau client" }] }] : [])], fields: <ClientPicker clients={clients.map((c) => ({ id: c.id, name: c.name }))} defaultValue={clientId ?? sites.find((s) => s.id === siteId)?.clientId ?? undefined} canCreate={can(ctx, "clients.write")} /> },
            { q: "Pour faire quoi ?", bare: true, quick: [{ name: "title", options: ["Rénovation de la salle de bains", "Rénovation de la cuisine", "Peinture", "Réfection de la toiture", "Mise aux normes électriques"].map((x) => ({ value: x, label: x })), go: true }], fields: <Field label="Objet" name="title" defaultValue={opportunity?.title ?? t?.title ?? undefined} placeholder="Rénovation de la salle de bains" required /> },
            { q: "Que comprend-il ?", why: "Tapez les premières lettres : vos prix se remplissent tout seuls.", fields: <div className="space-y-4 sm:col-span-2"><QuoteEditor initial={t?.lines} showCosts={can(ctx, "field.site.budget")} prices={prices} vatExempt={!!ctx.settings.legal?.vatExempt} defaultVat={ctx.settings.defaultVatRate ?? 20} />{!ctx.settings.legal?.vatExempt && <ReverseCharge />}</div> },
            { q: "Autre chose à préciser ?", why: "Rien n'est obligatoire. Sans date, le devis est valable 30 jours.", fields: <><Select label="Chantier" name="siteId" defaultValue={siteId ?? ""} options={[{ value: "", label: "Se créera à la signature" }, ...sites.map((s) => ({ value: s.id, label: s.name }))]} /><Field label="Valable jusqu'au" name="validUntil" type="date" /><TextArea label="Conditions / notes" name="notes" defaultValue={t?.notes ?? undefined} className="sm:col-span-2" /></> },
          ]} />
        </ActionForm>
      </Card>
    </>
  );
}
