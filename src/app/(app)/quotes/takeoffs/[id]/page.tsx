import Link from "@/components/link";
import { requireCtx } from "@/server/auth/session";
import { orNotFound } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { listQuotes, searchPrices } from "@/server/services/billing";
import { clientChoices } from "@/server/services/clients";
import { listSites } from "@/server/services/sites";
import { getTakeoff } from "@/server/services/takeoffs";
import { ActionForm } from "@/components/action-form";
import { TakeoffEditor } from "@/components/takeoff-editor";
import { Card, Field, LinkButton, PageHeader, Select, TextArea } from "@/components/ui";
import { deleteTakeoffAction, saveTakeoffAction, takeoffToQuoteAction } from "@/app/_actions/trades";

export const metadata = { title: "Métré" };

export default async function TakeoffPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  const { id } = await params;
  const t = await orNotFound(getTakeoff(ctx, id));
  const write = can(ctx, "quotes.write");
  const [sites, prices, clients, drafts] = await Promise.all([
    listSites(ctx, {}),
    searchPrices(ctx, undefined, 500),
    write && can(ctx, "clients.read") ? clientChoices(ctx) : Promise.resolve([]),
    write ? listQuotes(ctx, { status: "draft" }) : Promise.resolve([]),
  ]);
  const toCheck = t.items.filter((i) => i.check).length;
  const clientId = sites.find((s) => s.id === t.siteId)?.clientId ?? undefined;
  return (
    <>
      <PageHeader title={t.name} subtitle={<Link href="/quotes/takeoffs" className="hover:underline">Tous les métrés</Link>} actions={t.planId ? <LinkButton href={`/documents/${t.planId}`}>Voir le plan</LinkButton> : undefined} />
      {toCheck > 0 && write && <p className="mb-4 rounded-lg border border-line bg-paper px-4 py-3 text-sm text-warn">{toCheck} ouvrage(s) repris d&apos;un fichier ou d&apos;un plan, à comparer avec l&apos;original. Marquez chacun « C&apos;est vérifié », puis enregistrez : le devis se débloque ensuite.</p>}
      <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
        <Card title="Ouvrages">
          {write ? (
            <ActionForm action={saveTakeoffAction} submit="Enregistrer" className="space-y-4">
              <input type="hidden" name="id" value={t.id} />
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Nom" name="name" required maxLength={200} defaultValue={t.name} />
                <Select label="Chantier" name="siteId" defaultValue={t.siteId ?? ""} options={[{ value: "", label: "— Aucun —" }, ...sites.map((s) => ({ value: s.id, label: s.name }))]} />
              </div>
              <TakeoffEditor initial={t.items} prices={prices} />
              <TextArea label="Notes (cotes à vérifier, hypothèses)" name="notes" maxLength={5000} defaultValue={t.notes ?? ""} />
            </ActionForm>
          ) : (
            <ul className="space-y-2 text-sm">
              {t.results.map((r) => <li key={r.id}><span className="font-medium">{r.label}</span> : {r.error ?? r.lines.map((l) => `${l.label} ${l.quantity.toLocaleString("fr-FR")} ${l.unit}`.trim()).join(" · ")}</li>)}
            </ul>
          )}
        </Card>
        {write && (
          <div className="space-y-4">
            <Card title="Faire le devis">
              <p className="mb-3 text-xs text-muted">Enregistrez vos changements avant. Les quantités sans prix seront à compléter dans le devis.</p>
              <ActionForm action={takeoffToQuoteAction} submit="Créer le devis" className="space-y-2">
                <input type="hidden" name="id" value={t.id} />
                <Select label="Client" name="clientId" required defaultValue={clientId} options={clients.map((c) => ({ value: c.id, label: c.name }))} />
                <Field label="Objet" name="title" maxLength={300} defaultValue={t.name} />
              </ActionForm>
              {drafts.length > 0 && (
                <details className="mt-4">
                  <summary className="cursor-pointer text-sm text-accent">Ajouter à un devis en brouillon</summary>
                  <ActionForm action={takeoffToQuoteAction} submit="Ajouter les lignes" variant="secondary" className="mt-2">
                    <input type="hidden" name="id" value={t.id} />
                    <Select label="Devis" name="quoteId" options={drafts.map(({ quote, clientName }) => ({ value: quote.id, label: `${quote.number} · ${clientName} · ${quote.title}` }))} />
                  </ActionForm>
                </details>
              )}
              {t.quoteId && <p className="mt-3 text-sm"><Link href={`/quotes/${t.quoteId}`} className="text-accent hover:underline">Voir le dernier devis créé</Link></p>}
            </Card>
            <Card title="Zone sensible">
              <ActionForm action={deleteTakeoffAction} submit="Supprimer le métré" variant="danger">
                <input type="hidden" name="id" value={t.id} />
              </ActionForm>
            </Card>
          </div>
        )}
      </div>
    </>
  );
}
