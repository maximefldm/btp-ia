import { notFound } from "next/navigation";
import Link from "@/components/link";
import { requireCtx } from "@/server/auth/session";
import { accountMoney, paymentSetup, refreshAccount } from "@/server/services/invoice-payments";
import { nativeApp } from "@/server/lib/native";
import { savePaymentSetupAction } from "@/app/_actions/payments";
import { ActionForm } from "@/components/action-form";
import { Check } from "@/components/check";
import { Badge, Card, Field, PageHeader, Select } from "@/components/ui";
import { dateFr, euros } from "@/lib/format";

export const metadata = { title: "Paiements" };

const PAYOUT = { paid: ["Arrivé", "green"], pending: ["En route", "amber"], in_transit: ["En route", "amber"], canceled: ["Annulé", "gray"], failed: ["Refusé par la banque", "red"] } as const;

export default async function PaymentsPage() {
  const ctx = await requireCtx();
  if (ctx.role !== "owner") notFound();
  let s = await paymentSetup(ctx);
  // Inscription inachevée : l'état est relu, sans attendre le message de Stripe.
  if (s.linked && !s.ready) {
    await refreshAccount(ctx.companyId).catch((e) => console.error("[paiement] compte", e));
    s = await paymentSetup(ctx);
  }
  const money = s.ready ? await accountMoney(ctx).catch((e) => { console.error("[paiement] solde", e); return null; }) : null;
  const native = await nativeApp();
  // Chargement complet voulu : cette page a ses propres règles de sécurité. Dans l'application, elle s'ouvre dans le navigateur.
  const account = (label: string, main = false) => (
    // eslint-disable-next-line @next/next/no-html-link-for-pages
    <a href="/settings/payments/compte" {...(native && { target: "_blank", rel: "noopener" })} className={`press mt-4 inline-block rounded-lg px-3.5 py-2 text-sm font-medium ${main ? "bg-brand text-white" : "border border-line-2 bg-paper"}`}>{label}</a>
  );
  return (
    <>
      <PageHeader title="BTP IA Paiements" subtitle="Vos clients paient en ligne ou sur place, l'argent arrive directement sur votre compte bancaire." />
      <div className="grid max-w-4xl items-start gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          {s.ready && (
            <Card title="Votre argent" actions={<Badge tone="green">Actif</Badge>}>
              {money ? (
                <>
                  <p className="text-sm">Encaissé, bientôt versé à votre banque</p>
                  <p className="text-3xl font-semibold tabular-nums">{euros(money.pendingCents + money.availableCents)}</p>
                  {money.availableCents < 0 && <p className="mt-2 text-sm text-danger">Solde négatif de {euros(-money.availableCents)} : vos prochains paiements le combleront.</p>}
                  <h3 className="mt-5 text-sm font-semibold">Derniers versements</h3>
                  {money.payouts.length ? (
                    <ul className="mt-1 divide-y divide-line text-sm tabular-nums">
                      {money.payouts.map((p) => <li key={p.id} className="flex items-center justify-between gap-3 py-2.5"><span>{dateFr(p.on)}</span><span className="flex items-center gap-3"><Badge tone={PAYOUT[p.status][1]}>{PAYOUT[p.status][0]}</Badge><span className="font-medium">{euros(p.amountCents)}</span></span></li>)}
                    </ul>
                  ) : <p className="mt-1 text-sm">Aucun pour le moment. Le premier arrive quelques jours après votre premier paiement.</p>}
                </>
              ) : <p className="text-sm">Vos montants ne s&apos;affichent pas pour le moment. Vos paiements continuent normalement.</p>}
              {account("Mon compte de paiement")}
              <p className="mt-2 text-sm">Changer d&apos;IBAN, répondre à une contestation, retrouver les factures de frais.{native && " S'ouvre dans votre navigateur."}</p>
            </Card>
          )}
          <Card title={s.ready ? "Vos frais" : "Ouvrir mon compte"} actions={!s.ready && <Badge tone={s.linked ? "amber" : "gray"}>{s.linked ? "À terminer" : "Pas encore ouvert"}</Badge>}>
            <p className="text-3xl font-semibold">0 % de commission</p>
            <p className="mt-1 text-sm">BTP IA ne prend rien sur vos factures. Vous payez seulement les frais de carte de Stripe, l&apos;établissement de paiement qui reçoit l&apos;argent : 1,5 % + 0,25 € pour une carte européenne courante, davantage pour les cartes professionnelles haut de gamme ou étrangères (<a href="https://stripe.com/fr/pricing" target="_blank" rel="noopener" className="underline">tarifs</a>).</p>
            {!s.open ? <p className="mt-4 text-sm">Pas encore ouvert. En attendant, vos clients paient par virement avec l&apos;IBAN de vos factures.</p>
              : !s.ready && <><p className="mt-4 text-sm">Préparez votre pièce d&apos;identité, votre SIRET et votre IBAN. Comptez une dizaine de minutes, avec un code reçu par SMS.{native && " La suite s'ouvre dans votre navigateur."}</p>{account(s.linked ? "Terminer mon inscription" : "Ouvrir mon compte", true)}</>}
          </Card>
        </div>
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
            <Field label="Acompte à la signature (%)" name="depositPercent" type="number" min={0} max={100} defaultValue={s.depositPercent || ""} placeholder="30" hint="Repris sur chaque nouveau devis, modifiable devis par devis. Vide : pas d'acompte." />
            <Select key={s.maxTimes} label="Paiement en plusieurs fois" name="maxTimes" defaultValue={String(s.maxTimes)} options={[{ value: "1", label: "Non" }, { value: "2", label: "Jusqu'à 2 fois" }, { value: "3", label: "Jusqu'à 3 fois" }]} />
            <p className="text-sm">Dès 100 €, sans frais pour votre client. Sa carte est débitée toute seule aux dates prévues, en 47 jours au plus : au-delà, la loi en fait un crédit. Si une carte est refusée, c&apos;est à vous de réclamer le reste.</p>
            {s.klarnaOpen && <Check name="klarna" value="1" defaultChecked={s.klarna} label="Proposer aussi Klarna en 3 fois (vous êtes payé en une fois, frais de 5,99 % + 0,30 € pour vous)" />}
            <Field label="Montant maximum par carte (€)" name="maxCard" inputMode="decimal" defaultValue={s.maxCardCents ? String(s.maxCardCents / 100).replace(".", ",") : ""} hint="Au-dessus, seul le virement est proposé, sans frais. Vide : pas de limite." />
            <Check name="enabled" value="1" defaultChecked={s.enabled} label="Proposer le paiement par carte" />
          </ActionForm>
          <p className="mt-4 text-sm">{s.iban ? "Le virement est aussi proposé, avec l'IBAN de vos factures." : <>Pour proposer aussi le virement, ajoutez votre IBAN dans <Link href="/settings/mentions" className="underline">Paramètres, mentions des factures</Link>.</>}</p>
        </Card>
      </div>
    </>
  );
}
