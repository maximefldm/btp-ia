import Link from "@/components/link";
import { requireCtx } from "@/server/auth/session";
import { orNotFound } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { getClient } from "@/server/services/clients";
import { clientPermissions } from "@/server/services/contacts";
import { FolderOpen, MessagesSquare, Target } from "lucide-react";
import { today } from "@/server/services/_base";
import { clientTimeline, listOpportunities, seesOpportunities } from "@/server/services/crm";
import { listDocuments } from "@/server/services/documents";
import { ClientTimeline } from "@/components/client-timeline";
import { DocumentList, UploadForm } from "@/components/documents";
import { OpportunityCard, OpportunityFields } from "@/components/opportunity";
import { saveOpportunityAction } from "@/app/_actions/crm";
import { ActionForm } from "@/components/action-form";
import { ClientFields } from "@/components/client-fields";
import { Badge, Card, Empty, Field, LinkButton, PageHeader, Select } from "@/components/ui";
import { inviteClientAction } from "@/app/_actions/portal";
import { quoteStatus, SITE_STATUS, dateFr, euros, invoiceStatus } from "@/lib/format";
import { setClientPermissionAction, updateClientAction } from "@/app/_actions/core";
import { eraseClientAction } from "@/app/_actions/privacy";

export const metadata = { title: "Client" };

