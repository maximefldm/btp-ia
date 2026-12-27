import { notFound } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { orNotFound } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { aiConfigured } from "@/server/ai/providers";
import { canControl, listFindings } from "@/server/services/findings";
import { siteVariance } from "@/server/services/variance";
import { activeSiteNames } from "@/server/services/sites";
import { listWorkers } from "@/server/services/workers";
import { ActionForm } from "@/components/action-form";
import { FindingList } from "@/components/findings";
import { Tabs } from "@/components/tabs";
import { VarianceView } from "@/components/variance";
import { Card, Field, LinkButton, PageHeader, TextArea } from "@/components/ui";
import { checkSiteAction, reportExtraAction, reviewSiteAction } from "@/app/_actions/insights";

/** Le nom du chantier distingue les pages gardées pour le hors ligne. */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  const { id } = await params;
  const site = canControl(ctx) ? (await activeSiteNames(ctx)).find((s) => s.id === id) : null;
  return { title: site ? `Contrôle : ${site.name}` : "Contrôle du chantier" };
}
// La lecture croisée des pièces attend la réponse de l'IA.
export const maxDuration = 300;

export default async function SiteControlPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const ctx = await requireCtx();
  if (!canControl(ctx)) notFound();
  const { id } = await params;
  const { tab: asked } = await searchParams;
  const tab = ["travaux", "ecarts", "regles"].includes(asked ?? "") ? asked! : "points";
  const v = await orNotFound(siteVariance(ctx, id));
  const [open, team, settled] = await Promise.all([listFindings(ctx, { siteId: id }), can(ctx, "team.read") ? listWorkers(ctx, { activeOnly: true }) : [], tab === "regles" ? listFindings(ctx, { siteId: id, done: true }) : []]);
  const points = open.filter((f) => f.kind === "incoherence"), extra = open.filter((f) => f.kind === "extra_work");
  const list = { can: { plan: can(ctx, "tasks.write"), quote: can(ctx, "quotes.write") }, workers: team.map((w) => ({ value: w.id, label: `${w.firstName} ${w.lastName}`.trim() })) };
  const url = `/sites/${id}/controle`;
  return (
    <>
      <PageHeader title="Contrôle du chantier" subtitle={v.site.name} actions={<LinkButton href={`/sites/${id}`}>Retour au chantier</LinkButton>} />
      <Tabs label="Contrôle du chantier" current={tab} items={[
        { key: "points", href: url, label: "Incohérences", count: points.length },
        { key: "travaux", href: `${url}?tab=travaux`, label: "Travaux en plus", count: extra.length },
        { key: "ecarts", href: `${url}?tab=ecarts`, label: "Prévu et réel" },
        { key: "regles", href: `${url}?tab=regles`, label: "Déjà traités" },
      ]} />
      {tab === "ecarts" ? <VarianceView v={v} /> : (
        <div className="grid items-start gap-4 lg:grid-cols-[1fr_320px]">
          <Card title={tab === "points" ? "Ce qui ne colle pas" : tab === "travaux" ? "Travaux qui semblent hors devis" : "Déjà traités"}>
            <FindingList {...list} rows={tab === "points" ? points : tab === "travaux" ? extra : settled} empty={tab === "points" ? "Aucune incohérence repérée." : tab === "travaux" ? "Aucun travail en plus repéré." : "Rien pour l'instant."} />
          </Card>
          <div className="space-y-4">
            <Card title="Relancer un contrôle">
              <p className="text-sm">Devis, métrés, commandes, factures, planning et messages sont comparés chaque heure.</p>
              <ActionForm action={checkSiteAction} offline={{ form: "site_check", label: `Contrôle : ${v.site.name}`, later: true }} submit="Contrôler maintenant" variant="secondary"><input type="hidden" name="siteId" value={id} /></ActionForm>
            </Card>
            {can(ctx, "ai.use") && can(ctx, "quotes.read") && (
              <Card title="Lecture par l'IA">
                {aiConfigured() ? (
                  <ActionForm action={reviewSiteAction} offline={{ form: "site_review", label: `Lecture par l'IA : ${v.site.name}`, later: true }} submit="Lire les plans et les pièces">
                    <input type="hidden" name="siteId" value={id} />
                    <p className="text-sm">L&apos;IA compare les plans, PDF et photos au devis. Tout ce qu&apos;elle trouve reste à vérifier.</p>
                  </ActionForm>
                ) : <p className="text-sm">L&apos;IA n&apos;est pas encore activée. Une fois en service, elle comparera aussi les plans et les PDF au devis.</p>}
              </Card>
            )}
            {tab === "travaux" && (
              <Card title="Signaler un travail en plus">
                <ActionForm action={reportExtraAction} offline={{ form: "extra_report", label: `Travail en plus, ${v.site.name}` }} submit="Ajouter" className="space-y-3">
                  <input type="hidden" name="siteId" value={id} />
                  <Field label="Travail demandé" name="title" required maxLength={200} placeholder="Ex. 3 prises en plus dans la cuisine" />
                  <Field label="Demandé par" name="requestedBy" maxLength={200} />
                  <TextArea label="Détails" name="detail" rows={2} maxLength={4000} />
                </ActionForm>
              </Card>
            )}
          </div>
        </div>
      )}
    </>
  );
}
