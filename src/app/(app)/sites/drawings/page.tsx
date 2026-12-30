import Link from "@/components/link";
import { notFound, redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { drawingGallery } from "@/server/services/drawings";
import { DXF_MIME, GLB_MIME, listDocuments } from "@/server/services/documents";
import { PLAN_MIMES } from "@/server/services/quality";
import { listSites } from "@/server/services/sites";
import { ActionForm } from "@/components/action-form";
import { Card, Field, LinkButton, PageHeader, Select, TextArea } from "@/components/ui";
import { UploadForm } from "@/components/upload-form";
import { ScanImport } from "@/components/scan-import";
import { PlanThumb } from "@/components/plan-thumb";
import { EXAMPLE_HOUSE } from "@/lib/drawing";
import { createDrawingAction, exampleDrawingAction, planTo3dAction } from "@/app/_actions/trades";
import { dateFr } from "@/lib/format";

export const metadata = { title: "Plans et 3D" };
// La lecture d'un plan par l'IA peut prendre une à deux minutes.
export const maxDuration = 300;

export default async function DrawingsPage({ searchParams }: { searchParams: Promise<{ siteId?: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  if (ctx.role === "subcontractor") notFound();
  requirePage(ctx, "documents.read");
  const { siteId } = await searchParams;
  const canWrite = can(ctx, "documents.write");
  const allSites = await listSites(ctx, {}), site = allSites.find((s) => s.id === siteId);
  const [rows, models, surveys, recent] = await Promise.all([drawingGallery(ctx, site?.id), listDocuments(ctx, { kind: "model", siteId: site?.id, limit: 30 }), listDocuments(ctx, { kind: "survey", siteId: site?.id, limit: 30 }), listDocuments(ctx, { limit: 300 })]);
  const sites = allSites, canRead = canWrite && can(ctx, "ai.use");
  const plans = canRead ? recent.filter((d) => PLAN_MIMES.includes(d.mimeType) && (d.kind === "plan" || (d.kind === "file" && d.mimeType === "application/pdf"))) : [];
  const siteOptions = [{ value: "", label: "— Aucun —" }, ...sites.map((s) => ({ value: s.id, label: s.name }))];
  const files = [...recent.filter((d) => d.mimeType === DXF_MIME && (!site || d.siteId === site.id)), ...models, ...surveys];
  return (
    <>
      <PageHeader title="Plans et 3D" subtitle="Dessinez un plan à partir des dimensions, regardez-le en 3D et visitez-le à pied." actions={canWrite && rows.length > 0 && <ActionForm action={exampleDrawingAction} submit="Voir un exemple en 3D" variant="secondary">{null}</ActionForm>} />
      <div className="grid items-start gap-4 lg:grid-cols-[1fr_320px]">
        <div className="space-y-4">
          <Card title={site ? `Plans de ${site.name}` : "Vos plans"} actions={site && <Link href="/sites/drawings" className="text-xs text-accent hover:underline">Tous les plans</Link>}>
            {rows.length ? (
              <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {rows.map((r) => (
                  <li key={r.id} className="overflow-hidden rounded-xl border border-line">
                    <Link href={`/sites/drawings/${r.id}`} aria-label={`Ouvrir ${r.name}`} className="block bg-canvas p-4 hover:bg-soft"><PlanThumb data={r.data} /></Link>
                    <div className="border-t border-line p-3">
                      <div className="truncate text-sm font-medium">{r.name}</div>
                      <div className="truncate text-xs text-muted">{r.levels > 1 && `${r.levels} niveaux · `}{r.rooms} pièce(s) · {r.siteName ?? dateFr(r.updatedAt)}</div>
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
          <Card title="Plans DXF, maquettes et relevés de drone">
            {files.length ? (
              <ul className="divide-y divide-line">
                {files.map((f) => (
                  <li key={f.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <span className="min-w-0"><Link href={`/documents/${f.id}`} className="block truncate font-medium hover:underline">{f.name}</Link><span className="text-xs text-muted">{f.mimeType === DXF_MIME ? "Plan DXF" : f.mimeType === GLB_MIME ? "Maquette 3D" : f.kind === "model" ? "Maquette BIM" : "Relevé de drone"} · {f.siteName ?? "Sans chantier"}</span></span>
                    <LinkButton href={`/documents/${f.id}`}>Ouvrir</LinkButton>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted">Déposez un plan (.dxf), une maquette (.ifc, .glb) ou un relevé de drone (.las, .laz, .tif) : il s&apos;ouvre en 3D ou en vue mesurable.</p>}
            {canWrite && <details className="mt-3 border-t border-line pt-3"><summary className="cursor-pointer text-sm font-medium text-accent">Déposer un fichier</summary><div className="mt-3"><UploadForm siteId={site?.id} canShare /></div></details>}
          </Card>
        </div>
        {canWrite && (
          <div className="space-y-4">
            <Card title="Scanner une pièce"><p className="mb-3 text-sm text-ink-2">Visez les coins avec votre téléphone : le plan se dessine tout seul.</p><LinkButton href={`/scanner/piece${site ? `?siteId=${site.id}` : ""}`} variant="primary" className="w-full">Ouvrir le scanner</LinkButton><details className="mt-3 border-t border-line pt-3"><summary className="cursor-pointer text-sm font-medium text-accent">Déposer un fichier de scan</summary><div className="mt-3"><ScanImport sites={sites.map((s) => ({ id: s.id, name: s.name }))} siteId={siteId} /></div></details></Card>
            {canRead && (
              <Card title="Depuis un plan existant">
                <ActionForm action={planTo3dAction} submit="Passer en 3D avec l'IA" className="space-y-2">
                  <label className="block text-sm">
                    <span className="mb-1 block text-xs font-medium text-ink-2">Plan PDF ou photo (4 Mo)</span>
                    <input type="file" name="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="block w-full text-sm file:mr-3 file:rounded-lg file:border file:border-line file:bg-paper file:px-3 file:py-1.5 file:text-sm" />
                  </label>
                  {plans.length > 0 && <Select label="Ou plan déjà déposé" name="documentId" defaultValue="" options={[{ value: "", label: "— Choisir —" }, ...plans.map((d) => ({ value: d.id, label: `${d.name}${d.siteName ? ` · ${d.siteName}` : ""}` }))]} />}
                  <Select label="Chantier" name="siteId" defaultValue={site?.id ?? ""} options={siteOptions} />
                  <Field label="Précisions (facultatif)" name="request" maxLength={1000} placeholder="Seulement le rez-de-chaussée" />
                  <p className="text-xs text-muted">Une à deux minutes. Les cotes lues restent à vérifier. Plus de 4 Mo ou plan DXF : déposez d&apos;abord le fichier dans la liste de cette page.</p>
                </ActionForm>
              </Card>
            )}
            <Card title="Nouveau plan">
              <ActionForm action={createDrawingAction} submit="Dessiner le plan" className="space-y-2">
                <Field label="Nom" name="name" required maxLength={200} placeholder="Rez-de-chaussée" />
                <TextArea label="Pièces, une par ligne, en mètres" name="rooms" required rows={6} maxLength={4000} placeholder={"Séjour 5,20 x 4,10\nCuisine 3,40 x 2,80\nChambre 3,50 x 3,20"} />
                <Field label="Hauteur sous plafond (m)" name="height" inputMode="decimal" defaultValue="2,5" />
                <Select label="Chantier" name="siteId" defaultValue={site?.id ?? ""} options={siteOptions} />
              </ActionForm>
            </Card>
          </div>
        )}
      </div>
    </>
  );
}
