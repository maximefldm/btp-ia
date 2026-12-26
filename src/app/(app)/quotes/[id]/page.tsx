import { addDays, format } from "date-fns";
import { redirect } from "next/navigation";
import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { orNotFound } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { getQuote, quoteRenewalAsked, searchPrices } from "@/server/services/billing";
import { ActionForm } from "@/components/action-form";
import { ReverseCharge } from "@/components/reverse-charge";
import { QuoteEditor } from "@/components/quote-editor";
import { Badge, Card, Field, LinkButton, PageHeader, Select, Table, Td, TextArea } from "@/components/ui";
import { INVOICE_KIND, quoteExpired, quoteStatus, dateFr, qtyFr, euros, invoiceStatus, roundCents } from "@/lib/format";
import { kindLabel, marginByKind } from "@/lib/quote-lines";
import { createVariantAction } from "@/app/_actions/trades";
import { emailReady } from "@/server/integrations/email";
import { quoteEmailText } from "@/server/services/flows";
import { extendQuoteAction, invoiceFromQuoteAction, quoteStatusAction, saveTemplateAction, sendQuoteAction, updateQuoteLinesAction } from "@/app/_actions/billing";

export const metadata = { title: "Devis" };

export default async function QuotePage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  const { id } = await params;
  const { quote: q, client, siteName, lines, invoices, totals } = await orNotFound(getQuote(ctx, id));
  const editable = can(ctx, "quotes.write") && q.status !== "accepted";
  const canEmail = can(ctx, "quotes.send") && (await emailReady(ctx.companyId));
  const vatExempt = !!ctx.settings.legal?.vatExempt;
  const late = quoteExpired(q);
  const asked = late && (await quoteRenewalAsked(ctx, q.id));
  const margins = marginByKind(lines);
  const flagged = lines.filter((l) => l.priceStatus !== "confirmed").length;
  return (
    <>
      <PageHeader
        title={`Devis ${q.number}`}
        subtitle={<span className="flex flex-wrap items-center gap-2"><Badge tone={quoteStatus(q).tone}>{quoteStatus(q).label}</Badge>{q.title}{q.variantLabel && ` (${q.variantLabel})`} · <Link className="hover:underline" href={`/clients/${client.id}`}>{client.name}</Link>{q.siteId && <Link className="hover:underline" href={`/sites/${q.siteId}`}>· {siteName}</Link>} · émis le {dateFr(q.issueDate)} · valable jusqu&apos;au {dateFr(q.validUntil)}</span>}
        actions={<a href={`/api/quotes/${q.id}/pdf`} target="_blank" rel="noopener" className="press rounded-lg border border-line bg-paper px-3.5 py-2 text-sm">PDF</a>}
      />
      {flagged > 0 && <p className="mb-4 rounded-lg border border-warn-line bg-warn-soft px-3 py-2 text-sm text-warn">{flagged} ligne(s) avec un prix estimé ou manquant : à vérifier avant envoi.</p>}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <Card title="Lignes">
          {editable ? (
            <ActionForm action={updateQuoteLinesAction} submit="Enregistrer les lignes" className="space-y-3">
              <input type="hidden" name="id" value={q.id} />
              <QuoteEditor showCosts={can(ctx, "field.site.budget")} vatExempt={vatExempt} defaultVat={ctx.settings.defaultVatRate ?? 20} initial={lines.map((l) => ({ label: l.label, unit: l.unit, quantity: l.quantity, unitPriceCents: l.unitPriceCents, unitCostCents: l.unitCostCents, vatRate: l.vatRate, section: l.section, kind: l.kind, priceItemId: l.priceItemId, priceStatus: l.priceStatus as "confirmed" }))} prices={await searchPrices(ctx, undefined, 500)} />
              {!vatExempt && <><input type="hidden" name="reverseChargeShown" value="1" /><ReverseCharge defaultChecked={q.reverseCharge} /></>}
              <TextArea label="Notes" name="notes" defaultValue={q.notes ?? ""} />
            </ActionForm>
          ) : (
            <>
              <Table head={["Désignation", "Qté", "PU HT", "TVA", "Total HT"]}>
                {lines.map((l) => (
                  <tr key={l.id}>
                    <Td>{l.label}</Td>
                    <Td>{qtyFr(l.quantity)} {l.unit}</Td>
                    <Td className="tabular-nums">{euros(l.unitPriceCents)}</Td>
                    <Td className="whitespace-nowrap">{l.vatRate} %</Td>
                    <Td className="tabular-nums">{euros(roundCents(l.quantity * l.unitPriceCents))}</Td>
                  </tr>
                ))}
              </Table>
              <div className="mt-3 text-right text-sm tabular-nums">
                <div>Total HT {euros(totals.totalHtCents)}</div>
                {totals.vatBreakdown.map((v) => <div key={v.rate} className="text-muted">TVA {v.rate} % sur {euros(v.baseCents)}</div>)}
                {q.reverseCharge && <div className="text-muted">TVA autoliquidée par le client</div>}
                <div className="font-semibold">TTC {euros(totals.totalTtcCents)}</div>
              </div>
            </>
          )}
        </Card>
        <div className="space-y-4">
          {can(ctx, "field.site.budget") && (
            <Card title="Marge estimée">
              <div className="text-2xl font-semibold tabular-nums">{euros(q.totalHtCents - q.estimatedCostCents)}</div>
              {margins.length > 1 || margins[0]?.kind ? (
                <ul className="my-2 space-y-1 border-y border-line py-2 text-[13px]">
                  {margins.map((m) => (
                    <li key={m.kind ?? ""}><span className="flex justify-between gap-3"><span className="font-medium">{kindLabel(m.kind)}</span><span className="tabular-nums">{euros(m.saleCents)}</span></span><span className="block text-right text-xs text-muted">{m.costCents ? `coût ${euros(m.costCents)}, marge ${m.saleCents ? Math.round(((m.saleCents - m.costCents) / m.saleCents) * 100) : 0} %` : "coût non renseigné"}</span></li>
                  ))}
                </ul>
              ) : null}
              <div className="text-xs text-muted">Coût estimé {euros(q.estimatedCostCents)} · {q.totalHtCents ? Math.round(((q.totalHtCents - q.estimatedCostCents) / q.totalHtCents) * 100) : 0} %</div>
            </Card>
          )}
          {can(ctx, "quotes.write") && lines.length > 0 && (
            <Card title="Modèle">
              <ActionForm action={saveTemplateAction} submit="Enregistrer comme modèle" variant="secondary">
                <input type="hidden" name="quoteId" value={q.id} />
                <Field label="Nom du modèle" name="name" required maxLength={120} defaultValue={q.title.slice(0, 120)} />
              </ActionForm>
            </Card>
          )}
          {(q.variantGroupId || editable) && (
            <Card title="Variantes" actions={q.variantGroupId && <Link href={`/quotes/${q.id}/compare`} className="text-xs text-accent hover:underline">Comparer</Link>}>
              <p className="text-xs text-muted">Proposez plusieurs solutions au client. Dès qu&apos;il en accepte une, les autres sont classées.</p>
              {editable && (
                <ActionForm action={createVariantAction} submit="Créer une variante" variant="secondary" className="mt-2">
                  <input type="hidden" name="quoteId" value={q.id} />
                  <Field label="Nom de la variante" name="label" required maxLength={60} placeholder="Économique, haut de gamme…" />
                </ActionForm>
              )}
            </Card>
          )}
          {can(ctx, "quotes.send") && q.status !== "accepted" && (
            <Card title="Suivi">
              <div className="space-y-2">
                {late && (
                  <ActionForm action={extendQuoteAction} submit="Prolonger le devis" className="rounded-lg border border-warn-line bg-warn-soft p-3">
                    <input type="hidden" name="id" value={q.id} />
                    <p className="mb-2 text-sm font-medium text-warn">Validité dépassée depuis le {dateFr(q.validUntil)}</p>
                    <p className="mb-2 text-sm">{asked ? "Le client demande une mise à jour. " : "Le client ne peut plus l'accepter en ligne. "}Révisez les prix si besoin, puis prolongez.</p>
                    <Field label="Valable jusqu'au" name="validUntil" type="date" required defaultValue={format(addDays(new Date(), 30), "yyyy-MM-dd")} />
                  </ActionForm>
                )}
                {late ? null : canEmail ? (
                  <details open={q.status === "draft" && lines.length > 0} className="rounded-lg border border-line p-3">
                    <summary className="cursor-pointer text-sm font-medium">{q.status === "sent" ? "Renvoyer par email" : "Envoyer par email"}</summary>
                    <ActionForm action={sendQuoteAction} submit="Envoyer au client" className="mt-2 space-y-2">
                      <input type="hidden" name="id" value={q.id} />
                      <Field label="Email du client" name="to" type="email" required defaultValue={client.email ?? ""} />
                      <TextArea label="Message" name="message" rows={8} required defaultValue={quoteEmailText(ctx, q, client)} />
                      <p className="text-xs text-muted">Le devis part en PDF, en pièce jointe.</p>
                    </ActionForm>
                  </details>
                ) : (
                  <p className="text-xs text-muted">Pour envoyer vos devis d&apos;ici, {can(ctx, "admin.settings") ? <Link href="/settings/connections" className="underline">reliez votre boîte mail</Link> : "demandez à la direction de relier la boîte mail"}. En attendant, téléchargez le PDF et envoyez-le vous-même.</p>
                )}
                {!late && ["draft", "refused", "expired"].includes(q.status) && (
                  <ActionForm action={quoteStatusAction} submit="Marquer comme envoyé" variant="secondary">
                    <input type="hidden" name="id" value={q.id} /><input type="hidden" name="status" value="sent" />
                  </ActionForm>
                )}
                {["draft", "sent"].includes(q.status) && (
                  <ActionForm action={quoteStatusAction} submit="Accepté par le client">
                    <input type="hidden" name="id" value={q.id} /><input type="hidden" name="status" value="accepted" />
                    <p className="text-xs text-muted">{late ? "Validité dépassée : à n'utiliser que si vous maintenez ces prix." : "Déclenche les automatisations (création du chantier si besoin)."}</p>
                  </ActionForm>
                )}
                {q.status === "sent" && (
                  <ActionForm action={quoteStatusAction} submit="Refusé" variant="danger">
                    <input type="hidden" name="id" value={q.id} /><input type="hidden" name="status" value="refused" />
                    <Field label="Raison du refus" name="reason" />
                  </ActionForm>
                )}
              </div>
            </Card>
          )}
          {q.status === "accepted" && can(ctx, "invoices.write") && (
            <Card title="Facturer au fur et à mesure">
              <p className="mb-3 text-xs text-muted">Pour un chantier qui dure : facturez l&apos;avancement chaque mois, avec reprise d&apos;acompte et retenue de garantie.</p>
              <LinkButton href={`/quotes/${q.id}/progress`} variant="primary">Situations de travaux</LinkButton>
            </Card>
          )}
          {q.status === "accepted" && can(ctx, "invoices.write") && !invoices.some((i) => i.kind === "progress") && (
            <Card title="Facturer en une fois">
              <ActionForm action={invoiceFromQuoteAction} submit="Préparer la facture" className="space-y-2">
                <input type="hidden" name="quoteId" value={q.id} />
                <Select label="Type" name="kind" options={[{ value: "deposit", label: "Acompte" }, { value: "final", label: "Facture finale (déduit les acomptes)" }, { value: "invoice", label: "Facture totale" }]} />
                <Field label="Acompte (%)" name="percent" type="number" min={1} max={100} defaultValue={30} />
              </ActionForm>
            </Card>
          )}
          {invoices.length > 0 && (
            <Card title="Factures liées">
              {invoices.map((i) => (
                <Link key={i.id} href={`/invoices/${i.id}`} className="flex items-center gap-2 py-1 text-sm hover:underline">
                  <Badge tone={invoiceStatus(i).tone}>{invoiceStatus(i).label}</Badge>{INVOICE_KIND[i.kind]} {i.number ?? "(brouillon)"} · {euros(i.totalTtcCents)}
                </Link>
              ))}
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
