import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { orNotFound } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { drawingsOf, getDrawing, listDrawings } from "@/server/services/drawings";
import { getDocument } from "@/server/services/documents";
import { rendersConfigured } from "@/server/ai/render";
import { renderServer } from "@/server/services/renders";
import { listSites } from "@/server/services/sites";
import { ActionForm } from "@/components/action-form";
import { DrawingEditor } from "@/components/drawing-editor";
import { LinkButton, PageHeader } from "@/components/ui";
import { deleteDrawingAction, drawingPdfAction, drawingTakeoffAction } from "@/app/_actions/trades";

export const metadata = { title: "Plan" };

export default async function DrawingPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ vue?: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  const { id } = await params;
  const start3d = (await searchParams).vue === "3d";
  const [d, sites, all] = await Promise.all([orNotFound(getDrawing(ctx, id)), listSites(ctx, {}), listDrawings(ctx)]);
  // Les plans du même chantier d'abord : ce sont les autres niveaux les plus probables.
  const plans = all.filter((p) => p.id !== d.id && p.rooms > 0).sort((a, b) => Number(b.siteId === d.siteId) - Number(a.siteId === d.siteId)).slice(0, 60).map((p) => ({ id: p.id, name: p.siteName && p.siteId !== d.siteId ? `${p.name} (${p.siteName})` : p.name }));
  // Le plan d'origine a pu être supprimé, ou ne pas être visible par cette personne.
  const source = d.data.origin ? await getDocument(ctx, d.data.origin.documentId).then((r) => ({ id: r.doc.id, name: r.doc.name }), () => null) : null;
  const levels = source ? (await drawingsOf(ctx, source.id)).filter((l) => l.id !== d.id) : [];
  const canWrite = can(ctx, "documents.write");
  return (
    <>
      <PageHeader title={d.name} subtitle="Plan de principe, à vérifier sur place. Ne remplace ni un plan d'exécution ni une étude de structure." actions={<>{d.siteId && <LinkButton href={`/sites/${d.siteId}`}>Voir le chantier</LinkButton>}<LinkButton href="/sites/drawings">Plans et 3D</LinkButton></>} />
      <DrawingEditor key={d.id} id={d.id} name={d.name} siteId={d.siteId} version={d.version} initial={d.data} sites={sites.map((s) => ({ id: s.id, name: s.name }))} canWrite={canWrite} renders={canWrite && can(ctx, "ai.use") && rendersConfigured()} server={canWrite && !!renderServer()} start3d={start3d} source={source} levels={levels} plans={plans}>
        {can(ctx, "quotes.write") && <ActionForm action={drawingTakeoffAction} submit="Faire le métré" variant="secondary"><input type="hidden" name="id" value={d.id} /></ActionForm>}
        {canWrite && <ActionForm action={drawingPdfAction} submit="Créer le PDF à l'échelle" variant="secondary"><input type="hidden" name="id" value={d.id} /></ActionForm>}
        {canWrite && <ActionForm action={deleteDrawingAction} submit="Supprimer le plan" variant="danger"><input type="hidden" name="id" value={d.id} /></ActionForm>}
      </DrawingEditor>
    </>
  );
}
