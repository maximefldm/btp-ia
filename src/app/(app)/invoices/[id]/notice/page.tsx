import Link from "@/components/link";
import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { orNotFound, requirePage } from "@/server/lib/page";
import { recovery, reminderText } from "@/server/services/reminders";
import { getInvoice } from "@/server/services/billing";
import { emailReady } from "@/server/integrations/email";
import { NoticeForm } from "@/components/notice-form";
import { Badge, Card, Empty, LinkButton, PageHeader } from "@/components/ui";
import { dateFr, euros } from "@/lib/format";
import { today } from "@/server/services/_base";

export const metadata = { title: "Mise en demeure" };

const link = "text-accent underline";

export default async function NoticePage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  requirePage(ctx, "invoices.issue");
  const { id } = await params;
  const { client } = await orNotFound(getInvoice(ctx, id));
  const r = await recovery(ctx, id);
  const c = r.claim;
  const missing = [!client.address && "l'adresse du client", !ctx.settings.legal?.iban && "votre IBAN (paramètres)"].filter(Boolean);
  return (
    <>
      <PageHeader title="Mise en demeure" subtitle={<>Facture {r.number} · {r.client}</>} actions={<Link href={`/invoices/${id}`} className="press rounded-lg border border-line bg-paper px-3.5 py-2 text-sm">Voir la facture</Link>} />
      {!c ? (
        <Card><Empty>Rien n&apos;est en retard sur cette facture.</Empty></Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card title={r.notice ? "Envoyer une nouvelle lettre" : "Préparer la lettre"} className="lg:col-span-2">
            {r.paused && <p className="mb-4 rounded-lg border border-warn-line bg-warn-soft px-3 py-2 text-sm">Le client a répondu à une relance. Lisez sa réponse avant d&apos;envoyer cette lettre.</p>}
            {missing.length > 0 && <p className="mb-4 rounded-lg border border-warn-line bg-warn-soft px-3 py-2 text-sm">Il manque {missing.join(" et ")} : la lettre sera plus claire avec.</p>}
            <NoticeForm id={id} pro={r.pro} deadline={r.delays.deadline} email={client.email ?? ""} canEmail={await emailReady(ctx.companyId)} today={today()} />
          </Card>
          <div className="space-y-4">
            <Card title="À réclamer">
              <dl className="space-y-1.5 text-sm tabular-nums">
                <div className="flex justify-between gap-3"><dt>Reste dû</dt><dd>{euros(c.remainingCents)}</dd></div>
                {c.penaltyCents > 0 && <div className="flex justify-between gap-3"><dt>Pénalités, {c.lateDays} jours</dt><dd>{euros(c.penaltyCents)}</dd></div>}
                {c.feeCents > 0 && <div className="flex justify-between gap-3"><dt>Forfait de recouvrement</dt><dd>{euros(c.feeCents)}</dd></div>}
                <div className="flex justify-between gap-3 border-t border-line pt-2 text-base font-semibold"><dt>Total</dt><dd>{euros(c.totalCents)}</dd></div>
              </dl>
              <p className="mt-3 text-xs text-muted">
                {r.pro
                  ? `Taux annuel de ${c.rate!.toLocaleString("fr-FR")} % (${c.rateNote}), calculé sur le reste dû. Pour un client public (mairie, bailleur), d'autres règles s'appliquent : décochez les pénalités.`
                  : "Client particulier : pas de forfait de 40 €. Les intérêts au taux légal ne courent qu'à partir de la mise en demeure."}
              </p>
            </Card>
            <Card title="Historique des envois">
              {r.history.length ? (
                <ol className="space-y-2 text-sm">
                  {r.history.map((h) => (
                    <li key={h.id} className="flex justify-between gap-3"><span>{h.level === 3 ? <a href={`/api/invoices/${id}/notice?sent=${h.id}`} target="_blank" rel="noopener" className={link}>{reminderText(h)}</a> : reminderText(h)}</span><span className="shrink-0 text-muted">{dateFr(h.sentOn)}</span></li>
                  ))}
                </ol>
              ) : <p className="text-sm text-muted">{r.sent ? `${r.sent} relance(s) envoyée(s) avant l'ouverture de cet historique.` : "Aucune relance envoyée d'ici. Un premier rappel amical règle la plupart des retards."}</p>}
            </Card>
            <Card title="Si le client ne paie toujours pas" actions={r.notice && <Badge tone={r.notice.expired ? "red" : "amber"}>{r.notice.expired ? "Délai dépassé" : `Délai jusqu'au ${dateFr(r.notice.deadlineOn)}`}</Badge>}>
              <ul className="list-disc space-y-2 pl-4 text-sm">
                <li><a className={link} href="https://entreprendre.service-public.gouv.fr/vosdroits/F38156" target="_blank" rel="noopener">Injonction de payer</a> : vous écrivez au tribunal, sans avocat, avec le dossier ci-dessous.</li>
                <li>Commissaire de justice : procédure simplifiée jusqu&apos;à 5 000 €, si le client l&apos;accepte. Pas entre commerçants.</li>
                <li>{r.timeLimit && `Date limite pour agir, à titre indicatif : ${dateFr(r.timeLimit)}. Les relances ne la repoussent pas.`}</li>
              </ul>
              <LinkButton href={`/api/invoices/${id}/notice?case=1`} variant="secondary" className="mt-3">Dossier complet (PDF)</LinkButton>
              <p className="mt-2 text-xs text-muted">Résumé, devis accepté, facture et lettres envoyées. Ce n&apos;est pas un conseil juridique : pour une somme importante ou une contestation, voyez un avocat.</p>
            </Card>
          </div>
        </div>
      )}
    </>
  );
}
