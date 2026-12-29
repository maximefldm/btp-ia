import "server-only";
import { and, eq, inArray, lte, sql } from "drizzle-orm";
import { withSystem } from "../db";
import { automationRuns, automations, domainEvents, memberships, type AutomationActionLog, type AutomationStep } from "../db/schema";
import { rateLimit } from "../lib/rate-limit";
import { loadCtx, type Ctx } from "../permissions";

type Event = typeof domainEvents.$inferSelect;
type Run = typeof automationRuns.$inferSelect;
type Automation = typeof automations.$inferSelect;

/** Une automatisation ne se redéclenche jamais elle-même, et une cascade s'arrête après 5 automatisations. */
const MAX_CHAIN = 5;
/** Au-delà, l'automatisation est désactivée et les dirigeants prévenus. */
const MAX_RUNS_PER_DAY = 500;

/** Remplace {{event.xxx}} et {{payload.xxx}} dans les valeurs (récursif). */
export function interpolate(value: unknown, scope: Record<string, unknown>): unknown {
  if (typeof value === "string") {
    const whole = value.match(/^\{\{\s*([\w.]+)\s*\}\}$/);
    if (whole) return getPath(scope, whole[1]) ?? null;
    return value.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, p) => {
      const v = String(getPath(scope, p) ?? "");
      return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v.split("-").reverse().join("/") : v; // texte lu par une personne : date à la française
    });
  }
  if (Array.isArray(value)) return value.map((v) => interpolate(v, scope));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, interpolate(v, scope)]));
  return value;
}

function getPath(obj: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), obj);
}

function checkCondition(step: Extract<AutomationStep, { type: "condition" }>, scope: Record<string, unknown>) {
  const v = getPath(scope, step.field);
  switch (step.op) {
    case "exists":
      return step.value === false ? v == null : v != null;
    case "eq":
      return v === step.value || (v != null && String(v) === String(step.value));
    case "neq":
      return v == null ? step.value != null : String(v) !== String(step.value);
    case "gt":
      return Number(v) > Number(step.value);
    case "lt":
      return Number(v) < Number(step.value);
  }
}

/** Les actions s'exécutent avec les permissions du créateur de l'automatisation (jamais au-delà). */
async function ctxFor(a: Automation): Promise<Ctx | null> {
  let userId = a.createdBy;
  if (!userId) {
    const [owner] = await withSystem((tx) => tx.select({ userId: memberships.userId }).from(memberships).where(and(eq(memberships.companyId, a.companyId), eq(memberships.role, "owner"))).limit(1));
    userId = owner?.userId ?? null;
  }
  if (!userId) return null;
  try {
    const ctx = await loadCtx(userId, a.companyId);
    return { ...ctx, actor: "system", agent: "automation" };
  } catch {
    return null; // créateur parti ou désactivé : l'automatisation ne s'exécute plus
  }
}

export async function runAutomationsForEvent(ev: Event) {
  const list = await withSystem((tx) =>
    tx
      .select()
      .from(automations)
      .where(and(eq(automations.companyId, ev.companyId), eq(automations.enabled, true), eq(automations.trigger, ev.type))),
  );
  for (const a of list) {
    // Idempotence : une seule exécution par (automatisation, événement), même après redémarrage.
    const [run] = await withSystem((tx) =>
      tx
        .insert(automationRuns)
        .values({ companyId: ev.companyId, automationId: a.id, eventId: ev.id, idempotencyKey: ev.id })
        .onConflictDoNothing()
        .returning(),
    );
    if (!run) continue;
    if (ev.automationChain.includes(a.id) || ev.automationChain.length >= MAX_CHAIN) {
      await appendLog(run, 0, "Arrêt : cette automatisation se redéclencherait elle-même (boucle)", false, { status: "cancelled", error: "loop" });
      continue;
    }
    if (!(await rateLimit(`automation:${a.id}`, MAX_RUNS_PER_DAY, 24 * 60 * 60_000))) {
      await stopRunaway(a, run);
      continue;
    }
    await executeRun(a, run, ev);
  }
}

