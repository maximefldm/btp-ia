"use client";
import { useState } from "react";
import { payInvoiceAction, payStateAction } from "@/app/_actions/payments";
import { subscriptionStateAction } from "@/app/_actions/subscription";
import { ActionForm } from "./action-form";
import { PaymentCheck } from "./payment-check";
import type { Part } from "@/lib/installments";
import { dateFr, euros } from "@/lib/format";

export const PayButton = ({ token, label }: { token: string; label: string }) => (
  <ActionForm action={payInvoiceAction} submit={label} className="pay-form"><input type="hidden" name="token" value={token} /></ActionForm>
);
/** Paiement étalé par l'entreprise : le client voit chaque date et l'accepte avant de payer la première part. */
export const SplitPay = ({ token, company, splits }: { token: string; company: string; splits: Part[][] }) => {
  const [n, setN] = useState(splits.at(-1)!.length);
  const parts = splits.find((p) => p.length === n) ?? splits[0];
  return (
    <ActionForm action={payInvoiceAction} submit={`Payer ${euros(parts[0].cents)} aujourd'hui`} className="pay-form space-y-3">
      <input type="hidden" name="token" value={token} /><input type="hidden" name="times" value={parts.length} />
      {splits.length > 1 && (
        <div role="group" aria-label="Nombre de paiements" className="grid grid-cols-2 gap-2">
          {splits.map((p) => <button key={p.length} type="button" aria-pressed={p === parts} onClick={() => setN(p.length)} className={`press rounded-lg border px-3 py-2.5 text-sm font-medium ${p === parts ? "border-ink bg-soft" : "border-line-2 bg-paper"}`}>{p.length} fois</button>)}
        </div>
      )}
      <PartList parts={parts} paid={0} />
      <label className="flex items-start gap-2 text-sm"><input key={parts.length} type="checkbox" name="accept" value="1" required className="mt-1 shrink-0" /> J&apos;accepte que ma carte soit débitée de ces montants, à ces dates.</label>
      <p className="text-sm">Sans frais ni intérêts. Ce délai est accordé par {company}, sans organisme de crédit. Vous pouvez payer le reste plus tôt.</p>
    </ActionForm>
  );
};
export const PartList = ({ parts, paid }: { parts: Part[]; /** Nombre de parts déjà payées. */ paid: number }) => (
  <ol className="divide-y divide-line rounded-lg border border-line text-sm tabular-nums">
    {parts.map((p, k) => <li key={p.on} className="flex justify-between gap-3 px-3 py-2"><span>{k === 0 && !paid ? "Aujourd'hui" : dateFr(p.on)}{k < paid && ", payé"}</span><span className="font-medium">{euros(p.cents)}</span></li>)}
  </ol>
);
export const KlarnaPay = ({ token }: { token: string }) => (
  <ActionForm action={payInvoiceAction} submit="Continuer avec Klarna" variant="secondary" className="pay-form"><input type="hidden" name="token" value={token} /><input type="hidden" name="klarna" value="1" /></ActionForm>
);
export const InvoiceCheck = ({ token, company }: { token: string; company: string }) => (
  <PaymentCheck unpaid={`/payer/${token}`} check={() => payStateAction(token)} done={{ title: "Paiement confirmé", text: `${company} est prévenu. Vous pouvez télécharger la facture ou fermer cette page.` }} wait="Votre banque met plus de temps que d'habitude. Vous pouvez fermer cette page : ne payez pas une seconde fois, l'entreprise sera prévenue dès la confirmation." />
);
export const SubscriptionCheck = () => (
  <PaymentCheck check={subscriptionStateAction} done={{ title: "Abonnement actif", text: "Merci. Votre facture est disponible dans « Gérer mon abonnement »." }} wait="La confirmation prend plus de temps que d'habitude. Vous pouvez continuer à travailler : ne payez pas une seconde fois, cette page se mettra à jour." />
);
