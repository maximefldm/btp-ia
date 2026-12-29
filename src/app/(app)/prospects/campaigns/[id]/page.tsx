import Link from "@/components/link";
import { notFound, redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { campaignRecipients } from "@/server/services/prospects";
import { AppError } from "@/server/lib/errors";
import { ActionForm } from "@/components/action-form";
import { CampaignFields } from "@/components/campaign-fields";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { saveCampaignAction, sendCampaignAction } from "@/app/_actions/prospects";
import { dateTimeFr } from "@/lib/format";

export const metadata = { title: "Campagne" };

export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  const { id } = await params;
  const d = await campaignRecipients(ctx, id).catch((e) => {
    if (e instanceof AppError) notFound();
    throw e;
  });
  const c = d.campaign;
  const draft = c.status === "draft";
  return (
    <>
      <PageHeader title={c.name} subtitle={<><Link href="/prospects/campaigns" className="underline">Campagnes</Link> · {draft ? <Badge>Brouillon</Badge> : <Badge tone="green">Envoyée le {dateTimeFr(c.sentAt)}</Badge>}</>} />
      <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
        <Card title={draft ? "Message" : "Message envoyé"}>
          {draft && can(ctx, "prospects.write") ? (
            <ActionForm action={saveCampaignAction}>
              <input type="hidden" name="id" value={c.id} />
              <CampaignFields c={c} />
            </ActionForm>
          ) : (
            <>
              <p className="text-sm font-medium">{c.subject}</p>
              <p className="mt-2 whitespace-pre-wrap text-sm">{c.body}</p>
            </>
          )}
        </Card>
        <div className="space-y-4">
          {draft && d.banned && <p className="rounded-lg border border-warn-line bg-warn-soft px-3 py-2 text-sm">Ce message parle d&apos;énergie ou d&apos;adaptation du logement. La loi interdit de démarcher un particulier sur ces travaux, même avec son accord : seuls les professionnels sont gardés.</p>}
          {draft && (
            <Card title={`Destinataires éligibles (${d.recipients.length})`}>
              {d.recipients.length === 0 ? (
                <Empty>Personne ne correspond : vérifiez le segment, les emails, l&apos;accord préalable (date et source sur la fiche), et le délai de 30 jours entre deux contacts.</Empty>
              ) : (
                <ul className="max-h-72 space-y-1 overflow-auto text-sm">
                  {d.recipients.map((p) => (
                    <li key={p.id}>
                      <Link href={`/prospects/${p.id}`} className="hover:underline">{p.name}</Link> <span className="text-xs text-muted">{p.email}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
          {draft && can(ctx, "prospects.send") && d.recipients.length > 0 && (
            <Card title="Validation et envoi">
              <ActionForm action={sendCampaignAction} submit={`Envoyer à ${d.recipients.length} prospect(s)`}>
                <input type="hidden" name="id" value={c.id} />
                <p className="text-sm text-muted">Vérifiez le message : il part tel quel, signé de votre nom, avec un lien de désinscription et la mention STOP. Sans service d&apos;envoi configuré, rien ne part et la campagne reste en brouillon.</p>
              </ActionForm>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
