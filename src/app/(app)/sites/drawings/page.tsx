import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { drawingGallery } from "@/server/services/drawings";
import { listDocuments } from "@/server/services/documents";
import { listSites } from "@/server/services/sites";
import { ActionForm } from "@/components/action-form";
import { Card, Field, LinkButton, PageHeader, Select, TextArea } from "@/components/ui";
import { ScanImport } from "@/components/scan-import";
import { PlanThumb } from "@/components/plan-thumb";
import { EXAMPLE_HOUSE } from "@/lib/drawing";
import { createDrawingAction, exampleDrawingAction } from "@/app/_actions/trades";
import { dateFr } from "@/lib/format";

export const metadata = { title: "Plans et 3D" };

export default async function DrawingsPage({ searchParams }: { searchParams: Promise<{ siteId?: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  if (ctx.role === "subcontractor") notFound();
  requirePage(ctx, "documents.read");
  const { siteId } = await searchParams;
  const canWrite = can(ctx, "documents.write");
  const [rows, sites, models, surveys] = await Promise.all([drawingGallery(ctx), listSites(ctx, {}), listDocuments(ctx, { kind: "model", limit: 30 }), listDocuments(ctx, { kind: "survey", limit: 30 })]);
  const files = [...models, ...surveys];
  return (
    <>
      <PageHeader title="Plans et 3D" subtitle="Dessinez un plan à partir des dimensions, regardez-le en 3D et visitez-le à pied." actions={canWrite && rows.length > 0 && <ActionForm action={exampleDrawingAction} submit="Voir un exemple en 3D" variant="secondary">{null}</ActionForm>} />
      <div className="grid items-start gap-4 lg:grid-cols-[1fr_320px]">
        <div className="space-y-4">
          <Card title="Vos plans">
            {rows.length ? (
              <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {rows.map((r) => (
                  <li key={r.id} className="overflow-hidden rounded-xl border border-line">
                    <Link href={`/sites/drawings/${r.id}`} aria-label={`Ouvrir ${r.name}`} className="block bg-canvas p-4 hover:bg-soft"><PlanThumb data={r.data} /></Link>
                    <div className="border-t border-line p-3">
                      <div className="truncate text-sm font-medium">{r.name}</div>
                      <div className="truncate text-xs text-muted">{r.rooms} pièce(s) · {r.siteName ?? dateFr(r.updatedAt)}</div>
                      <div className="mt-2.5 flex gap-2"><LinkButton href={`/sites/drawings/${r.id}?vue=3d`} variant="primary">Voir en 3D</LinkButton><LinkButton href={`/sites/drawings/${r.id}`}>Plan</LinkButton></div>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="rounded-xl border border-line bg-canvas p-6 text-center">
                <div className="mx-auto max-w-56"><PlanThumb data={EXAMPLE_HOUSE} /></div>
                <p className="mb-3 mt-4 text-sm text-ink-2">Aucun plan pour l&apos;instant. Ouvrez cette petite maison pour découvrir la 3D et la visite à pied.</p>
                {canWrite && <ActionForm action={exampleDrawingAction} submit="Voir un exemple en 3D" className="flex flex-col items-center">{null}</ActionForm>}
              </div>
            )}
          </Card>
          <Card title="Maquettes 3D et relevés de drone" actions={<Link href="/documents" className="text-xs text-accent hover:underline">Déposer un fichier</Link>}>
            {files.length ? (
              <ul className="divide-y divide-line">
                {files.map((f) => (
                  <li key={f.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <span className="min-w-0"><Link href={`/documents/${f.id}`} className="block truncate font-medium hover:underline">{f.name}</Link><span className="text-xs text-muted">{f.kind === "model" ? "Maquette BIM" : "Relevé de drone"} · {f.siteName ?? "Sans chantier"}</span></span>
                    <LinkButton href={`/documents/${f.id}`}>Ouvrir</LinkButton>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted">Déposez une maquette BIM (.ifc) ou un relevé de drone (.las, .laz, .tif) dans Documents : il s&apos;ouvre ici en 3D ou en vue mesurable.</p>}
          </Card>
        </div>
        {canWrite && (
          <div className="space-y-4">
            <Card title="Nouveau plan">
              <ActionForm action={createDrawingAction} submit="Dessiner le plan" className="space-y-2">
                <Field label="Nom" name="name" required maxLength={200} placeholder="Rez-de-chaussée" />
                <TextArea label="Pièces, une par ligne, en mètres" name="rooms" required rows={6} maxLength={4000} placeholder={"Séjour 5,20 x 4,10\nCuisine 3,40 x 2,80\nChambre 3,50 x 3,20"} />
                <Field label="Hauteur sous plafond (m)" name="height" inputMode="decimal" defaultValue="2,5" />
                <Select label="Chantier" name="siteId" defaultValue={sites.some((s) => s.id === siteId) ? siteId : ""} options={[{ value: "", label: "— Aucun —" }, ...sites.map((s) => ({ value: s.id, label: s.name }))]} />
              </ActionForm>
            </Card>
            <Card title="Scan de pièce"><ScanImport sites={sites.map((s) => ({ id: s.id, name: s.name }))} siteId={siteId} /></Card>
          </div>
        )}
      </div>
    </>
  );
}
