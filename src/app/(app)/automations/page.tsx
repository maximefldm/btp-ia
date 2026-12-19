import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { listAutomations, listRuns } from "@/server/services/automations";
import { ActionForm } from "@/components/action-form";
import Link from "next/link";
import { Badge, Card, Empty, LinkButton, PageHeader } from "@/components/ui";
import { AUTOMATION_TRIGGERS } from "@/lib/automation-triggers";
import { dateTimeFr } from "@/lib/format";
import { toggleAutomationAction } from "@/app/_actions/admin";

export const metadata = { title: "Automatisations" };

const RUN: Record<string, { label: string; tone: "green" | "red" | "amber" | "blue" | "gray" }> = {
  completed: { label: "Terminée", tone: "green" },
  failed: { label: "Échec", tone: "red" },
  waiting: { label: "En attente (délai)", tone: "blue" },
  waiting_approval: { label: "À valider", tone: "amber" },
  running: { label: "En cours", tone: "blue" },
  cancelled: { label: "Annulée", tone: "gray" },
};

export default async function AutomationsPage() {
  const ctx = await requireCtx();
  const [autos, runs] = await Promise.all([listAutomations(ctx), listRuns(ctx)]);
  return (
    <>
      <PageHeader
        title="Automatisations"
        subtitle="Créez-les avec l'éditeur, ou décrivez-les à l'assistant : « Quand un devis est accepté, crée le chantier et préviens le chef de chantier. »"
        actions={can(ctx, "automations.write") ? <LinkButton href="/automations/edit">Nouvelle automatisation</LinkButton> : undefined}
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Configurées">
          {autos.length ? (
            <ul className="divide-y divide-line">
              {autos.map((a) => (
                <li key={a.id} className="py-3">
                  <div className="flex items-center gap-2">
                    {can(ctx, "automations.write") ? (
                      <Link href={`/automations/edit?id=${a.id}`} className="flex-1 text-sm font-medium hover:underline">{a.name}</Link>
                    ) : (
                      <span className="flex-1 text-sm font-medium">{a.name}</span>
                    )}
                    <Badge tone={a.enabled ? "green" : "gray"}>{a.enabled ? "Active" : "Désactivée"}</Badge>
                    {can(ctx, "automations.write") && (
                      <ActionForm action={toggleAutomationAction} hideSubmit>
                        <input type="hidden" name="id" value={a.id} />
                        <input type="hidden" name="enabled" value={a.enabled ? "0" : "1"} />
                        <button className="press rounded-md border border-line px-2 py-1 text-xs">{a.enabled ? "Désactiver" : "Activer"}</button>
                      </ActionForm>
                    )}
                  </div>
                  {a.description && <p className="text-xs text-muted">{a.description}</p>}
                  <p className="mt-1 text-xs text-muted">
                    Quand : {AUTOMATION_TRIGGERS.find((t) => t.key === a.trigger)?.label ?? a.trigger} · {a.steps.length} étape(s) : {a.steps.map((s) => (s.type === "action" ? s.tool : s.type)).join(" → ")}
                  </p>
                </li>
              ))}
            </ul>
          ) : <Empty>Aucune automatisation.</Empty>}
        </Card>
        <Card title="Dernières exécutions">
          {runs.length ? (
            <ul className="divide-y divide-line">
              {runs.map((r) => (
                <li key={r.id} className="py-2 text-sm">
                  <div className="flex items-center gap-2">
                    <Badge tone={RUN[r.status]?.tone}>{RUN[r.status]?.label ?? r.status}</Badge>
                    <span className="flex-1">{autos.find((a) => a.id === r.automationId)?.name}</span>
                    <span className="text-xs text-muted">{dateTimeFr(r.createdAt)}</span>
                  </div>
                  {r.log.length > 0 && <p className="mt-1 text-xs text-muted">{r.log[r.log.length - 1].message}</p>}
                  {r.error && <p className="text-xs text-danger">{r.error}</p>}
                </li>
              ))}
            </ul>
          ) : <Empty>Aucune exécution pour l&apos;instant.</Empty>}
        </Card>
      </div>
    </>
  );
}
