import { redirect } from "next/navigation";
import Link from "@/components/link";
import { requireCtx } from "@/server/auth/session";
import { orNotFound } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { MissingMentions } from "@/components/legal-mentions";
import { missingMentions } from "@/lib/legal-mentions";
import { companyInfo } from "@/server/services/pdf";
import { getInvoice } from "@/server/services/billing";
import { einvoiceState } from "@/server/services/connections";
import { submitEInvoiceAction } from "@/app/_actions/connections";
import { BrandIcon } from "@/components/brand-icons";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, Field, LinkButton, PageHeader, Select, Table, Td, TextArea } from "@/components/ui";
import { dueNow } from "@/lib/progress-billing";
import { INVOICE_KIND, dateFr, qtyFr, euros, invoiceStatus, roundCents } from "@/lib/format";
import { emailReady } from "@/server/integrations/email";
import { delaysOf } from "@/server/services/reminders";
import { today } from "@/server/services/_base";
import { invoiceEmailText } from "@/server/services/flows";
import { invoicePayments } from "@/server/services/invoice-payments";
import { PartList } from "@/components/pay-parts";
import { invoiceTimesAction, refundCreditNoteAction, refundExcessAction, stopPlanAction } from "@/app/_actions/payments";
import { CopyButton } from "@/components/copy-button";
import { creditNoteAction, deleteDraftInvoiceAction, issueInvoiceAction, paymentAction, resumeRemindersAction, sendInvoiceAction } from "@/app/_actions/billing";

export const metadata = { title: "Facture" };

