import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { BUILT_IN, autoActivity, listAutomations, listRuns } from "@/server/services/automations";
import { Stat } from "@/components/ui";
import { Bell, Bot, CheckCircle2, History, Radar, ShieldCheck, Zap } from "lucide-react";
import { PALETTE } from "@/components/charts";
import { ActionForm } from "@/components/action-form";
import Link from "@/components/link";
import { Badge, Card, Empty, Lead, LinkButton, PageHeader } from "@/components/ui";
import { AUTOMATION_TRIGGERS } from "@/lib/automation-triggers";
import { dateTimeFr } from "@/lib/format";
import { AutoSendCard } from "@/components/auto-send-card";
import { canSetAutoSend, listAutoMessages } from "@/server/services/auto-send";
import { getConnection } from "@/server/integrations/connections";
import { emailReady } from "@/server/integrations/email";
import { autoSendOf } from "@/lib/auto-send";
import { undoRunAction } from "@/app/_actions/automations";
import { runUndoable } from "@/server/ai/undo";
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
  delivery_impact: "trouver les tâches touchées",
  absence_replacements: "chercher qui peut remplacer",
  plan_change_impact: "lister ce qui est à revoir",
  restock_need: "calculer le besoin",
  prepare_restock: "préparer la commande",
  auto_order: "l'envoyer si elle est sous votre plafond",
  document_match: "reconnaître le chantier",
  file_document: "classer dans le chantier",
  apply_replan: "recalculer le planning",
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

/** Le déroulé en étiquettes : déclencheur, puis chaque étape. */
function Steps({ trigger, steps }: { trigger: string; steps: string[] }) {
  return (
    <ol className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[13px]">
      <li className="rounded-md bg-accent-soft px-2 py-0.5 font-medium text-accent">{trigger}</li>
      {steps.map((x, i) => <li key={i} className="flex items-center gap-1.5"><span aria-hidden className="text-muted">→</span><span className="rounded-md bg-soft px-2 py-0.5 text-ink">{x[0].toUpperCase() + x.slice(1)}</span></li>)}
    </ol>
  );
}

function Always({ title, icon, items, note }: { title: string; icon: React.ReactNode; items: string[]; note?: string }) {
  return (
    <Card title={title} icon={icon}>
      <ul className="space-y-2.5 text-sm">{items.map((x) => <li key={x}><Lead>{x}</Lead></li>)}</ul>
      {note && <p className="mt-3 border-t border-line pt-3 text-[13px] text-ink-2">{note}</p>}
    </Card>
  );
}

