import { notFound, redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { paymentSetup } from "@/server/services/invoice-payments";
import { PaymentAccount } from "@/components/payment-account";
import { PageHeader } from "@/components/ui";

export const metadata = { title: "Mon compte de paiement" };

/** Écrans du compte : identité, IBAN, justificatifs, contestations. Fournis par Stripe, affichés dans l'application. */
export default async function PaymentAccountPage() {
  const ctx = await requireCtx();
  if (ctx.role !== "owner") notFound();
  const s = await paymentSetup(ctx);
  if (!s.open) redirect("/settings/payments");
  return (
    <>
      <PageHeader title={s.ready ? "Mon compte de paiement" : "Ouvrir mon compte de paiement"} subtitle="Vos informations vont directement à Stripe, l'établissement de paiement. BTP IA ne voit ni votre pièce d'identité ni votre IBAN." />
      <PaymentAccount publishableKey={process.env.STRIPE_PUBLISHABLE_KEY!} ready={s.ready} />
    </>
  );
}
