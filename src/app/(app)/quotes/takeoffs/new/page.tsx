import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { searchPrices } from "@/server/services/billing";
import { listSites } from "@/server/services/sites";
import { ActionForm } from "@/components/action-form";
import { TakeoffEditor } from "@/components/takeoff-editor";
import { Card, Field, PageHeader, Select, TextArea } from "@/components/ui";
import { can } from "@/server/permissions";
import { listDocuments } from "@/server/services/documents";
import { PLAN_MIMES } from "@/server/services/quality";
import { saveTakeoffAction, takeoffFromPlanAction } from "@/app/_actions/trades";

export const metadata = { title: "Nouveau métré" };
// La lecture d'un plan par l'IA peut prendre une à deux minutes.
export const maxDuration = 300;

export default async function NewTakeoff({ searchParams }: { searchParams: Promise<{ siteId?: string; plan?: string }> }) {
  const ctx = await requireCtx();
  requirePage(ctx, "quotes.write");
  const { siteId, plan } = await searchParams;
  const [sites, prices] = await Promise.all([listSites(ctx, {}), searchPrices(ctx, undefined, 500)]);
  const fromPlan = can(ctx, "ai.use") && can(ctx, "documents.read");
  const plans = fromPlan ? (await listDocuments(ctx, { limit: 300 })).filter((d) => PLAN_MIMES.includes(d.mimeType) && (d.id === plan || d.kind === "plan" || (d.kind === "file" && d.mimeType === "application/pdf"))) : [];
  const siteOptions = [{ value: "", label: "— Aucun —" }, ...sites.map((s) => ({ value: s.id, label: s.name }))];
  return (
    <>
      <PageHeader title="Nouveau métré" />
      {fromPlan && (
        <Card title="Depuis un plan" className="mb-4">
          <ActionForm action={takeoffFromPlanAction} submit="Lire le plan avec l'IA" className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              {plans.length > 0 && <Select label="Plan déjà dans BTP Pro" name="documentId" defaultValue={plan ?? ""} options={[{ value: "", label: "— Choisir —" }, ...plans.map((d) => ({ value: d.id, label: `${d.name}${d.siteName ? ` · ${d.siteName}` : ""}` }))]} />}
              {can(ctx, "documents.write") && (
                <label className="block text-sm">
                  <span className="mb-1 block text-xs font-medium text-ink-2">{plans.length > 0 ? "Ou nouveau plan" : "Plan"} (PDF 10 Mo, image 5 Mo)</span>
                  <input type="file" name="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="block w-full text-sm file:mr-3 file:rounded-lg file:border file:border-line file:bg-paper file:px-3 file:py-1.5 file:text-sm" />
                </label>
              )}
              <Select label="Chantier" name="siteId" defaultValue={siteId ?? ""} options={siteOptions} />
              <Field label="Ouvrages à relever (facultatif)" name="request" maxLength={1000} placeholder="Cloisons et sols du rez-de-chaussée" />
            </div>
            <p className="text-xs text-muted">L&apos;IA relève les cotes écrites, BTP Pro calcule les quantités. Comptez une à deux minutes. Chaque ouvrage est à vérifier avant de faire le devis.</p>
          </ActionForm>
        </Card>
      )}
      <Card title={fromPlan ? "Ou saisie à la main" : undefined}>
        <ActionForm action={saveTakeoffAction} submit="Enregistrer le métré" className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nom" name="name" required maxLength={200} placeholder="Extension Bernard, gros œuvre" />
            <Select label="Chantier" name="siteId" defaultValue={siteId ?? ""} options={siteOptions} />
          </div>
          <TakeoffEditor prices={prices} />
          <TextArea label="Notes (cotes à vérifier, hypothèses)" name="notes" maxLength={5000} />
        </ActionForm>
      </Card>
    </>
  );
}
