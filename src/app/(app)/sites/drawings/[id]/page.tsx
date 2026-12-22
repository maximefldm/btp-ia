import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { getDrawing } from "@/server/services/drawings";
import { listSites } from "@/server/services/sites";
import { ActionForm } from "@/components/action-form";
import { DrawingEditor } from "@/components/drawing-editor";
import { LinkButton, PageHeader } from "@/components/ui";
import { deleteDrawingAction, drawingPdfAction, drawingTakeoffAction } from "@/app/_actions/trades";

export const metadata = { title: "Plan" };

export default async function DrawingPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  const { id } = await params;
  const [d, sites] = await Promise.all([getDrawing(ctx, id), listSites(ctx, {})]);
  const canWrite = can(ctx, "documents.write");
  return (
    <>
      <PageHeader title={d.name} subtitle="Plan de principe, à vérifier sur place. Ne remplace ni un plan d'exécution ni une étude de structure." actions={<>{d.siteId && <LinkButton href={`/sites/${d.siteId}`}>Voir le chantier</LinkButton>}<LinkButton href="/sites/drawings">Tous les plans</LinkButton></>} />
      <DrawingEditor key={d.id} id={d.id} name={d.name} siteId={d.siteId} version={d.version} initial={d.data} sites={sites.map((s) => ({ id: s.id, name: s.name }))} canWrite={canWrite}>
        {can(ctx, "quotes.write") && <ActionForm action={drawingTakeoffAction} submit="Faire le métré" variant="secondary"><input type="hidden" name="id" value={d.id} /></ActionForm>}
        {canWrite && <ActionForm action={drawingPdfAction} submit="Créer le PDF à l'échelle" variant="secondary"><input type="hidden" name="id" value={d.id} /></ActionForm>}
        {canWrite && <ActionForm action={deleteDrawingAction} submit="Supprimer le plan" variant="danger"><input type="hidden" name="id" value={d.id} /></ActionForm>}
      </DrawingEditor>
    </>
  );
}