async function stopRunaway(a: Automation, run: Run) {
  await appendLog(run, 0, `Plafond de ${MAX_RUNS_PER_DAY} exécutions par jour atteint : automatisation désactivée`, false, { status: "cancelled", error: "daily_limit" });
  const { notify } = await import("../events/processor");
  await withSystem(async (tx) => {
    await tx.update(automations).set({ enabled: false }).where(eq(automations.id, a.id));
    const leaders = await tx.select({ u: memberships.userId }).from(memberships).where(and(eq(memberships.companyId, a.companyId), eq(memberships.status, "active"), inArray(memberships.role, ["owner", "admin"])));
    await notify(tx, a.companyId, leaders.map((l) => l.u), { type: "automation", title: `Automatisation « ${a.name} » désactivée`, body: `Elle s'est lancée plus de ${MAX_RUNS_PER_DAY} fois en une journée. Vérifiez-la avant de la réactiver.`, link: "/automations", priority: 1 });
  });
}

async function appendLog(run: Run, step: number, message: string, ok: boolean, patch: Partial<Run> = {}) {
  await withSystem((tx) =>
    tx
      .update(automationRuns)
      .set({ ...patch, log: sql`${automationRuns.log} || ${JSON.stringify([{ at: new Date().toISOString(), step, message, ok }])}::jsonb` })
      .where(eq(automationRuns.id, run.id)),
  );
}

/** Ce qu'une action a rendu, gardé pour les étapes suivantes et pour « Défaire ». Un résultat trop long est réduit à ses repères. */
function actionLog(step: number, tool: string, result: unknown): AutomationActionLog {
  const r = (result && typeof result === "object" && !Array.isArray(result) ? result : { value: result ?? null }) as Record<string, unknown>;
  const small = JSON.stringify(r).length <= 20_000 ? r : Object.fromEntries(Object.entries(r).filter(([, v]) => v == null || (typeof v !== "object" && String(v).length <= 2000)));
  return { step, tool, at: new Date().toISOString(), result: small };
}
/** Page de l'élément concerné : la notification y mène. */
function linkOf(ev: Event) {
  const path = { site: "/sites/", purchase_order: "/purchases/", document: "/documents/", invoice: "/invoices/", quote: "/quotes/", task: "/planning/tasks/", worker: "/team/" }[ev.entityType ?? ""];
  const siteId = (ev.payload as Record<string, unknown>).siteId;
  return path && ev.entityId ? `${path}${ev.entityId}` : typeof siteId === "string" ? `/sites/${siteId}` : undefined;
}

async function executeRun(a: Automation, run: Run, ev: Event, startStep = run.currentStep) {
  const base = await ctxFor(a);
  const ctx = base && { ...base, automationChain: [...ev.automationChain, a.id] };
  if (!ctx) {
    await appendLog(run, startStep, "Aucun utilisateur habilité pour exécuter cette automatisation", false, { status: "failed", error: "no_actor" });
    return;
  }
  const actions = [...run.actions];
  // {{result.xxx}} : ce que la dernière action a renvoyé, y compris après une attente ou une validation.
  const scope = { event: { id: ev.id, type: ev.type, entityId: ev.entityId, entityType: ev.entityType }, payload: ev.payload, result: (actions.at(-1)?.result ?? {}) as Record<string, unknown> };
  if (startStep === 0) {
    for (const c of a.conditions) {
      if (c.type === "condition" && !checkCondition(c, scope)) {
        await appendLog(run, 0, "Pas concerné cette fois : rien à faire", true, { status: "completed" });
        return;
      }
    }
  }
  const { executeTool } = await import("../ai/executor");
  const { notify } = await import("../events/processor");
  for (let i = startStep; i < a.steps.length; i++) {
    const step = a.steps[i];
    try {
      if (step.type === "condition") {
        if (!checkCondition(step, scope)) {
          await appendLog(run, i, step.stopIfFalse !== false ? `Rien de plus à faire${scope.result.summary ? ` : ${scope.result.summary}` : ""}` : "Condition non remplie, on continue", true, step.stopIfFalse !== false ? { status: "completed", currentStep: i + 1 } : { currentStep: i + 1 });
          if (step.stopIfFalse !== false) return;
        }
        continue;
      }
      if (step.type === "delay") {
        await appendLog(run, i, `Attente de ${step.minutes} min`, true, { status: "waiting", currentStep: i + 1, resumeAt: new Date(Date.now() + step.minutes * 60000) });
        return;
      }
      if (step.type === "notify") {
        const roles = step.roles ?? [];
        await withSystem(async (tx) => {
          const users = roles.length
            ? (await tx.select({ userId: memberships.userId }).from(memberships).where(and(eq(memberships.companyId, a.companyId), eq(memberships.status, "active"), inArray(memberships.role, roles as ("owner" | "admin")[])))).map((r) => r.userId)
            : [];
          await notify(tx, a.companyId, [...users, ...(step.userIds ?? [])], { type: "automation", title: String(interpolate(step.title, scope)), body: step.body ? String(interpolate(step.body, scope)) : undefined, link: linkOf(ev) });
        });
        await appendLog(run, i, "Notification envoyée", true, { currentStep: i + 1 });
        continue;
      }
      if (step.type === "action") {
        const input = interpolate(step.input, scope);
        const res = await executeTool(ctx, step.tool, input, { mode: "background", requireApproval: step.requiresApproval, meta: { runId: run.id } });
        if (res.status === "pending_approval") {
          await appendLog(run, i, `En attente de validation : ${res.summary}`, true, { status: "waiting_approval", currentStep: i + 1 });
          return;
        }
        if (res.status === "error") throw new Error(res.error);
        if (res.status === "proposed") {
          await appendLog(run, i, `Action proposée seulement (autonomie niveau 1) : ${res.summary}`, true, { currentStep: i + 1 });
          continue;
        }
        const done = actionLog(i, step.tool, res.result);
        actions.push(done);
        scope.result = done.result as Record<string, unknown>;
        await appendLog(run, i, String(scope.result.summary ?? res.summary ?? `Action exécutée : ${step.tool}`), true, { currentStep: i + 1, actions });
      }
    } catch (e) {
      await appendLog(run, i, String(e instanceof Error ? e.message : e), false, { status: "failed", error: String(e).slice(0, 1000), currentStep: i });
      return;
    }
  }
  await withSystem((tx) => tx.update(automationRuns).set({ status: "completed" }).where(eq(automationRuns.id, run.id)));
}

