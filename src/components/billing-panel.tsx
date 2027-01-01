import type { Ctx } from "@/server/permissions";
import { daysLeft } from "@/server/lib/trial";
import { billingOverview, sellable } from "@/server/services/subscription-billing";
import { ActionForm } from "@/components/action-form";
import { SubscriptionCheck } from "@/components/pay-parts";
import { Badge, Card, LinkButton } from "@/components/ui";
import { dateFr, euros, SUB_STATUS } from "@/lib/format";
import { billingPortalAction, changePlanAction, checkoutAction } from "@/app/_actions/subscription";

const ttc = (ht: number) => ht + Math.round(ht * 0.2);

/** Formule, essai et abonnement : dans les paramètres, et sur la page de fin d'essai. Jamais montré dans l'application des magasins. */
export async function BillingPanel({ ctx, paiement }: { ctx: Ctx; paiement?: string }) {
  const b = await billingOverview(ctx);
  const st = b.subscription ? SUB_STATUS[b.subscription.status] : null;
  const onlineActive = !!b.subscription?.providerSubscriptionId && ["active", "trialing", "past_due"].includes(b.subscription.status);
  const canChange = onlineActive && b.subscription!.status !== "past_due" && b.offer.open;
  const trial = !st && ctx.trialEndsAt && daysLeft(ctx.trialEndsAt) > 0 ? ctx.trialEndsAt : null;
  const later = trial && daysLeft(trial) > 2; // Stripe refuse un premier débit à moins de deux jours
  return (
    <>
      {paiement === "ok" && <div className="mb-4 max-w-4xl"><SubscriptionCheck /></div>}
      {paiement === "annule" && <p role="status" className="mb-4 max-w-4xl rounded-lg border border-line bg-soft px-4 py-3 text-sm">Paiement annulé : rien n&apos;a été débité.</p>}
      <div className="grid max-w-4xl items-start gap-4">
        {(b.plan || !ctx.locked) && <Card title="Formule actuelle" actions={st && <Badge tone={st.tone}>{st.label}</Badge>}>
          {b.plan ? (
            <div className="space-y-2 text-sm">
              <div className="text-lg font-semibold">{b.plan.name}</div>
              {b.subscription?.currentPeriodEnd && <p>{b.subscription.cancelAtPeriodEnd || b.subscription.status === "cancelled" ? "Fin le" : "Prochaine échéance le"} {dateFr(b.subscription.currentPeriodEnd)}</p>}
              {b.subscription?.status === "past_due" && <p>Le dernier paiement n&apos;est pas passé. Changez de carte ou d&apos;IBAN pour garder l&apos;accès.</p>}
              {onlineActive && <><ActionForm action={billingPortalAction} submit="Gérer mon abonnement" variant="secondary" /><p>Carte, IBAN, factures et résiliation, sur la page sécurisée de Stripe.</p></>}
            </div>
          ) : (
            <p className="text-sm">{trial ? `Essai gratuit jusqu'au ${dateFr(trial)}, toutes les fonctions comprises.` : "Aucune formule choisie."}</p>
          )}
        </Card>}
        <Card title="Formules">
          <p className="mb-4 text-sm">{later && b.offer.open && `Abonnez-vous dès maintenant : le premier débit n'a lieu que le ${dateFr(trial)}, à la fin de votre essai. `}{b.offer.open ? "Paiement par carte ou par prélèvement sur votre IBAN, chaque mois. Vos informations bancaires sont saisies chez Stripe, BTP IA ne les voit pas." : "Le paiement en ligne n'est pas encore ouvert. Une question ? Écrivez au support."}</p>
          <ul className="grid gap-3 sm:grid-cols-3">
            {b.plans.map((p) => (
              <li key={p.id} className="flex flex-col rounded-xl border border-line p-4">
                <div className="font-medium">{p.name}</div>
                <div className="mt-1 text-2xl font-semibold tabular-nums">{p.features.quote && <span className="text-sm font-normal">dès </span>}{p.priceMonthlyCents ? euros(p.priceMonthlyCents) : "Gratuit"}</div>
                {p.priceMonthlyCents > 0 && <div className="text-sm tabular-nums">HT par mois{!p.features.quote && `, soit ${euros(ttc(p.priceMonthlyCents))} TTC`}</div>}
                <ul className="my-3 flex-1 space-y-1 text-sm">
                  <li>{p.maxUsers ? `Jusqu'à ${p.maxUsers} utilisateurs` : "Utilisateurs illimités"}</li>
                  <li>{p.maxStorageMb ? `${Math.round(p.maxStorageMb / 1000)} Go de documents` : "Stockage illimité"}</li>
                  {!!p.maxAiTokensMonthly && <li>{(p.maxAiTokensMonthly / 1_000_000).toLocaleString("fr-FR")} millions de jetons d&apos;IA par mois</li>}
                  <li>{p.modules.length ? `${p.modules.length} modules` : "Tous les modules, IA comprise"}</li>
                </ul>
                {b.plan?.id === p.id && onlineActive ? <div><Badge tone="green">Votre formule</Badge></div>
                  : p.features.quote ? <LinkButton href="/aide">Demander un devis</LinkButton>
                    : !sellable(p) || !b.offer.open ? null
                      : canChange ? (
                        <ActionForm action={changePlanAction} submit="Passer à cette formule" variant="secondary">
                          <input type="hidden" name="planId" value={p.id} />
                          <label className="flex items-start gap-2 text-sm"><input type="checkbox" required className="mt-1 shrink-0" /><span>{p.priceMonthlyCents > (b.plan?.priceMonthlyCents ?? 0) ? b.subscription!.status === "trialing" ? "Le nouveau prix s'applique à la fin de l'essai." : "Je paie maintenant la différence pour les jours restants du mois." : "La différence est déduite de ma prochaine facture."}</span></label>
                        </ActionForm>
                      ) : !onlineActive ? (
                        <ActionForm action={checkoutAction} submit="S'abonner">
                          <input type="hidden" name="planId" value={p.id} />
                          <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="terms" value="1" required className="mt-1 shrink-0" /><span>J&apos;accepte les <a href={b.offer.termsUrl} target="_blank" rel="noopener" className="underline">conditions et le contrat de données</a>.</span></label>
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