const EINV: Record<string, { label: string; tone: "gray" | "blue" | "green" | "red" | "amber" }> = {
  submitted: { label: "Déposée", tone: "amber" },
  delivered: { label: "Reçue par le client", tone: "blue" },
  accepted: { label: "Acceptée", tone: "green" },
  paid: { label: "Payée", tone: "green" },
  refused: { label: "Refusée", tone: "red" },
  error: { label: "Erreur de dépôt", tone: "red" },
};

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  const { id } = await params;
  const { invoice: i, client, siteName, place, legal, lines, payments, quote, totals } = await orNotFound(getInvoice(ctx, id));
  const now = dueNow(i);
  const delays = delaysOf(ctx);
  const credit = i.kind === "credit_note";
  const remaining = (credit ? -1 : 1) * (i.totalTtcCents - i.paidCents - i.creditedCents);
  const canEmail = i.status !== "draft" && can(ctx, "invoices.issue") && (await emailReady(ctx.companyId));
  const online = i.status !== "draft" ? await invoicePayments(ctx, i.id) : null;
  const einv = i.status !== "draft" ? await einvoiceState(ctx, i.id) : null;
  // La date de fin des travaux se saisit juste à côté du bouton : inutile de la signaler.
  const missing = i.status === "draft" ? missingMentions({ type: i.kind as "invoice", company: await companyInfo(ctx), client, place, doc: { ...legal, serviceDate: legal.serviceDate ?? today() }, lines, totalHtCents: i.totalHtCents, reverseCharge: i.reverseCharge }) : [];
  return (
    <>
      <PageHeader
        title={`${INVOICE_KIND[i.kind]} ${i.number ?? "(brouillon)"}`}
        subtitle={<span className="flex flex-wrap items-center gap-2"><Badge tone={invoiceStatus(i).tone}>{invoiceStatus(i).label}</Badge>{i.title} · <Link className="hover:underline" href={`/clients/${client.id}`}>{client.name}</Link>{i.siteId && <Link className="hover:underline" href={`/sites/${i.siteId}`}>· {siteName}</Link>}{quote && <Link className="hover:underline" href={`/quotes/${quote.id}${i.kind === "progress" ? "/progress" : ""}`}>· devis {quote.number}</Link>}</span>}
        actions={<a href={`/api/invoices/${i.id}/pdf`} target="_blank" rel="noopener" className="press rounded-lg border border-line bg-paper px-3.5 py-2 text-sm">PDF</a>}
      />
      <MissingMentions list={missing} clientId={client.id} admin={can(ctx, "admin.settings")} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2" title="Détail">
          <Table head={["Désignation", "Qté", "PU HT", "TVA", "Total HT"]}>
            {lines.map((l) => (
              <tr key={l.id}><Td>{l.label}</Td><Td>{qtyFr(l.quantity)} {l.unit}</Td><Td className="tabular-nums">{euros(l.unitPriceCents)}</Td><Td className="whitespace-nowrap">{l.vatRate} %</Td><Td className="tabular-nums">{euros(roundCents(l.quantity * l.unitPriceCents))}</Td></tr>
            ))}
          </Table>
          <div className="mt-3 text-right text-sm tabular-nums">
            <div>Total HT {euros(totals.totalHtCents)}</div>
            {totals.vatBreakdown.map((v) => <div key={v.rate} className="text-muted">TVA {v.rate} % sur {euros(v.baseCents)}</div>)}
            <div className="font-semibold">TTC {euros(i.totalTtcCents)}</div>
            {i.reverseCharge && <div className="text-muted">TVA autoliquidée par le client</div>}
            {i.retentionCents > 0 && <div>Retenue de garantie − {euros(i.retentionCents)}</div>}
            {i.retentionCents > 0 && <div className="font-semibold">À payer maintenant {euros(i.status === "draft" ? i.totalTtcCents - i.retentionCents : now.cents)}</div>}
            {!credit && i.creditedCents > 0 && <div className="text-ok">Avoirs déduits {euros(i.creditedCents)}</div>}
            {credit && i.creditedCents < 0 && <div className="text-muted">Déduit de la facture d&apos;origine {euros(-i.creditedCents)}</div>}
            {i.status !== "draft" && <div className="mt-1">Émise le {dateFr(i.issueDate)}{!credit && ` · échéance ${dateFr(i.dueDate)}`}</div>}
          </div>
        </Card>
        <div className="space-y-4">
          {i.status === "draft" && can(ctx, "invoices.issue") && (
            <Card title="Émettre">
              <ActionForm action={issueInvoiceAction} submit="Émettre la facture">
                <input type="hidden" name="id" value={i.id} />
                {!credit && (
                  <div className="mb-3 space-y-3">
                    {i.kind !== "deposit" && i.kind !== "progress" && <Field label="Travaux terminés le" name="serviceDate" type="date" required defaultValue={legal.serviceDate ?? today()} />}
                    <Select label="Cette facture porte sur" name="category" defaultValue={legal.category ?? "services"} options={[{ value: "services", label: "Des travaux, fournitures comprises" }, { value: "goods", label: "Une vente de matériel sans pose" }, { value: "mixed", label: "Les deux, séparément" }]} />
                  </div>
                )}
                <p className="text-xs text-muted">Un numéro définitif est attribué et la facture ne pourra plus être modifiée (correction par avoir).</p>
                <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" required /> Je confirme l&apos;émission</label>
              </ActionForm>
            </Card>
          )}
          {i.status !== "draft" && can(ctx, "invoices.issue") && (
            <Card title="Envoyer au client">
              {canEmail ? (
                <ActionForm action={sendInvoiceAction} submit="Envoyer par email" className="space-y-2">
                  <input type="hidden" name="id" value={i.id} />
                  <Field label="Email du client" name="to" type="email" required defaultValue={client.email ?? ""} />
                  <TextArea label="Message" name="message" rows={7} required defaultValue={invoiceEmailText(ctx, i, client, online?.link)} />
                </ActionForm>
              ) : (
                <p className="text-xs text-muted">Pour l&apos;envoyer d&apos;ici, {can(ctx, "admin.settings") ? <Link href="/settings/connections" className="underline">reliez votre boîte mail</Link> : "demandez à la direction de relier la boîte mail"}. En attendant, téléchargez le PDF et envoyez-le vous-même.</p>
              )}
            </Card>
          )}
          {online && !credit && (online.link || online.rows.length > 0) && (
            <Card title="Paiement en ligne" actions={online.link && <Badge tone="green">0 % de commission</Badge>}>
              {online.link && (
                <>
                  <p className="text-sm">Votre client paie par carte ou par virement depuis ce lien. Il est déjà dans votre email et dans les relances.</p>
                  <div className="mt-3 flex flex-wrap gap-2"><CopyButton text={online.link} label="Copier le lien" /><a href={online.link} target="_blank" rel="noopener" className="press rounded-lg border border-line bg-paper px-3 py-1.5 text-sm">Voir la page</a></div>
                  {can(ctx, "payments.write") && <LinkButton href={`/invoices/${i.id}/encaisser`} variant="primary" className="mt-3 w-full">Encaisser sur place</LinkButton>}
                </>
              )}
              {online.plan && now.cents > 0 && (
                <div className="mt-3 space-y-2 border-t border-line pt-3 text-sm">
                  <p className="font-medium">Payée en {online.plan.parts.length} fois</p>
                  <PartList parts={online.plan.parts} paid={online.plan.next} />
                  <p>{online.plan.tries ? `La carte a été refusée. Nouvel essai le ${dateFr(online.plan.nextOn)}.` : `Prochain débit le ${dateFr(online.plan.nextOn)}, tout seul.`}</p>
                  {can(ctx, "payments.write") && <ActionForm action={stopPlanAction} submit="Arrêter les débits" variant="secondary"><input type="hidden" name="id" value={i.id} /></ActionForm>}
                </div>
              )}
              {!online.plan && online.link && online.times && can(ctx, "payments.write") && (
                <ActionForm action={invoiceTimesAction} submit="Valider" variant="secondary" className="mt-3 space-y-2 border-t border-line pt-3">
                  <input type="hidden" name="id" value={i.id} />
                  <Select key={online.times} label="Ce client peut payer" name="times" defaultValue={String(online.times)} options={[{ value: "1", label: "En une fois" }, { value: "2", label: "En 1 ou 2 fois" }, { value: "3", label: "En 1, 2 ou 3 fois" }]} />
                </ActionForm>
              )}
              {online.rows.map((p) => (
                <div key={p.id} className="mt-3 border-t border-line pt-3 text-sm">
                  <div className="flex items-center justify-between gap-2"><span>{dateFr(p.at)}, {euros(p.amountCents)}{p.klarna && " par Klarna"}</span><Badge tone={p.dispute === "open" || p.dispute === "lost" ? "red" : p.status === "paid" ? "green" : "amber"}>{p.dispute === "open" ? "Contesté" : p.dispute === "lost" ? "Contestation perdue" : p.status === "paid" ? "Payé" : "En vérification"}</Badge></div>
                  {p.excessCents > 0 && can(ctx, "payments.write") && (
                    <ActionForm action={refundExcessAction} submit={`Rendre ${euros(p.excessCents)} payés en trop`} variant="secondary"><input type="hidden" name="id" value={p.id} /></ActionForm>
                  )}
                </div>
              ))}
            </Card>
          )}
          {credit && online && online.refundable > 0 && remaining > 0 && ["issued", "partially_paid"].includes(i.status) && can(ctx, "payments.write") && (
            <Card title="Rembourser sur la carte">
              <p className="text-sm">Votre client avait payé par carte. {euros(Math.min(remaining, online.refundable))} lui sont rendus sur la même carte. Stripe ne rend pas ses frais.</p>
              <ActionForm action={refundCreditNoteAction} submit={`Rendre ${euros(Math.min(remaining, online.refundable))}`} variant="danger"><input type="hidden" name="id" value={i.id} /><label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" required /> Je confirme le remboursement</label></ActionForm>
            </Card>
          )}
          {["issued", "partially_paid"].includes(i.status) && i.kind !== "credit_note" && (
            <Card title="Relances automatiques" actions={i.remindersPausedAt ? <Badge tone="amber">Suspendues</Badge> : <Badge tone="green">Actives</Badge>}>
              <p className="text-xs text-muted">
                {i.remindersPausedAt
                  ? `Le client a répondu le ${dateFr(i.remindersPausedAt)} : plus de relance automatique tant que vous ne les reprenez pas.`
                  : `Rappel ${delays.first} jours après l'échéance, relance ferme à ${delays.second} jours, puis mise en demeure à relire à ${delays.notice} jours. Arrêt dès le paiement ou si le client répond. ${i.remindersSent} relance(s) faite(s).`}
              </p>
              {now.cents > 0 && now.since && now.since < today() && can(ctx, "invoices.issue") && <LinkButton href={`/invoices/${i.id}/notice`} variant="secondary" className="mt-3">Mise en demeure</LinkButton>}
              {i.remindersPausedAt && can(ctx, "invoices.write") && (
                <ActionForm action={resumeRemindersAction} submit="Reprendre les relances" variant="secondary">
                  <input type="hidden" name="id" value={i.id} />
                </ActionForm>
              )}
            </Card>
          )}
          {einv && (einv.connected || einv.submission) && (
            <Card title={<span className="flex items-center gap-2"><BrandIcon brand="einvoice" size={20} /> Facture électronique</span>} actions={einv.submission && <Badge tone={EINV[einv.submission.status]?.tone}>{EINV[einv.submission.status]?.label}</Badge>}>
              {einv.submission ? (
                <ol className="space-y-1 text-xs">
                  {einv.submission.history.map((h, k) => (
                    <li key={k} className="flex justify-between gap-2"><span>{EINV[h.status]?.label ?? h.status}{h.detail ? ` · ${h.detail}` : ""}</span><span className="text-muted">{dateFr(h.at)}</span></li>
                  ))}
                </ol>
              ) : (
                <p className="text-xs text-muted">Pas encore déposée sur {einv.platform}.</p>
              )}
              {can(ctx, "invoices.issue") && einv.connected && (!einv.submission || ["error", "refused"].includes(einv.submission.status)) && i.status !== "cancelled" && (
                <ActionForm action={submitEInvoiceAction} submit="Déposer sur la plateforme" variant="secondary">
                  <input type="hidden" name="invoiceId" value={i.id} />
                </ActionForm>
              )}
            </Card>
          )}
          {i.status === "draft" && can(ctx, "invoices.write") && (
            <Card>
              <ActionForm action={deleteDraftInvoiceAction} submit="Supprimer le brouillon" variant="danger"><input type="hidden" name="id" value={i.id} /></ActionForm>
            </Card>
          )}
          {["issued", "partially_paid"].includes(i.status) && can(ctx, "payments.write") && remaining > 0 && (
            <Card title={credit ? `À rembourser au client · ${euros(remaining)}` : `Paiement · reste dû ${euros(remaining)}`}>
              {!credit && now.held > 0 && <p className="mb-2 text-xs text-muted">Dont {euros(now.held)} de retenue de garantie, {i.retentionDueDate ? `à réclamer à partir du ${dateFr(i.retentionDueDate)}` : "gardés par le client jusqu'à un an après la réception"}.</p>}
              <ActionForm action={paymentAction} submit="Enregistrer" className="space-y-2">
                <input type="hidden" name="id" value={i.id} />
                <Field label="Montant (€)" name="amount" inputMode="decimal" defaultValue={((credit || now.cents <= 0 ? remaining : now.cents) / 100).toFixed(2).replace(".", ",")} required />
                <Field label="Date" name="paidOn" type="date" />
                <Select label="Moyen" name="method" options={["Virement", "Chèque", "Carte", "Espèces"].map((m) => ({ value: m, label: m }))} />
                <Field label="Référence" name="reference" />
              </ActionForm>
            </Card>
          )}
          {payments.length > 0 && (
            <Card title={credit ? "Remboursements" : "Paiements reçus"}>
              {payments.map((p) => <div key={p.id} className="py-0.5 text-sm">{dateFr(p.paidOn)} · {euros(p.amountCents)} {p.method && `· ${p.method}`}</div>)}
            </Card>
          )}
          {i.status !== "draft" && i.status !== "cancelled" && i.kind !== "credit_note" && can(ctx, "invoices.issue") && (
            <Card title="Avoir">
              <p className="mb-2 text-xs text-muted">Pour annuler ou corriger une facture émise.</p>
              <ActionForm action={creditNoteAction} submit="Préparer l'avoir" variant="secondary" className="space-y-2">
                <input type="hidden" name="id" value={i.id} />
                <Field label="Montant HT (€), vide = avoir total" name="amount" inputMode="decimal" />
                <Field label="Motif" name="reason" required />
              </ActionForm>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
