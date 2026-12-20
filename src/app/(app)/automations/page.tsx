import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { BUILT_IN, autoActivity, listAutomations, listRuns } from "@/server/services/automations";
import { Stat } from "@/components/ui";
import { Bell, Bot, CheckCircle2, Radar } from "lucide-react";
import { PALETTE } from "@/components/charts";
import { ActionForm } from "@/components/action-form";
import Link from "next/link";
import { Badge, Card, Empty, LinkButton, PageHeader } from "@/components/ui";
import { AUTOMATION_TRIGGERS } from "@/lib/automation-triggers";
import { dateTimeFr } from "@/lib/format";
import { toggleAutomationAction } from "@/app/_actions/admin";

export const metadata = { title: "Automatisations" };

/** Libellés lisibles des actions utilisées par les automatisations. */
const TOOL_LABEL: Record<string, string> = {
  create_site_from_quote: "créer le chantier complet",
  send_invoice_reminder: "relancer le client",
  create_invoice_from_quote: "préparer la facture",
  classify_document: "classer le document",
  create_task: "créer une tâche",
  create_purchase_order: "préparer une commande",
  send_client_message: "écrire au client",
  send_site_message: "écrire à l'équipe",
  create_appointment: "prendre rendez-vous",
  shift_site: "décaler le chantier",
};
const STEP = (s: { type: string; tool?: string; minutes?: number; requiresApproval?: boolean }) =>
  s.type === "action" ? `${TOOL_LABEL[s.tool ?? ""] ?? s.tool}${s.requiresApproval ? " (après validation)" : ""}` : s.type === "notify" ? "prévenir" : s.type === "delay" ? `attendre ${s.minutes! >= 1440 ? `${Math.round(s.minutes! / 1440)} j` : `${s.minutes} min`}` : "vérifier une condition";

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
  const [autos, runs, act] = await Promise.all([listAutomations(ctx), listRuns(ctx), autoActivity(ctx)]);
  return (
    <>
      <PageHeader
        title="Automatisations"
        subtitle="Créez-les avec l'éditeur, ou décrivez-les à l'assistant : « Quand un devis est accepté, crée le chantier et préviens le chef de chantier. »"
        actions={can(ctx, "automations.write") ? <LinkButton href="/automations/edit">Nouvelle automatisation</LinkButton> : undefined}
      />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Automatisations exécutées (7 j)" icon={<CheckCircle2 size={14} aria-hidden />} color={PALETTE.ok} value={act.runs} hint={act.toApprove ? <span className="text-warn">{act.toApprove} à valider</span> : `${act.runsDone} terminée(s)`} />
        <Stat label="Problèmes détectés (7 j)" icon={<Radar size={14} aria-hidden />} color={PALETTE.warn} value={act.alerts} hint={`${act.alertsResolved} résolu(s) d'eux-mêmes`} />
        <Stat label="Tâches des agents IA (7 j)" icon={<Bot size={14} aria-hidden />} color={PALETTE.revenue} value={act.agentTasks} />
        <Stat label="Relances et messages traités (7 j)" icon={<Bell size={14} aria-hidden />} color={PALETTE.collected} value={act.other} hint={act.monitorAt ? `Dernière surveillance : ${dateTimeFr(act.monitorAt)}` : "Surveillance pas encore lancée"} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={`Vos automatisations (${autos.filter((a) => a.enabled).length} actives)`}>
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
                    Quand : {AUTOMATION_TRIGGERS.find((t) => t.key === a.trigger)?.label ?? a.trigger} → {a.steps.map((s) => STEP(s as Parameters<typeof STEP>[0])).join(" → ")}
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
        <Card title="Toujours actif : réactions intégrées">
          <ul className="list-disc space-y-1.5 pl-4 text-sm text-ink-2">
            {BUILT_IN.reactions.map((r) => <li key={r}>{r}</li>)}
          </ul>
        </Card>
        <div className="space-y-4">
          <Card title="Surveillance automatique (toutes les 15 minutes, même application fermée)">
            <ul className="grid gap-1 text-sm text-ink-2 sm:grid-cols-2">
              {BUILT_IN.monitoring.map((r) => <li key={r} className="flex items-start gap-1.5"><span className="mt-1.5 inline-block h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: PALETTE.ok }} />{r}</li>)}
            </ul>
          </Card>
          <Card title="Agents IA en arrière-plan">
            <ul className="list-disc space-y-1.5 pl-4 text-sm text-ink-2">
              {BUILT_IN.agents.map((r) => <li key={r}>{r}</li>)}
            </ul>
            <p className="mt-2 text-xs text-muted">Les actions qui touchent vos clients ou vos données attendent votre validation, selon le niveau d&apos;autonomie choisi dans Paramètres.</p>
          </Card>
        </div>
      </div>
    </>
  );
}
