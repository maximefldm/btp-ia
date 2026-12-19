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
  return read(ctx, (tx) => tx.select().from(automations).orderBy(desc(automations.createdAt)));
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
    description: "Crée le chantier s'il n'existe pas, puis prévient le patron.",
    trigger: "quote.accepted",
    conditions: [{ type: "condition", field: "payload.siteId", op: "exists", value: false, stopIfFalse: true }],
    steps: [
      { type: "action", tool: "create_site_from_quote", input: { quoteId: "{{event.entityId}}" } },
      { type: "notify", roles: ["owner", "admin"], title: "Devis {{payload.number}} accepté", body: "Le chantier a été créé automatiquement." },
    ],
  },
  {
    name: "Relances factures impayées",
    description: "Première relance à J+7, deuxième à J+14, arrêt au paiement.",
    trigger: "invoice.overdue",
    steps: [{ type: "action", tool: "send_invoice_reminder", input: { invoiceId: "{{event.entityId}}" } }],
  },
  {
    name: "Absence → alerte planning",
    description: "Prévient les responsables des chantiers impactés par une absence.",
    trigger: "absence.created",
    steps: [{ type: "notify", roles: ["owner", "admin", "site_manager"], title: "Absence : {{payload.workerName}}", body: "Du {{payload.startDate}} au {{payload.endDate}}. Vérifiez les chantiers impactés." }],
  },
];