export default async function AutomationsPage() {
  const ctx = await requireCtx();
  const [autos, runs, act] = await Promise.all([listAutomations(ctx), listRuns(ctx), autoActivity(ctx)]);
  const canWrite = can(ctx, "automations.write");
  const [messages, mail, phone] = canSetAutoSend(ctx) ? await Promise.all([listAutoMessages(ctx), emailReady(ctx.companyId), getConnection(ctx.companyId, "twilio")]) : [];
  return (
    <>
      <PageHeader
        title="Automatisations"
        subtitle="Ce que BTP IA fait à votre place, sans que vous ayez à y penser."
        actions={can(ctx, "automations.write") ? <LinkButton href="/automations/edit">Nouvelle automatisation</LinkButton> : undefined}
        stats={<>
        <Stat label="Exécutées en 7 jours" icon={<CheckCircle2 size={17} aria-hidden />} value={act.runs} hint={act.toApprove ? <span className="text-warn">{act.toApprove} à valider</span> : `${act.runsDone} terminée(s)`} />
        <Stat label="Problèmes détectés" icon={<Radar size={17} aria-hidden />} value={act.alerts} hint={`${act.alertsResolved} résolu(s) d'eux-mêmes`} />
        <Stat label="Tâches des agents IA" icon={<Bot size={17} aria-hidden />} value={act.agentTasks} />
        <Stat label="Relances et messages" icon={<Bell size={17} aria-hidden />} value={act.other} hint={act.monitorAt ? `Dernière surveillance : ${dateTimeFr(act.monitorAt)}` : "Surveillance pas encore lancée"} />
        </>}
      />
      {messages && <AutoSendCard settings={autoSendOf(ctx.settings)} mail={!!mail} sms={phone?.status === "connected"} orderReady={autos.some((a) => a.enabled && a.trigger === "stock.low" && a.steps.some((x) => (x as { tool?: string }).tool === "auto_order"))} messages={messages} />}
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <Card title="Vos automatisations" icon={<Zap size={17} />} className="lg:col-span-2" actions={<span className="text-sm font-semibold text-ok">{autos.filter((a) => a.enabled).length} actives</span>}>
          {autos.length ? (
            <ul className="divide-y divide-line">
              {autos.map((a) => (
                <li key={a.id} className="py-3">
                  <div className="flex items-start gap-3 [&_form>div]:mt-0">
                    <div className="min-w-0 flex-1">
                      {can(ctx, "automations.write") ? (
                        <Link href={`/automations/edit?id=${a.id}`} className={`font-semibold hover:underline ${a.enabled ? "" : "text-muted"}`}>{a.name}</Link>
                      ) : (
                        <span className="font-semibold">{a.name}</span>
                      )}
                      <Steps trigger={AUTOMATION_TRIGGERS.find((t) => t.key === a.trigger)?.label ?? a.trigger} steps={a.steps.map((s) => STEP(s as Parameters<typeof STEP>[0]))} />
                      {a.description && (
                        <details className="mt-1.5 text-[13px]">
                          <summary className="cursor-pointer text-accent">En détail</summary>
                          <p className="mt-1 text-ink-2">{a.description}</p>
                        </details>
                      )}
                    </div>
                    {can(ctx, "automations.write") ? (
                      <ActionForm action={toggleAutomationAction} hideSubmit>
                        <input type="hidden" name="id" value={a.id} />
                        <input type="hidden" name="enabled" value={a.enabled ? "0" : "1"} />
                        <button role="switch" aria-checked={a.enabled} aria-label={a.name} title={a.enabled ? "Active : appuyer pour arrêter" : "Arrêtée : appuyer pour activer"} className="press inline-flex items-center">
                          <span className={`inline-flex h-6 w-10 items-center rounded-full p-0.5 ${a.enabled ? "justify-end bg-ok-fill" : "justify-start bg-line-2"}`}><span className="h-5 w-5 rounded-full bg-white" /></span>
                        </button>
                      </ActionForm>
                    ) : <Badge tone={a.enabled ? "green" : "gray"}>{a.enabled ? "Active" : "Arrêtée"}</Badge>}
                  </div>
                </li>
              ))}
            </ul>
          ) : <Empty>Aucune automatisation.</Empty>}
        </Card>
        <Card title="Dernières exécutions" icon={<History size={17} />}>
          {runs.length ? (
            <ul className="divide-y divide-line">
              {runs.map((r) => (
                <li key={r.id} className="py-2 text-sm">
                  <div className="flex items-center gap-2">
                    <Badge tone={RUN[r.status]?.tone}>{RUN[r.status]?.label ?? r.status}</Badge>
                    <span className="min-w-0 flex-1 font-semibold">{autos.find((a) => a.id === r.automationId)?.name}</span>
                    <span className="text-xs text-muted">{dateTimeFr(r.createdAt)}</span>
                  </div>
                  {r.log.length > 0 && <p className={`mt-1 text-[13px] ${r.error ? "text-danger" : "text-ink-2"}`}>{r.log[r.log.length - 1].message}</p>}
                  <div className="mt-1 flex flex-wrap items-start gap-x-4 gap-y-1 text-[13px]">
                    {r.log.length > 1 && (
                      <details className="min-w-0 flex-1">
                        <summary className="cursor-pointer text-accent">Voir les {r.log.length} étapes</summary>
                        <ol className="mt-1 space-y-1">
                          {r.log.map((l, i) => <li key={i}><span className="tabular-nums text-muted">{dateTimeFr(l.at)}</span> <span className={l.ok ? "" : "text-danger"}>{l.message}</span></li>)}
                        </ol>
                      </details>
                    )}
                    {r.actions.some((a) => a.undoneAt) && <Badge tone="gray">Défaite</Badge>}
                    {canWrite && ["completed", "failed", "cancelled"].includes(r.status) && runUndoable(r) && <ActionForm action={undoRunAction} submit="Défaire" variant="secondary"><input type="hidden" name="id" value={r.id} /></ActionForm>}
                  </div>
                </li>
              ))}
            </ul>
          ) : <Empty>Aucune exécution pour l&apos;instant.</Empty>}
        </Card>
      </div>
      <h2 className="mb-3 mt-8 text-lg font-semibold">Toujours actif, sans rien régler</h2>
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <Always title="Réactions immédiates" icon={<Zap size={17} />} items={BUILT_IN.reactions} />
        <Always title="Surveillance" icon={<ShieldCheck size={17} />} items={BUILT_IN.monitoring} note="Vérifié régulièrement, même application fermée." />
        <Always title="Agents IA" icon={<Bot size={17} />} items={BUILT_IN.agents} note="Ce qui touche vos clients ou vos données attend votre accord, selon le niveau d'autonomie choisi dans Paramètres." />
      </div>
    </>
  );
}
