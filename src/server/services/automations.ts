import "server-only";
import { z } from "zod";
import { desc, eq } from "drizzle-orm";
import { automationRuns, automations } from "../db/schema";
import { requirePerm, type Ctx } from "../permissions";
import { record } from "../events/record";
import { notFound } from "../lib/errors";
import { mutate, parse, read, zText, parsePartial } from "./_base";
import { TRIGGER_KEYS } from "@/lib/automation-triggers";

const stepSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("action"), tool: z.string().min(1).max(60), input: z.record(z.string(), z.unknown()).default({}), requiresApproval: z.boolean().optional() }),
  z.object({ type: z.literal("notify"), roles: z.array(z.string()).optional(), userIds: z.array(z.string()).optional(), title: z.string().min(1).max(200), body: z.string().max(2000).optional() }),
  z.object({ type: z.literal("delay"), minutes: z.number().int().min(1).max(60 * 24 * 90) }),
  z.object({ type: z.literal("condition"), field: z.string().min(1).max(100), op: z.enum(["eq", "neq", "gt", "lt", "exists"]), value: z.unknown().optional(), stopIfFalse: z.boolean().optional() }),
]);

export const automationInput = z.object({
  name: zText(200),
  description: z.string().max(2000).nullish(),
  trigger: z.string().refine((t) => TRIGGER_KEYS.includes(t), "Déclencheur inconnu").describe("Type d'événement déclencheur"),
  conditions: z.array(stepSchema).max(20).default([]),
  steps: z.array(stepSchema).min(1).max(30),
  enabled: z.boolean().default(true),
});

export async function listAutomations(ctx: Ctx) {
  requirePerm(ctx, "automations.read");
  return read(ctx, (tx) => tx.select().from(automations).orderBy(desc(automations.createdAt), automations.name));
}

export async function listRuns(ctx: Ctx, automationId?: string) {
  requirePerm(ctx, "automations.read");
  return read(ctx, (tx) =>
    tx
      .select()
      .from(automationRuns)
      .where(automationId ? eq(automationRuns.automationId, automationId) : undefined)
      .orderBy(desc(automationRuns.createdAt))
      .limit(100),
  );
}

export async function createAutomation(ctx: Ctx, input: z.input<typeof automationInput>) {
  requirePerm(ctx, "automations.write");
  const data = parse(automationInput, input);
  return mutate(ctx, async (tx) => {
    // Les actions s'exécuteront avec les permissions du créateur, jamais au-delà.
    const [a] = await tx.insert(automations).values({ ...data, companyId: ctx.companyId, createdBy: ctx.userId }).returning();
    await record(tx, ctx, { type: "automation.created", entityType: "automation", entityId: a.id, payload: { name: a.name, trigger: a.trigger } });
    return a;
  });
}

export async function updateAutomation(ctx: Ctx, id: string, input: Partial<z.input<typeof automationInput>>) {
  requirePerm(ctx, "automations.write");
  const data = parsePartial(automationInput, input);
  return mutate(ctx, async (tx) => {
    const [a] = await tx.update(automations).set(data).where(eq(automations.id, id)).returning();
    if (!a) throw notFound("Automatisation");
    await record(tx, ctx, { type: "automation.updated", entityType: "automation", entityId: id, payload: { changes: Object.keys(data), enabled: a.enabled } });
    return a;
  });
}

export async function deleteAutomation(ctx: Ctx, id: string) {
  requirePerm(ctx, "automations.write");
  return mutate(ctx, async (tx) => {
    const [a] = await tx.delete(automations).where(eq(automations.id, id)).returning();
    if (!a) throw notFound("Automatisation");
    await record(tx, ctx, { type: "automation.deleted", entityType: "automation", entityId: id, payload: { name: a.name } });
    return a;
  });
}

