import { findInvoiceAction } from "@/app/_actions/payments";
import { payDesk } from "@/server/services/invoice-payments";
import { ActionForm } from "@/components/action-form";
import { PayFrame } from "@/components/pay-frame";
import { Card, Field } from "@/components/ui";

export const metadata = { title: { absolute: "Payer ma facture" }, robots: { index: false }, manifest: null };

/** Ouverte par le bouton « Payer ma facture » du site de l'artisan. */
export default async function PayDeskPage({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  const slug = String((await searchParams).e ?? "");
  const d = slug ? await payDesk(slug) : null;
  if (!d) return <main className="mx-auto max-w-md px-4 py-16 text-center text-sm">Utilisez le lien reçu avec votre facture, ou contactez l&apos;entreprise.</main>;
  return (
    <PayFrame name={d.name} logo={d.logo} brand={d.brand}>
      <Card>
        <h1 className="mb-1 text-2xl font-semibold">Payer ma facture</h1>
        <p className="mb-5 text-sm">Recopiez ces deux informations depuis votre facture.</p>
        <ActionForm action={findInvoiceAction} submit="Continuer" className="space-y-4">
          <input type="hidden" name="slug" value={slug} />
          <Field label="Numéro de facture" name="number" required maxLength={40} autoComplete="off" placeholder="FA-2026-0001" />
          <Field label="Montant total TTC (€)" name="amount" required inputMode="decimal" maxLength={15} autoComplete="off" placeholder="800,00" />
        </ActionForm>
      </Card>
    </PayFrame>
  );
}
