import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { orNotFound } from "@/server/lib/page";
import { getQuote, quoteRenewalAsked } from "@/server/services/billing";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, Field, PageHeader, TextArea } from "@/components/ui";
import { decideQuoteAction, renewQuoteAction } from "@/app/_actions/portal";
import { quoteExpired, quoteStatus, dateFr, dateTimeFr, euros } from "@/lib/format";

export const metadata = { title: "Devis" };

export default async function PortalQuotePage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role !== "client") redirect("/");
  const { id } = await params;
  const { quote: q, totals } = await orNotFound(getQuote(ctx, id));
  if (q.status === "draft") redirect("/portal");
  const late = q.status === "expired" || (q.status === "sent" && quoteExpired(q));
  const asked = late && (await quoteRenewalAsked(ctx, q.id));
  return (
    <>
      <PageHeader
        title={`Devis ${q.number}`}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={quoteStatus(q).tone}>{quoteStatus(q).label}</Badge>
            {q.title} · {euros(totals.totalTtcCents)} TTC{q.validUntil && ` · valable jusqu'au ${dateFr(q.validUntil)}`}
          </span>
        }
        actions={
          <a href={`/api/quotes/${q.id}/pdf?download=1`} className="press rounded-lg border border-line bg-paper px-3.5 py-2 text-sm">
            Télécharger le PDF
          </a>
        }
      />
      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <Card>
          <iframe src={`/api/quotes/${q.id}/pdf`} title={`Devis ${q.number}`} className="h-[75vh] w-full rounded-lg border border-line" />
        </Card>
        <div className="space-y-4">
          {late ? (
            <Card title="Ce devis n'est plus valable">
              <p className="text-sm">Sa date de validité est passée le {dateFr(q.validUntil)}. L&apos;entreprise peut le mettre à jour, avec les mêmes prix ou des prix révisés.</p>
              {asked ? (
                <p className="mt-3 text-sm font-medium text-ok">Votre demande est transmise à l&apos;entreprise.</p>
              ) : (
                <ActionForm action={renewQuoteAction} submit="Demander une mise à jour">
                  <input type="hidden" name="id" value={q.id} />
                </ActionForm>
              )}
            </Card>
          ) : q.status === "sent" ? (
            <>
              <Card title="Accepter le devis">
                <ActionForm action={decideQuoteAction} submit="Accepter et signer">
                  <input type="hidden" name="id" value={q.id} />
                  <input type="hidden" name="decision" value="accepted" />
                  <Field label="Nom et prénom" name="signerName" required minLength={3} maxLength={200} autoComplete="name" />
                  <label className="mt-3 flex items-start gap-2 text-sm">
                    <input type="checkbox" name="consent" value="1" required className="mt-1" />
                    <span>
                      Bon pour accord : j&apos;accepte ce devis de {euros(totals.totalTtcCents)} TTC et ses conditions.
                    </span>
                  </label>
                  <p className="mt-2 text-xs text-muted">Votre nom, la date, votre adresse IP et l&apos;empreinte du document sont enregistrés comme preuve d&apos;acceptation.</p>
                </ActionForm>
              </Card>
              <Card title="Refuser">
                <ActionForm action={decideQuoteAction} submit="Refuser le devis" variant="danger">
                  <input type="hidden" name="id" value={q.id} />
                  <input type="hidden" name="decision" value="refused" />
                  <TextArea label="Motif (facultatif)" name="reason" rows={2} maxLength={1000} />
                </ActionForm>
              </Card>
            </>
          ) : (
            <Card>
              <p className="text-sm">
                {q.status === "accepted"
                  ? `Accepté le ${dateTimeFr(q.acceptedAt)}${q.signedByName ? ` par ${q.signedByName}` : ""}.`
                  : q.status === "refused"
                    ? `Refusé le ${dateTimeFr(q.refusedAt)}.`
                    : "Ce devis n'attend plus de réponse."}
              </p>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
