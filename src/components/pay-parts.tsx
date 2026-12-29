"use client";
import { payInvoiceAction, payStateAction } from "@/app/_actions/payments";
import { subscriptionStateAction } from "@/app/_actions/subscription";
import { ActionForm } from "./action-form";
import { PaymentCheck } from "./payment-check";

export const PayButton = ({ token, label }: { token: string; label: string }) => (
  <ActionForm action={payInvoiceAction} submit={label} className="pay-form"><input type="hidden" name="token" value={token} /></ActionForm>
);
export const InvoiceCheck = ({ token, company }: { token: string; company: string }) => (
  <PaymentCheck unpaid={`/payer/${token}`} check={() => payStateAction(token)} done={{ title: "Paiement confirmé", text: `${company} est prévenu. Vous pouvez télécharger la facture ou fermer cette page.` }} wait="Votre banque met plus de temps que d'habitude. Vous pouvez fermer cette page : ne payez pas une seconde fois, l'entreprise sera prévenue dès la confirmation." />
);
export const SubscriptionCheck = () => (
  <PaymentCheck check={subscriptionStateAction} done={{ title: "Abonnement actif", text: "Merci. Votre facture est disponible dans « Gérer mon abonnement »." }} wait="La confirmation prend plus de temps que d'habitude. Vous pouvez continuer à travailler : ne payez pas une seconde fois, cette page se mettra à jour." />
);
