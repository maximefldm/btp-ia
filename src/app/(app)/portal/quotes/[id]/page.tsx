import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { visitorOf } from "@/server/lib/limits";
import { orNotFound } from "@/server/lib/page";
import { getQuote } from "@/server/services/billing";
import { quoteToken, signingView } from "@/server/services/signing";
import { PdfPages } from "@/components/pdf-pages";
import { QuoteSigning } from "@/components/quote-signing";
import { Badge, Card, PageHeader } from "@/components/ui";
import { quoteStatus, dateFr, euros } from "@/lib/format";

export const metadata = { title: "Devis" };

export default async function PortalQuotePage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role !== "client") redirect("/");
  const { id } = await params;
  const { quote: q, totals } = await orNotFound(getQuote(ctx, id));
  // Accès vérifié par getQuote : la page de signature est la même que celle du lien envoyé par email.
  const token = quoteToken(q.id);
  const v = await signingView(token, visitorOf(await headers()), ctx);
  if (!v) redirect("/portal");
  return (
    <>
      <PageHeader
        title={`Devis ${q.number}`}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={quoteStatus(q).tone}>{quoteStatus(q).label}</Badge>
            {q.title} · {euros(totals.totalTtcCents)} TTC{q.validUntil && ` · valable jusqu'au ${dateFr(q.validUntil)}`}
          </span>
        }
        actions={<a href={`/api/devis/${token}?download=1`} className="press rounded-lg border border-line bg-paper px-3.5 py-2 text-sm">Télécharger le PDF</a>}
      />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <Card className="min-w-0"><PdfPages key={v.sha256 ?? q.status} url={`/api/devis/${token}`} label={`Devis ${q.number}`} /></Card>
        <div className="space-y-4"><QuoteSigning view={v} token={token} /></div>
      </div>
    </>
  );
}
