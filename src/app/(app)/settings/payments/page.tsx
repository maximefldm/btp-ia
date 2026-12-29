import { notFound } from "next/navigation";
import Link from "@/components/link";
import { requireCtx } from "@/server/auth/session";
import { paymentSetup, refreshAccount } from "@/server/services/invoice-payments";
import { linkAccountAction, savePaymentSetupAction } from "@/app/_actions/payments";
import { ActionForm } from "@/components/action-form";
import { Check } from "@/components/check";
import { Badge, Card, Field, PageHeader } from "@/components/ui";

export const metadata = { title: "Paiement des factures" };

export default async function PaymentsPage({ searchParams }: { searchParams: Promise<{ relier?: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role !== "owner") notFound();
  const { relier } = await searchParams;
  let s = await paymentSetup(ctx);
  // Retour de Stripe, ou inscription inachevée : l'état est relu, sans attendre son message.
  if (s.linked && (relier || !s.ready)) {
    await refreshAccount(ctx.companyId).catch((e) => console.error("[paiement] compte", e));
    s = await paymentSetup(ctx);
  }
  return (
    <>
      <PageHeader title="Paiement des factures" subtitle="Vos clients paient en ligne, l'argent arrive directement chez vous." />
      <div className="grid max-w-4xl items-start gap-4 lg:grid-cols-2">
        <Card title="Paiement par carte" actions={<Badge tone={s.ready ? "green" : s.linked ? "amber" : "gray"}>{s.ready ? "Actif" : s.linked ? "À terminer" : "Pas encore relié"}</Badge>}>
          <p className="text-3xl font-semibold">0 % de commission</p>
          <p className="mt-1 text-sm">BTP IA ne prend rien sur vos factures. Vous payez seulement les frais de Stripe, qui gère les cartes : 1,5 % + 0,25 € pour une carte européenne courante, davantage pour les cartes professionnelles haut de gamme ou étrangères (<a href="https://stripe.com/fr/pricing" target="_blank" rel="noopener" className="underline">tarifs de Stripe</a>).</p>
          {relier && !s.ready && s.linked && <p role="status" className="mt-3 rounded-lg border border-line bg-soft p-3 text-sm">Stripe vérifie vos informations, ou il en manque une. Vous serez prévenu dès que c&apos;est prêt.</p>}
          {!s.open ? <p className="mt-4 text-sm">Pas encore ouvert. En attendant, vos clients paient par virement avec l&apos;IBAN de vos factures.</p>
            : s.ready ? <p className="mt-4 text-sm">Vos versements, vos reçus et les contestations se suivent sur <a href="https://dashboard.stripe.com" target="_blank" rel="noopener" className="underline">votre compte Stripe</a>.</p>
              : <><p className="mt-4 text-sm">Préparez votre pièce d&apos;identité, votre SIRET et votre IBAN. Comptez une dizaine de minutes.</p><ActionForm action={linkAccountAction} submit={s.linked ? "Reprendre l'inscription" : "Relier mon compte"} /></>}
        </Card>
        <Card title="Ce que voit votre client">
          <ActionForm action={savePaymentSetupAction} className="space-y-4">
            {s.logo && (
              <div data-theme="light" className="rounded-lg border border-line bg-paper p-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={s.logo} alt="Votre logo" className="max-h-14 max-w-[220px] object-contain" />
              </div>
            )}
            <Field label="Votre logo" name="logo" type="file" accept="image/png,image/jpeg,image/webp" hint="Affiché en haut de la page de paiement. Sans logo, votre nom est écrit." />
            {s.logo && <Check name="removeLogo" value="1" label="Retirer le logo" />}
            <Field label="Montant maximum par carte (€)" name="maxCard" inputMode="decimal" defaultValue={s.maxCardCents ? String(s.maxCardCents / 100).replace(".", ",") : ""} hint="Au-dessus, seul le virement est proposé, sans frais. Vide : pas de limite." />
            <Check name="enabled" value="1" defaultChecked={s.enabled} label="Proposer le paiement par carte" />
          </ActionForm>
          <p className="mt-4 text-sm">{s.iban ? "Le virement est aussi proposé, avec l'IBAN de vos factures." : <>Pour proposer aussi le virement, ajoutez votre IBAN dans <Link href="/settings" className="underline">Réglages, mentions légales</Link>.</>}</p>
        </Card>
      </div>
    </>
  );
}
