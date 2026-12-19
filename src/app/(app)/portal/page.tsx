import Link from "next/link";
import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { portalDocuments, portalOverview } from "@/server/services/portal";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { DocumentList } from "@/components/documents";
import { ActionForm } from "@/components/action-form";
import { openSiteChannelAction } from "@/app/_actions/messaging";
import { INVOICE_KIND, INVOICE_STATUS, QUOTE_STATUS, SITE_STATUS, dateFr, euros } from "@/lib/format";

export const metadata = { title: "Mon espace" };

export default async function PortalPage() {
  const ctx = await requireCtx();
  if (ctx.role !== "client") redirect("/");
  const [o, docs] = await Promise.all([portalOverview(ctx), portalDocuments(ctx)]);
  const toSign = o.quotes.filter((q) => q.status === "sent");
  const toPay = o.invoices.filter((i) => i.kind !== "credit_note" && i.totalTtcCents - i.paidCents > 0 && i.status !== "cancelled");
  return (
    <>
      <PageHeader title={`Bonjour ${ctx.userName.split(" ")[0]}`} subtitle={`Votre espace chez ${ctx.companyName}`} />
      {!o.clients.length && <Card><Empty>Votre compte n&apos;est pas encore relié à un dossier client. Contactez l&apos;entreprise.</Empty></Card>}
      {toSign.length > 0 && (
        <Card title="Devis en attente de votre réponse" className="mb-4 border-accent">
          <ul className="space-y-2">
            {toSign.map((q) => (
              <li key={q.id} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="flex-1">
                  {q.title} · {euros(q.totalTtcCents)} TTC{q.validUntil && ` · valable jusqu'au ${dateFr(q.validUntil)}`}
                </span>
                <Link href={`/portal/quotes/${q.id}`} className="press rounded-lg bg-ink px-3 py-1.5 text-sm font-medium text-white">
                  Consulter et répondre
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Mes chantiers">
          {o.sites.length === 0 ? (
            <Empty>Aucun chantier pour l&apos;instant.</Empty>
          ) : (
            <ul className="space-y-3">
              {o.sites.map((s) => (
                <li key={s.id}>
                  <span className="font-medium">{s.name}</span>{" "}
                  <Badge tone={SITE_STATUS[s.status]?.tone}>{SITE_STATUS[s.status]?.label ?? s.status}</Badge>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-soft" role="progressbar" aria-valuenow={s.progress} aria-valuemin={0} aria-valuemax={100} aria-label={`Avancement de ${s.name}`}>
                    <div className="h-full bg-ink" style={{ width: `${s.progress}%` }} />
                  </div>
                  <p className="mt-1 text-xs text-muted">
                    {s.progress} % · du {dateFr(s.startDate)} au {dateFr(s.endDate)}
                  </p>
                  <ActionForm action={openSiteChannelAction} submit="Écrire à l'entreprise" variant="secondary">
                    <input type="hidden" name="siteId" value={s.id} />
                    <input type="hidden" name="kind" value="client" />
                  </ActionForm>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Factures">
          {o.invoices.length === 0 ? (
            <Empty>Aucune facture.</Empty>
          ) : (
            <ul className="divide-y divide-line text-sm">
              {o.invoices.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="flex-1">
                    {INVOICE_KIND[i.kind]} {i.number} · {euros(i.totalTtcCents)} TTC{i.dueDate && i.kind !== "credit_note" ? ` · échéance ${dateFr(i.dueDate)}` : ""}
                  </span>
                  <Badge tone={INVOICE_STATUS[i.status]?.tone}>{INVOICE_STATUS[i.status]?.label}</Badge>
                  <a href={`/api/invoices/${i.id}/pdf`} target="_blank" rel="noopener" className="text-sm underline">
                    PDF
                  </a>
                </li>
              ))}
            </ul>
          )}
          {toPay.length > 0 && <p className="mt-3 text-sm">Reste à régler : {euros(toPay.reduce((n, i) => n + i.totalTtcCents - i.paidCents, 0))}</p>}
        </Card>
        <Card title="Devis">
          {o.quotes.length === 0 ? (
            <Empty>Aucun devis.</Empty>
          ) : (
            <ul className="divide-y divide-line text-sm">
              {o.quotes.map((q) => (
                <li key={q.id} className="flex flex-wrap items-center gap-2 py-2">
                  <Link href={`/portal/quotes/${q.id}`} className="flex-1 hover:underline">
                    {q.number} · {q.title} · {euros(q.totalTtcCents)} TTC
                  </Link>
                  <Badge tone={QUOTE_STATUS[q.status]?.tone}>{QUOTE_STATUS[q.status]?.label}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Documents partagés">
          <DocumentList docs={docs} showSite />
        </Card>
      </div>
    </>
  );
}
