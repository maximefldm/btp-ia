import { redirect } from "next/navigation";
import Link from "next/link";
import clsx from "clsx";
import { requireCtx } from "@/server/auth/session";
import { compareQuoteVariants } from "@/server/services/billing";
import { Badge, Card, LinkButton, PageHeader } from "@/components/ui";
import { QUOTE_STATUS, euros } from "@/lib/format";

export const metadata = { title: "Comparer les variantes" };

export default async function ComparePage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  const { id } = await params;
  const { title, variants, rows } = await compareQuoteVariants(ctx, id);
  const lowest = Math.min(...variants.map((v) => v.totalHtCents));
  const cell = "whitespace-nowrap px-3 py-2.5 text-right tabular-nums";
  return (
    <>
      <PageHeader title="Comparer les variantes" subtitle={title} actions={<LinkButton href={`/quotes/${id}`}>Retour au devis</LinkButton>} />
      <Card className="overflow-x-auto">
        {variants.length < 2 && <p className="mb-3 text-sm text-muted">Une seule version pour l&apos;instant : créez une variante depuis le devis.</p>}
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line align-bottom">
              <th className="py-2 pr-3 text-left text-xs font-medium text-muted">Prestation (HT)</th>
              {variants.map((v) => (
                <th key={v.id} scope="col" className="px-3 py-2 text-right font-medium">
                  <Link href={`/quotes/${v.id}`} className="hover:underline">{v.label}</Link>
                  <div className="text-xs font-normal text-muted">{v.number}</div>
                  <Badge tone={QUOTE_STATUS[v.status]?.tone}>{QUOTE_STATUS[v.status]?.label}</Badge>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => (
              <tr key={r.label} className={clsx(variants.length > 1 && r.differs && "bg-accent-soft/50")}>
                <th scope="row" className="py-2.5 pr-3 text-left font-normal">{r.label}</th>
                {r.amounts.map((a, i) => <td key={variants[i].id} className={cell}>{a == null ? <span className="text-muted">Non compris</span> : euros(a)}</td>)}
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t-2 border-line">
            <tr className="font-semibold">
              <th scope="row" className="py-2.5 pr-3 text-left">Total HT</th>
              {variants.map((v) => <td key={v.id} className={cell}>{euros(v.totalHtCents)}{v.totalHtCents > lowest && <div className="text-xs font-normal text-muted">+ {euros(v.totalHtCents - lowest)}</div>}</td>)}
            </tr>
            <tr>
              <th scope="row" className="py-2.5 pr-3 text-left font-normal text-muted">Total TTC</th>
              {variants.map((v) => <td key={v.id} className={cell}>{euros(v.totalTtcCents)}</td>)}
            </tr>
            {variants.some((v) => v.marginCents != null) && (
              <tr>
                <th scope="row" className="py-2.5 pr-3 text-left font-normal text-muted">Marge estimée (interne)</th>
                {variants.map((v) => <td key={v.id} className={cell}>{euros(v.marginCents)}{v.totalHtCents > 0 && v.marginCents != null && <span className="text-muted"> · {Math.round((v.marginCents / v.totalHtCents) * 100)} %</span>}</td>)}
              </tr>
            )}
          </tfoot>
        </table>
        {variants.some((v) => v.toReview > 0) && <p className="mt-3 text-xs text-warn">Prix à vérifier : {variants.filter((v) => v.toReview).map((v) => `${v.label} (${v.toReview} ligne(s))`).join(", ")}.</p>}
        {variants.length > 1 && <p className="mt-3 text-xs text-muted">Lignes bleutées : ce qui change d&apos;une variante à l&apos;autre.</p>}
      </Card>
    </>
  );
}