/** Automatisations proposées par défaut à la création de l'entreprise (désactivables). */
export const DEFAULT_AUTOMATIONS: z.input<typeof automationInput>[] = [
  {
    name: "Devis accepté → chantier",
    description: "Crée le chantier, son dossier documentaire, les tâches par section, l'échéancier (acompte et solde) et la liste du matériel, puis prévient le patron.",
    trigger: "quote.accepted",
    conditions: [{ type: "condition", field: "payload.siteId", op: "exists", value: false, stopIfFalse: true }],
    steps: [{ type: "action", tool: "create_site_from_quote", input: { quoteId: "{{event.entityId}}" } }],
  },
  {
    name: "Relances factures impayées",
    description: "Rappel puis relance ferme, sept et quatorze jours après l'échéance (réglable) ; ensuite, mise en demeure préparée, envoyée seulement après votre relecture. Arrêt au paiement ou dès que le client répond.",
    trigger: "invoice.overdue",
    steps: [{ type: "action", tool: "send_invoice_reminder", input: { invoiceId: "{{event.entityId}}" } }],
  },
  {
    name: "Absence → alerte planning",
    description: "Prévient les responsables des chantiers impactés par une absence.",
    trigger: "absence.created",
    steps: [{ type: "notify", roles: ["owner", "admin", "site_manager"], title: "Absence : {{payload.workerName}}", body: "Du {{payload.startDate}} au {{payload.endDate}}. Vérifiez les chantiers impactés." }],
  },
  {
    name: "Chantier terminé → facture finale",
    description: "Quand un chantier passe en « Terminé », prépare la facture de solde depuis le devis (à valider avant émission).",
    trigger: "site.status_changed",
    conditions: [
      { type: "condition", field: "payload.to.status", op: "eq", value: "completed", stopIfFalse: true },
      { type: "condition", field: "payload.quoteId", op: "exists", value: true, stopIfFalse: true },
    ],
    steps: [
      { type: "action", tool: "create_invoice_from_quote", input: { quoteId: "{{payload.quoteId}}", kind: "final" }, requiresApproval: true },
      { type: "notify", roles: ["owner", "admin"], title: "Chantier « {{payload.name}} » terminé", body: "La facture de solde est préparée. Pensez au procès-verbal de réception." },
    ],
  },
  {
    name: "Demande de modification du client → avenant",
    description: "Prévient le patron pour chiffrer un avenant avant de faire les travaux supplémentaires.",
    trigger: "site.change_request_reported",
    steps: [{ type: "notify", roles: ["owner", "admin"], title: "Demande de modification : {{payload.title}}", body: "À chiffrer en avenant et faire signer avant exécution." }],
  },
  {
    name: "Livraison en retard → chef de chantier",
    description: "Prévient les responsables pour réorganiser les tâches qui dépendent de la livraison.",
    trigger: "delivery.delayed",
    steps: [{ type: "notify", roles: ["owner", "admin", "site_manager"], title: "Livraison en retard", body: "Vérifiez les tâches qui attendent ce matériel et relancez le fournisseur." }],
  },
  {
    name: "Devis refusé → suivi commercial",
    description: "Trace le refus et attend 30 jours avant de proposer une relance douce au client.",
    trigger: "quote.refused",
    steps: [
      { type: "delay", minutes: 60 * 24 * 30 },
      { type: "notify", roles: ["owner", "admin"], title: "Devis {{payload.number}} refusé il y a 30 jours", body: "Un nouveau contact peut être utile (autre période, autre solution)." },
    ],
  },
];

/**
 * Ajoute aux entreprises existantes les automatisations par défaut qui leur manquent (par nom)
 * et met à jour celles fournies par BTP IA (system) sans toucher à leur activation ni aux automatisations créées par l'entreprise.
 */
export async function ensureDefaultAutomations(companyId: string, createdBy: string | null) {
  const { withSystem } = await import("../db");
  await withSystem(async (tx) => {
    const existing = await tx.select().from(automations).where(eq(automations.companyId, companyId));
    for (const def of DEFAULT_AUTOMATIONS) {
      const parsed = automationInput.parse(def);
      const cur = existing.find((a) => a.name === parsed.name);
      if (!cur) await tx.insert(automations).values({ ...parsed, companyId, system: true, createdBy } as typeof automations.$inferInsert);
      else if (cur.system) await tx.update(automations).set({ description: parsed.description ?? null, trigger: parsed.trigger, conditions: parsed.conditions, steps: parsed.steps } as Partial<typeof automations.$inferInsert>).where(eq(automations.id, cur.id));
    }
  });
}

