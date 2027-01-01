import Link from "@/components/link";
import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { listCampaigns } from "@/server/services/prospects";
import { ActionForm } from "@/components/action-form";
import { CampaignFields } from "@/components/campaign-fields";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { saveCampaignAction } from "@/app/_actions/prospects";
import { dateFr } from "@/lib/format";

export const metadata = { title: "Campagnes" };

export default async function CampaignsPage() {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  if (!can(ctx, "prospects.read")) return <PageHeader title="Campagnes" subtitle="Vous n'avez pas accès à la prospection." />;
  const rows = await listCampaigns(ctx);
  return (
    <>
      <PageHeader title="Campagnes email" subtitle={<><Link href="/prospects" className="underline">Prospects</Link> · 200 destinataires au plus par campagne, jamais deux contacts en moins de 30 jours.</>} />
      <div className="grid gap-4 lg:grid-cols-[1fr_420px]">
        <Card title="Campagnes">
          {rows.length === 0 ? (
            <Empty>Aucune campagne.</Empty>
          ) : (
            <ul className="divide-y divide-line">
              {rows.map(({ c, sent }) => (
                <li key={c.id} className="flex flex-wrap items-center gap-2 py-3 text-sm">
                  <Link href={`/prospects/campaigns/${c.id}`} className="font-medium hover:underline">{c.name}</Link>
                  {c.status === "draft" ? <Badge>Brouillon</Badge> : <Badge tone="green">Envoyée le {dateFr(c.sentAt)}</Badge>}
                  <span className="ml-auto text-xs text-muted">{sent} email(s) envoyé(s)</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        {can(ctx, "prospects.write") && (
          <Card title="Nouvelle campagne">
            <ActionForm action={saveCampaignAction} submit="Créer le brouillon">
              <CampaignFields />
            </ActionForm>
          </Card>
        )}
      </div>
    </>
  );
}