export default async function ClientPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  const { id } = await params;
  const { client: c, sites, quotes, invoices } = await orNotFound(getClient(ctx, id));
  const crm = seesOpportunities(ctx);
  const canDocs = can(ctx, "documents.read");
  const [contact, timeline, opportunities, docs] = await Promise.all([
    clientPermissions(ctx, c),
    clientTimeline(ctx, id),
    crm ? listOpportunities(ctx, { clientId: id }) : [],
    canDocs ? listDocuments(ctx, { clientId: id, limit: 60 }) : [],
  ]);
  const write = can(ctx, "clients.write");
  const due = invoices.filter((i) => ["issued", "partially_paid"].includes(i.status) && i.kind !== "credit_note").reduce((s, i) => s + i.totalTtcCents - i.paidCents - i.creditedCents, 0);
  return (
    <>
      <PageHeader
        title={c.name}
        subtitle={[c.contactName, c.phone, c.email, [c.postalCode, c.city].filter(Boolean).join(" ")].filter(Boolean).join(" · ")}
        actions={<>{can(ctx, "quotes.write") && <LinkButton href={`/quotes/new?clientId=${c.id}`}>Nouveau devis</LinkButton>}{can(ctx, "sites.write") && <LinkButton href={`/sites/new?clientId=${c.id}`}>Nouveau chantier</LinkButton>}</>}
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          {crm && (
            <Card title="Opportunités" count={opportunities.length} icon={<Target size={17} />} actions={<Link href="/clients/opportunities" className="text-sm font-medium text-accent hover:underline">Toutes</Link>}>
              {opportunities.length > 0 && <div className="grid gap-3 sm:grid-cols-2">{opportunities.map((o) => <OpportunityCard key={o.id} o={o} canEdit={write} canQuote={can(ctx, "quotes.write")} />)}</div>}
              {!opportunities.length && <p className="text-sm text-ink-2">Aucun projet en discussion.</p>}
              {write && (
                <details className="mt-3">
                  <summary className="cursor-pointer text-sm font-medium text-accent">Ajouter un projet</summary>
                  <ActionForm action={saveOpportunityAction} submit="Ajouter" className="mt-3 max-w-xl space-y-3"><OpportunityFields clientId={c.id} /></ActionForm>
                </details>
              )}
            </Card>
          )}
          <Card title="Échanges" count={timeline.length} icon={<MessagesSquare size={17} />}>
            <ClientTimeline clientId={c.id} items={timeline} canEdit={write} today={today()} />
          </Card>
          <Card title={`Chantiers (${sites.length})`}>
            {sites.length ? sites.map((s) => (
              <Link key={s.id} href={`/sites/${s.id}`} className="flex items-center gap-2 py-1.5 text-sm hover:underline">
                <Badge tone={SITE_STATUS[s.status]?.tone}>{SITE_STATUS[s.status]?.label}</Badge> {s.name} <span className="text-xs text-muted">{dateFr(s.startDate)}</span>
              </Link>
            )) : <Empty>Aucun chantier.</Empty>}
          </Card>
          {can(ctx, "quotes.read") && (
            <Card title={`Devis (${quotes.length})`}>
              {quotes.length ? quotes.map((q) => (
                <Link key={q.id} href={`/quotes/${q.id}`} className="flex items-center gap-2 py-1.5 text-sm hover:underline">
                  <Badge tone={quoteStatus(q).tone}>{quoteStatus(q).label}</Badge> {q.number} · {q.title} · {euros(q.totalHtCents)} HT
                </Link>
              )) : <Empty>Aucun devis.</Empty>}
            </Card>
          )}
          {can(ctx, "invoices.read") && (
            <Card title={`Factures (${invoices.length})`} actions={due ? <span className="text-xs text-danger">Reste dû {euros(due)}</span> : null}>
              {invoices.length ? invoices.map((i) => (
                <Link key={i.id} href={`/invoices/${i.id}`} className="flex items-center gap-2 py-1.5 text-sm hover:underline">
                  <Badge tone={invoiceStatus(i).tone}>{invoiceStatus(i).label}</Badge> {i.number ?? "Brouillon"} · {euros(i.totalTtcCents)} TTC
                </Link>
              )) : <Empty>Aucune facture.</Empty>}
            </Card>
          )}
          {canDocs && (
            <Card title="Documents" count={docs.length} icon={<FolderOpen size={17} />}>
              <DocumentList docs={docs} showSite />
              {can(ctx, "documents.write") && (
                <details className="mt-4">
                  <summary className="cursor-pointer text-sm font-medium text-accent">Ajouter un document à ce client</summary>
                  <div className="mt-3"><UploadForm clientId={c.id} canShare={false} /></div>
                </details>
              )}
            </Card>
          )}
        </div>
        <div className="space-y-4">
          {can(ctx, "clients.write") && (
            <Card title="Fiche">
              <ActionForm action={updateClientAction}>
                <input type="hidden" name="id" value={c.id} />
                <ClientFields c={c} />
              </ActionForm>
            </Card>
          )}
          <Card title="Accord de contact">
            <ul className="space-y-1.5 text-sm">
              {contact.map(({ channel, label, permission: p }) => (
                <li key={channel}>
                  {label} : {p ? <Badge tone={p.status === "stopped" ? "red" : "green"}>{p.status === "stopped" ? "STOP" : "Accord"}</Badge> : <Badge>Rien d&apos;enregistré</Badge>}
                  {p && <span className="block text-xs text-muted">{p.source}, le {dateFr(p.recordedAt)}</span>}
                </li>
              ))}
            </ul>
            {can(ctx, "clients.write") && (c.email || c.phone) && (
              <ActionForm action={setClientPermissionAction} variant="secondary" className="mt-3">
                <input type="hidden" name="clientId" value={c.id} />
                <div className="grid gap-3 sm:grid-cols-2">
                  <Select label="Canal" name="channel" options={contact.filter((x) => (x.channel === "email" ? c.email : c.phone)).map((x) => ({ value: x.channel, label: x.label }))} />
                  <Select label="Décision du client" name="status" options={[{ value: "granted", label: "Accord donné" }, { value: "stopped", label: "Ne plus contacter" }]} />
                  <Field label="Comment et quand (preuve)" name="source" required maxLength={300} placeholder="Ex. case cochée sur le devis du 12/03" className="sm:col-span-2" />
                </div>
              </ActionForm>
            )}
            <p className="mt-2 text-xs text-muted">Un client qui répond STOP est bloqué automatiquement sur ce canal, relances de facture comprises.</p>
          </Card>
          {can(ctx, "admin.users") && (
            <Card title="Portail client">
              {c.portalMembershipId ? (
                <p className="text-sm">Ce client a accès à son espace : avancement, devis à signer, factures, documents partagés et messages.</p>
              ) : (
                <ActionForm action={inviteClientAction} submit="Créer le lien d'invitation" variant="secondary">
                  <input type="hidden" name="clientId" value={c.id} />
                  <Field label="Email du client" name="email" type="email" required defaultValue={c.email ?? ""} maxLength={200} />
                  <p className="mt-2 text-xs text-muted">Le client verra ses chantiers, ses devis à accepter en ligne, ses factures et les documents marqués « visible client ».</p>
                </ActionForm>
              )}
            </Card>
          )}
          {(ctx.role === "owner" || ctx.role === "admin") && can(ctx, "clients.delete") && !c.deletedAt && (
            <Card title="Effacer ce client">
              <p className="mb-3 text-xs text-muted">À utiliser si la personne demande l&apos;effacement de ses données. Ses coordonnées, messages, rendez-vous et accès au portail sont supprimés. S&apos;il existe une facture émise ou un devis accepté, le nom et l&apos;adresse restent, car la loi impose de conserver ces pièces. C&apos;est définitif.</p>
              <ActionForm action={eraseClientAction} submit="Effacer définitivement" variant="danger">
                <input type="hidden" name="id" value={c.id} />
                <Field label="Tapez EFFACER" name="confirm" required autoComplete="off" />
              </ActionForm>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