/** Ce que l'application a fait seule sur les 7 derniers jours (pour le patron). */
export async function autoActivity(ctx: Ctx, days = 7) {
  const { sql: s, and, gte } = await import("drizzle-orm");
  const { agentRuns, alerts, scheduledJobs, domainEvents } = await import("../db/schema");
  const since = new Date(Date.now() - days * 86_400_000);
  return read(ctx, async (tx) => {
    const [runs] = await tx.select({ n: s<number>`count(*)::int`, ok: s<number>`count(*) filter (where ${automationRuns.status} = 'completed')::int`, wait: s<number>`count(*) filter (where ${automationRuns.status} = 'waiting_approval')::int` }).from(automationRuns).where(gte(automationRuns.createdAt, since));
    const [al] = await tx.select({ n: s<number>`count(*)::int`, resolved: s<number>`count(*) filter (where ${alerts.status} = 'resolved')::int` }).from(alerts).where(gte(alerts.createdAt, since));
    const [ag] = await tx.select({ n: s<number>`count(*)::int` }).from(agentRuns).where(and(gte(agentRuns.createdAt, since), s`${agentRuns.status} = 'done'`));
    const [rem] = await tx.select({ n: s<number>`count(*)::int` }).from(domainEvents).where(and(gte(domainEvents.createdAt, since), s`${domainEvents.type} in ('invoice.reminder_sent','invoice.reminders_paused','site.prepared_from_quote','inbox.received')`));
    const [mon] = await tx.select({ at: scheduledJobs.lastRunAt }).from(scheduledJobs).where(eq(scheduledJobs.kind, "monitor")).limit(1);
    const recent = await tx
      .select({ id: automationRuns.id, status: automationRuns.status, createdAt: automationRuns.createdAt, name: automations.name, log: automationRuns.log })
      .from(automationRuns)
      .innerJoin(automations, eq(automations.id, automationRuns.automationId))
      .orderBy(desc(automationRuns.createdAt))
      .limit(6);
    return { runs: runs.n, runsDone: runs.ok, toApprove: runs.wait, alerts: al.n, alertsResolved: al.resolved, agentTasks: ag.n, other: rem.n, monitorAt: mon?.at ?? null, recent };
  });
}

/** Réactions et surveillances intégrées (toujours actives, codées dans l'application). */
export const BUILT_IN = {
  reactions: [
    "Tâche bloquée : le patron et le chef de chantier sont prévenus immédiatement.",
    "Tâche créée, terminée ou validée : planning, avancement du chantier et espace du salarié mis à jour.",
    "Absence enregistrée : les chantiers concernés sont signalés et une réorganisation est proposée.",
    "Chantier décalé : les tâches suivent et les personnes affectées sont prévenues.",
    "Incident ou blocage signalé : alerte urgente au patron.",
    "Devis accepté ou refusé, facture payée : notification, relances arrêtées au paiement.",
    "Photo ou document ajouté : classé dans le bon dossier du chantier.",
    "Message de chantier : l'agent y repère un blocage, du matériel manquant ou une demande, et propose une action.",
    "Message client reçu : email, WhatsApp, SMS ou appel, client reconnu, patron prévenu, relances suspendues s'il a des factures en retard.",
    "Appareil connecté : une mesure hors limites prévient le chef du chantier, un bouton SOS prévient tous les responsables, un matériel vu ailleurs propose son déplacement.",
  ],
  monitoring: [
    "Factures en retard : à 7 puis 14 jours",
    "Devis sans réponse",
    "Chantiers : en retard, ou qui démarrent sans équipe",
    "Planning : salarié prévu sur deux chantiers en même temps",
    "Stock sous le seuil",
    "Livraison en retard",
    "Budget de chantier : dès 90 % consommés",
    "Pointage oublié : arrêté après 14 h à une heure estimée, à confirmer",
    "Dépense inhabituelle",
  ],
  agents: [
    "Chantier en retard : l'agent planning propose un nouveau planning.",
    "Facture en retard : l'agent finance prépare la relance.",
    "Budget dépassé : analyse de la rentabilité du chantier.",
    "Devis à relancer : message de relance préparé.",
    "Comptes rendus au patron : brief quotidien à l'heure choisie, rapports hebdomadaire et mensuel.",
  ],
};