/** Reprise des exécutions en attente d'un délai (appelée par le processeur / worker). */
export async function resumeWaitingRuns() {
  const due = await withSystem((tx) =>
    tx
      .update(automationRuns)
      .set({ status: "running" })
      .where(and(eq(automationRuns.status, "waiting"), lte(automationRuns.resumeAt, new Date())))
      .returning(),
  );
  for (const run of due) await resume(run);
  await recoverInterruptedRuns();
}

/** Exécutions coupées en route (serveur arrêté ou endormi) : reprises, sauf si une action a pu partir, pour ne jamais la faire deux fois. */
async function recoverInterruptedRuns() {
  const stuck = await withSystem((tx) =>
    tx
      .update(automationRuns)
      .set({ updatedAt: new Date() })
      .where(and(eq(automationRuns.status, "running"), lte(automationRuns.updatedAt, new Date(Date.now() - 15 * 60_000))))
      .returning(),
  );
  for (const run of stuck) {
    const [a] = await withSystem((tx) => tx.select({ steps: automations.steps }).from(automations).where(eq(automations.id, run.automationId)));
    if (a?.steps[run.currentStep]?.type === "action") {
      await appendLog(run, run.currentStep, "Interrompue pendant une action : vérifiez si elle a été faite", false, { status: "failed", error: "interrupted" });
    } else await resume(run);
  }
}

export async function resumeRunAfterApproval(runId: string, ok: boolean, done?: { tool: string; result: unknown; summary?: string }) {
  const [run] = await withSystem((tx) =>
    tx
      .update(automationRuns)
      .set({ status: ok ? "running" : "cancelled" })
      .where(and(eq(automationRuns.id, runId), eq(automationRuns.status, "waiting_approval")))
      .returning(),
  );
  if (!run) return;
  if (!ok) return appendLog(run, run.currentStep, "Action refusée ou impossible : arrêt", false);
  if (done) {
    run.actions = [...run.actions, actionLog(run.currentStep - 1, done.tool, done.result)];
    await appendLog(run, run.currentStep - 1, `Validée et exécutée : ${done.summary ?? done.tool}`, true, { actions: run.actions });
  }
  await resume(run);
}

async function resume(run: Run) {
  const [a] = await withSystem((tx) => tx.select().from(automations).where(eq(automations.id, run.automationId)));
  const [ev] = run.eventId ? await withSystem((tx) => tx.select().from(domainEvents).where(eq(domainEvents.id, run.eventId!))) : [];
  if (!a || !ev || !a.enabled) {
    await withSystem((tx) => tx.update(automationRuns).set({ status: "cancelled" }).where(eq(automationRuns.id, run.id)));
    return;
  }
  await executeRun(a, run, ev, run.currentStep);
}
