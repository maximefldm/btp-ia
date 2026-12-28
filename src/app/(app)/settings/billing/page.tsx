import { notFound } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { nativeApp } from "@/server/lib/native";
import { billingOverview } from "@/server/services/subscription-billing";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, PageHeader } from "@/components/ui";
import { dateFr, euros, SUB_STATUS } from "@/lib/format";
import { billingPortalAction, checkoutAction } from "@/app/_actions/subscription";

export const metadata = { title: "Abonnement" };

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ paiement?: string }> }) {
  const ctx = await requireCtx();
  // Aucun prix ni achat d'abonnement dans l'application : règle 3.1.1 d'Apple, politique Paiements de Google.
  if (ctx.role !== "owner" || (await nativeApp())) notFound();
  const { paiement } = await searchParams;
  const b = await billingOverview(ctx);
  const st = b.subscription ? SUB_STATUS[b.subscription.status] : null;
  const onlineActive = !!b.subscription?.providerSubscriptionId && ["active", "trialing", "past_due"].includes(b.subscription.status);
  return (
    <>
      <PageHeader title="Abonnement" subtitle="Votre formule BTP IA, vos paiements et vos factures d'abonnement." />
      {paiement === "ok" && <p role="status" className="mb-4 max-w-2xl rounded-lg border border-line bg-soft px-4 py-3 text-sm">Paiement reçu. L&apos;abonnement s&apos;active dès la confirmation du prestataire (quelques secondes).</p>}
      {paiement === "annule" && <p role="status" className="mb-4 max-w-2xl rounded-lg border border-line bg-soft px-4 py-3 text-sm">Paiement annulé : rien n&apos;a été débité.</p>}
      <div className="grid max-w-4xl gap-4 lg:grid-cols-3">
        <Card title="Formule actuelle" className="lg:col-span-1">
          {b.plan ? (
            <div className="space-y-2 text-sm">
              <div className="text-lg font-semibold">{b.plan.name}</div>
              <div className="tabular-nums">{euros(b.plan.priceMonthlyCents)} HT / mois</div>
              {st && <Badge tone={st.tone}>{st.label}</Badge>}
              {b.subscription?.currentPeriodEnd && <p className="text-muted">{b.subscription.cancelAtPeriodEnd || b.subscription.status === "cancelled" ? "Fin le" : "Prochaine échéance le"} {dateFr(b.subscription.currentPeriodEnd)}</p>}
              {onlineActive && b.online && (
                <ActionForm action={billingPortalAction} submit="Gérer mon abonnement" variant="secondary" />
              )}
              {onlineActive && <p className="text-xs text-muted">Carte, factures, changement de formule et résiliation se gèrent sur la page sécurisée du prestataire de paiement.</p>}
            </div>
          ) : (
            <p className="text-sm text-muted">Aucune formule choisie.</p>
          )}
        </Card>
        <Card title="Formules" className="lg:col-span-2">
          {!b.online && <p className="mb-3 text-sm text-muted">Le paiement en ligne n&apos;est pas encore activé : pour changer de formule, écrivez au support (Paramètres → Support).</p>}
          <ul className="grid gap-3 sm:grid-cols-3">
            {b.plans.map((p) => (
              <li key={p.id} className="flex flex-col rounded-lg border border-line p-3">
                <div className="font-medium">{p.name}</div>
                <div className="mb-2 text-sm tabular-nums">{p.priceMonthlyCents ? `${euros(p.priceMonthlyCents)} HT / mois` : "Gratuit"}</div>
                <ul className="mb-3 flex-1 space-y-0.5 text-xs text-muted">
                  <li>{p.maxUsers ? `${p.maxUsers} utilisateurs` : "Utilisateurs illimités"}</li>
                  <li>{p.maxStorageMb ? `${Math.round(p.maxStorageMb / 1000)} Go de documents` : "Stockage illimité"}</li>
                  <li>{p.modules.length ? `${p.modules.length} modules` : "Tous les modules"}</li>
                </ul>
                {b.plan?.id === p.id && onlineActive ? (
                  <Badge tone="green">Formule actuelle</Badge>
                ) : b.online && !onlineActive && p.priceMonthlyCents > 0 ? (
                  <ActionForm action={checkoutAction} submit="Choisir">
                    <input type="hidden" name="planId" value={p.id} />
                  </ActionForm>
                ) : null}
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
