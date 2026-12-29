import { notFound } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { nativeApp } from "@/server/lib/native";
import { BillingPanel } from "@/components/billing-panel";
import { PageHeader } from "@/components/ui";

export const metadata = { title: "Abonnement" };

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ paiement?: string }> }) {
  const ctx = await requireCtx();
  // Aucun prix ni achat d'abonnement dans l'application : règle 3.1.1 d'Apple, politique Paiements de Google.
  if (ctx.role !== "owner" || (await nativeApp())) notFound();
  return (
    <>
      <PageHeader title="Abonnement" subtitle="Votre formule BTP IA, vos paiements et vos factures d'abonnement." />
      <BillingPanel ctx={ctx} paiement={(await searchParams).paiement} />
    </>
  );
}
