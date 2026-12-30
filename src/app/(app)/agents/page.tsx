import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { AGENTS, AGENT_KEYS } from "@/server/ai/agents";
import { listAgentRuns } from "@/server/ai/orchestrator";
import { getProvider } from "@/server/ai/providers";
import { TOOLS } from "@/server/ai/tools";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, Empty, Field, PageHeader } from "@/components/ui";
import { PendingAction } from "@/components/pending-actions";
import { listPendingActions } from "@/server/ai/executor";
import { saveAgentsSettingsAction, saveJobAction } from "@/app/_actions/admin";
import { listJobs } from "@/server/services/jobs";
import { dateTimeFr } from "@/lib/format";

export const metadata = { title: "Agents IA" };

const STATUS: Record<string, { label: string; tone: "gray" | "green" | "red" | "blue" }> = {
  running: { label: "En cours", tone: "blue" },
  done: { label: "Terminé", tone: "green" },
  error: { label: "Erreur", tone: "red" },
  skipped: { label: "Ignoré", tone: "gray" },
};

export default async function AgentsPage() {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  if (!can(ctx, "ai.use")) return <PageHeader title="Agents IA" subtitle="Vous n'avez pas accès aux agents." />;
  const [runs, pending] = await Promise.all([listAgentRuns(ctx), listPendingActions(ctx)]);
  const configured = !!getProvider();
  const s = ctx.settings.agents ?? {};
  const jobs = can(ctx, "ai.configure") ? await listJobs(ctx) : null;
  return (
    <>
      <PageHeader title="Agents IA" subtitle="Ils surveillent l'entreprise en arrière-plan, se passent le relais et préparent des actions que vous validez." />
      {!configured && <p className="mb-4 rounded-lg border border-line bg-soft px-3 py-2 text-sm">Aucun fournisseur IA n&apos;est configuré : les agents sont à l&apos;arrêt.</p>}
      {pending.length > 0 && (
        <Card title={`Actions à valider (${pending.length})`} className="mb-4">
          <div className="divide-y divide-line">
            {pending.map((p) => (
              <PendingAction key={p.id} id={p.id} summary={p.summary} agent={p.agent} />
            ))}
          </div>
        </Card>
      )}
      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <Card title="Dernières missions">
          {runs.length === 0 ? (
            <Empty>Aucune mission pour l&apos;instant. Les agents se lancent sur les alertes, ou quand vous leur confiez une mission depuis l&apos;assistant.</Empty>
          ) : (
            <ul className="divide-y divide-line">
              {runs.map((r) => (
                <li key={r.id} className="py-3">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-medium">{AGENTS[r.agent as keyof typeof AGENTS]?.label ?? r.agent}</span>
                    <Badge tone={STATUS[r.status]?.tone}>{STATUS[r.status]?.label ?? r.status}</Badge>
                    <span className="text-xs text-muted">
                      {dateTimeFr(r.createdAt)} · {r.trigger.startsWith("alert:") ? "sur alerte" : "mission confiée"}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-muted">{r.instructions}</p>
                  {r.output && <p className="mt-2 whitespace-pre-wrap text-sm">{r.output}</p>}
                  {r.actions.filter((a) => a.status === "pending_approval").length > 0 && (
                    <p className="mt-1 text-xs text-accent">{r.actions.filter((a) => a.status === "pending_approval").length} action(s) préparée(s), à valider ci-dessus.</p>
                  )}
                  {r.error && <p className="mt-1 text-xs text-danger">Erreur technique pendant la mission.</p>}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <div className="space-y-4">
          {can(ctx, "ai.configure") && (
            <Card title="Réglages">
              <ActionForm action={saveAgentsSettingsAction}>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="enabled" value="1" defaultChecked={s.enabled !== false} /> Agents actifs en arrière-plan
                </label>
                <Field label="Missions maximum par 24 h" name="dailyLimit" type="number" min={0} max={500} defaultValue={String(s.dailyLimit ?? 20)} className="mt-2" />
                <p className="mt-2 text-xs text-muted">Leurs écritures suivent les niveaux d&apos;autonomie des Paramètres ; les actions sensibles demandent toujours votre confirmation.</p>
              </ActionForm>
            </Card>
          )}
          {jobs && (
            <Card title="Tâches programmées">
              <ul className="space-y-3">
                {jobs.map((j) => (
                  <li key={j.kind} className="text-sm">
                    <ActionForm action={saveJobAction} submit="Enregistrer" variant="secondary" className="space-y-1">
                      <input type="hidden" name="kind" value={j.kind} />
                      <label className="flex items-center gap-2 font-medium">
                        <input type="checkbox" name="enabled" value="1" defaultChecked={j.enabled} /> {j.label}
                      </label>
                      <p className="text-xs text-muted">{j.description} Dernière exécution : {j.lastRunAt ? dateTimeFr(j.lastRunAt) : "jamais"}.</p>
                      {j.hour != null && <Field label="Heure d'envoi (heure de Paris)" name="hour" type="number" min={0} max={23} defaultValue={String(j.hour)} />}
                    </ActionForm>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <Card title="L'équipe d'agents">
            <ul className="space-y-3">
              {AGENT_KEYS.map((k) => (
                <li key={k} className="text-sm">
                  <p className="font-medium">
                    {AGENTS[k].label} <span className="text-xs font-normal text-muted">· {TOOLS.filter((t) => t.agent === k && t.kind !== "read" && !t.chatOnly).length} actions</span>
                  </p>
                  <p className="text-xs text-muted">{AGENTS[k].mission}</p>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
