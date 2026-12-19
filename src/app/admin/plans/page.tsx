import { listPlans } from "@/server/services/platform";
import { MODULES } from "@/server/permissions/catalog";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, Field, PageHeader } from "@/components/ui";
import { savePlanAction } from "@/app/_actions/platform";
import { euros, intFr } from "@/lib/format";

export const metadata = { title: "Formules" };

type Plan = Awaited<ReturnType<typeof listPlans>>[number];

function PlanForm({ p }: { p?: Plan }) {
  return (
    <ActionForm action={savePlanAction} className="grid gap-3 sm:grid-cols-3">
      {p && <input type="hidden" name="id" value={p.id} />}
      <Field label="Code" name="code" required defaultValue={p?.code} pattern="[a-z0-9-]{2,30}" />
      <Field label="Nom" name="name" required defaultValue={p?.name} />
      <Field label="Prix mensuel HT (€)" name="price" inputMode="decimal" defaultValue={p ? String(p.priceMonthlyCents / 100).replace(".", ",") : ""} />
      <Field label="Utilisateurs max" name="maxUsers" type="number" min={1} defaultValue={p?.maxUsers ?? ""} hint="Vide = illimité (clients du portail non comptés)" />
      <Field label="Stockage max (Mo)" name="maxStorageMb" type="number" min={1} defaultValue={p?.maxStorageMb ?? ""} />
      <Field label="Jetons IA par mois" name="maxAiTokensMonthly" type="number" min={0} defaultValue={p?.maxAiTokensMonthly ?? ""} />
      <fieldset className="sm:col-span-3">
        <legend className="mb-1 text-xs font-medium text-ink-2">Modules inclus (aucun coché = tous)</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {MODULES.map((m) => (
            <label key={m.key} className="flex items-center gap-1.5">
              <input type="checkbox" name="modules" value={m.key} defaultChecked={p?.modules.includes(m.key)} /> {m.label}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="active" value="1" defaultChecked={p ? p.active : true} /> Proposée aux nouveaux comptes
      </label>
    </ActionForm>
  );
}

export default async function PlansPage() {
  const plans = await listPlans();
  return (
    <>
      <PageHeader title="Formules" subtitle="Les plafonds s'appliquent immédiatement aux entreprises abonnées : invitations, envoi de fichiers et assistant IA." />
      <div className="space-y-4">
        {plans.map((p) => (
          <Card key={p.id} title={<>{p.name} <span className="text-sm font-normal text-muted">· {euros(p.priceMonthlyCents)} HT/mois{p.maxAiTokensMonthly != null ? ` · ${intFr(p.maxAiTokensMonthly)} jetons IA` : ""}</span> {!p.active && <Badge>Archivée</Badge>}</>}>
            <PlanForm p={p} />
          </Card>
        ))}
        <Card title="Nouvelle formule">
          <PlanForm />
        </Card>
      </div>
    </>
  );
}
