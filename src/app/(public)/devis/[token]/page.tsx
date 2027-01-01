import { headers } from "next/headers";
import { getCtx } from "@/server/auth/session";
import { clientIp, visitorOf } from "@/server/lib/limits";
import { rateLimit } from "@/server/lib/rate-limit";
import { signingView } from "@/server/services/signing";
import { PdfPages } from "@/components/pdf-pages";
import { QuoteSigning } from "@/components/quote-signing";
import { Card } from "@/components/ui";
import { dateFr, euros } from "@/lib/format";

export const metadata = { title: "Votre devis", robots: { index: false }, referrer: "same-origin" as const };

/** Lecture et signature d'un devis par le lien reçu par email. Publique, sans compte. */
export default async function QuoteLinkPage({ params }: { params: Promise<{ token: string }> }) {
  const token = decodeURIComponent((await params).token);
  const h = await headers();
  const v = (await rateLimit(`devis-page:${clientIp(h)}`, 60, 60_000)) ? await signingView(token, visitorOf(h), await getCtx()) : null;
  if (!v) return <main className="mx-auto max-w-md px-4 py-16 text-center text-sm">Ce lien n&apos;est plus valide. Demandez un nouveau lien à l&apos;entreprise.</main>;
  const { quote: q } = v;
  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:py-10">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium">{v.company.name}</p>
          <h1 className="mt-1 text-2xl font-semibold">Devis {q.number}</h1>
          <p className="mt-1 text-sm">{q.title}, pour {v.client}. <strong>{euros(q.totalTtcCents)}{v.vatExempt ? "" : " TTC"}</strong>{q.validUntil && q.status === "sent" && !v.late && `, valable jusqu'au ${dateFr(q.validUntil)}`}</p>
        </div>
        <a href={`/api/devis/${token}`} target="_blank" rel="noopener" className="press rounded-lg border border-line-2 bg-paper px-3.5 py-2 text-sm">Ouvrir le PDF</a>
      </header>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <Card className="min-w-0"><PdfPages key={v.sha256 ?? q.status} url={`/api/devis/${token}`} label={`Devis ${q.number}`} /></Card>
        <div className={`space-y-4 ${q.status === "accepted" ? "max-lg:order-first" : ""}`}><QuoteSigning view={v} token={token} /></div>
      </div>
    </main>
  );
}
