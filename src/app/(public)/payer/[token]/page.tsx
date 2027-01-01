import { headers } from "next/headers";
import { clientIp } from "@/server/lib/limits";
import { rateLimit } from "@/server/lib/rate-limit";
import { payView } from "@/server/services/invoice-payments";
import { CopyButton } from "@/components/copy-button";
import { PayFrame } from "@/components/pay-frame";
import { InvoiceCheck, KlarnaPay, PartList, PayButton, SplitPay } from "@/components/pay-parts";
import { Card } from "@/components/ui";
import { dateFr, euros } from "@/lib/format";

export const metadata = { title: { absolute: "Payer ma facture" }, robots: { index: false }, referrer: "same-origin" as const, manifest: null };

/** Paiement d'une facture par le lien reçu. Publique, sans compte, au nom de l'entreprise. */
export default async function PayPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ retour?: string }> }) {
  const token = decodeURIComponent((await params).token), { retour } = await searchParams;
  const v = (await rateLimit(`payer-page:${clientIp(await headers())}`, 90, 60_000)) ? await payView(token) : null;
  if (!v) return <main className="mx-auto max-w-md px-4 py-16 text-center text-sm">Ce lien n&apos;est plus valide. Demandez un nouveau lien à l&apos;entreprise.</main>;
  const { invoice: i, company: c } = v, iban = v.iban?.replace(/\s/g, "").replace(/(.{4})(?=.)/g, "$1 ");
  const contact = [c.phone, c.email].filter(Boolean).join(" ou ");
  return (
    <PayFrame name={c.name} logo={v.logo} brand={v.brand}>
      <div className="space-y-4">
        <Card>
          <p className="text-sm">Facture {i.number}{i.issueDate && ` du ${dateFr(i.issueDate)}`}</p>
          <h1 className="mt-1 text-4xl font-semibold tabular-nums tracking-tight">{euros(v.dueCents || i.totalTtcCents)}</h1>
          <p className="mt-2 text-sm [overflow-wrap:anywhere]">{i.title}, pour {v.client}.{v.dueCents > 0 && i.dueDate && ` À régler avant le ${dateFr(i.dueDate)}.`}</p>
          {v.dueCents > 0 && v.dueCents !== i.totalTtcCents && (
            <dl className="mt-3 space-y-1 border-t border-line pt-3 text-sm tabular-nums [&>div]:flex [&>div]:justify-between [&>div]:gap-3">
              <div><dt>Total de la facture</dt><dd>{euros(i.totalTtcCents)}</dd></div>
              {i.paidCents > 0 && <div><dt>Déjà payé</dt><dd>− {euros(i.paidCents)}</dd></div>}
              {i.creditedCents > 0 && <div><dt>Avoirs</dt><dd>− {euros(i.creditedCents)}</dd></div>}
              {i.heldCents > 0 && <div><dt>Retenue de garantie, à payer plus tard</dt><dd>− {euros(i.heldCents)}</dd></div>}
            </dl>
          )}
          <a href={`/api/payer/${token}`} target="_blank" rel="noopener" className="mt-3 inline-block py-1 text-sm underline underline-offset-4">Voir la facture en PDF</a>
        </Card>

        {retour === "ok" ? <InvoiceCheck token={token} company={c.name} /> : v.settled ? (
          <Card title="Facture réglée"><p className="text-sm">Merci, il n&apos;y a plus rien à payer.</p></Card>
        ) : v.dropped ? (
          <Card title="Devis annulé"><p className="text-sm">Ce devis n&apos;est plus en cours : il n&apos;y a rien à payer.</p></Card>
        ) : v.from ? (
          <Card title={`À payer à partir du ${dateFr(v.from)}`}><p className="text-sm">Vous avez signé ce devis il y a moins de 7 jours. La loi interdit tout paiement avant la fin de ce délai. Gardez ce lien : il fonctionnera ce jour-là.</p></Card>
        ) : i.status === "cancelled" ? (
          <Card title="Facture annulée"><p className="text-sm">Il n&apos;y a rien à payer.</p></Card>
        ) : v.processing ? <InvoiceCheck token={token} company={c.name} /> : (
          <>
            {retour === "annule" && <p role="status" className="px-1 text-sm">Paiement annulé : rien n&apos;a été débité.</p>}
            {v.plan && (
              <Card title={v.plan.late ? "Un paiement n'est pas passé" : "Vos paiements"}>
                <PartList parts={v.plan.parts} paid={v.plan.next} />
                <p className="mt-3 text-sm">{v.plan.late ? `Nouvel essai sur votre carte le ${dateFr(v.plan.nextOn)}. Si elle a changé, payez le reste ci-dessous.` : `Prochain débit le ${dateFr(v.plan.nextOn)}. Vous n'avez rien à faire.`}</p>
              </Card>
            )}
            {v.card && (
              <Card title={v.plan ? "Payer le reste maintenant" : "Par carte"}>
                <PayButton token={token} label={`Payer ${euros(v.dueCents)}`} />
                <p className="mt-3 text-sm">Carte bancaire, Apple Pay ou Google Pay. Aucun frais en plus pour vous. Votre carte est saisie sur la page sécurisée de Stripe : {c.name} ne voit jamais son numéro.</p>
              </Card>
            )}
            {v.splits.length > 0 && <Card title={v.splits.length > 1 ? "En 2 ou 3 fois sans frais" : `En ${v.splits[0].length} fois sans frais`}><SplitPay token={token} company={c.name} splits={v.splits} /></Card>}
            {v.klarna && (
              <Card title="En 3 fois avec Klarna">
                <p className="mb-3 text-sm">Klarna est un organisme de crédit. Un crédit vous engage et doit être remboursé. Vérifiez vos capacités de remboursement avant de vous engager. Klarna vous montre ses conditions et accepte ou non votre demande.</p>
                <KlarnaPay token={token} />
              </Card>
            )}
            {iban && !v.plan && (
              <Card title="Par virement">
                <dl className="space-y-3 text-sm">
                  {[["Bénéficiaire", c.name, c.name], ["IBAN", iban, v.iban!.replace(/\s/g, "")], ["Référence à indiquer", i.number ?? "", i.number ?? ""]].map(([k, shown, raw]) => (
                    <div key={k} className="flex items-center justify-between gap-3"><div className="min-w-0"><dt className="text-xs">{k}</dt><dd className="font-medium tabular-nums [overflow-wrap:anywhere]">{shown}</dd></div><CopyButton text={raw} /></div>
                  ))}
                </dl>
                <p className="mt-3 text-sm">Avant de valider, vérifiez que votre banque affiche bien {c.name} comme titulaire du compte.</p>
              </Card>
            )}
            {!v.card && !iban && <Card><p className="text-sm">Le paiement en ligne n&apos;est pas disponible pour cette facture. {contact ? `Contactez l'entreprise : ${contact}.` : "Contactez l'entreprise."}</p></Card>}
          </>
        )}
        <footer className="px-1 text-xs leading-relaxed">
          <p>{[c.name, c.siret && `SIRET ${c.siret}`, c.address].filter(Boolean).join(", ")}.{contact && ` Une question ? ${contact}.`}</p>
          <p className="mt-1">Page fournie par BTP IA. <a href="/confidentialite" className="underline underline-offset-2">Confidentialité</a></p>
        </footer>
      </div>
    </PayFrame>
  );
}
