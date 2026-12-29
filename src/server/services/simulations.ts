import "server-only";
import { z } from "zod";
import { dateFr } from "@/lib/format";
import { and, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { expenses, invoices, simulations, sites, tasks, timeEntries, workers } from "../db/schema";
import { record } from "../events/record";
import { AppError, forbidden, notFound } from "../lib/errors";
import { grantOf, requirePerm, type Ctx } from "../permissions";
import { mutate, parse, read, zDate, zId, zText } from "./_base";
import { findConflicts } from "./sites";

/**
 * Simulation et aide à la décision. Lecture seule : aucune donnée opérationnelle n'est modifiée.
 * Chaque résultat expose ses hypothèses ; les scénarios peuvent être enregistrés puis comparés.
 */

const HOURS_PER_MONTH = (35 * 52) / 12; // ≈ 151,7 h
const DEFAULT_HOURLY_COST = 3200; // 32 € chargé, si aucune donnée
const DEFAULT_HOURLY_SALE = 5500; // 55 € HT, si aucune donnée
const TARGET_MARGIN = 0.2;

export interface SimResult {
  kind: "hire" | "new_site" | "equipment" | "presign" | "finance" | "capacity";
  title: string;
  metrics: { key: string; label: string; value: number; unit: "cents" | "percent" | "months" | "hours" | "count" }[];
  verdict: { tone: "ok" | "warn" | "bad"; text: string };
  assumptions: string[];
  warnings: string[];
  details?: Record<string, unknown>;
  simulation: true;
}

/** Les simulations partent des chiffres de toute l'entreprise : il faut voir toutes les finances. */
export const canSimulate = (ctx: Ctx) => grantOf(ctx, "finance.read")?.scope === "all";
function guard(ctx: Ctx) {
  requirePerm(ctx, "finance.read");
  if (!canSimulate(ctx)) throw forbidden("Les simulations sont réservées aux personnes qui voient toutes les finances");
}

/** Situation actuelle de l'entreprise (90 derniers jours) servant de base aux simulations. */
export async function baseline(ctx: Ctx) {
  guard(ctx);
  return read(ctx, async (tx) => {
    const since = new Date(Date.now() - 90 * 86400000);
    const sinceDay = since.toISOString().slice(0, 10);
    const [rev] = await tx
      .select({ ht: sql<number>`coalesce(sum(${invoices.totalHtCents}), 0)::bigint` })
      .from(invoices)
      .where(and(sql`${invoices.status} in ('issued','partially_paid','paid')`, gte(invoices.issueDate, sinceDay)));
    const [exp] = await tx.select({ ht: sql<number>`coalesce(sum(${expenses.amountHtCents}), 0)::bigint` }).from(expenses).where(gte(expenses.spentOn, sinceDay));
    const [labor] = await tx
      .select({
        cents: sql<number>`coalesce(sum(extract(epoch from (${timeEntries.endedAt} - ${timeEntries.startedAt})) / 3600.0 * coalesce(${timeEntries.hourlyCostCents}, 0) - ${timeEntries.breakMinutes} / 60.0 * coalesce(${timeEntries.hourlyCostCents}, 0)), 0)::bigint`,
      })
      .from(timeEntries)
      .where(and(gte(timeEntries.startedAt, since), sql`${timeEntries.endedAt} is not null`, sql`${timeEntries.status} <> 'rejected'`));
    const team = await tx.select({ id: workers.id, cost: workers.hourlyCostCents }).from(workers).where(and(eq(workers.active, true), eq(workers.kind, "employee"), isNull(workers.deletedAt)));
    const costs = team.map((w) => w.cost).filter((c): c is number => !!c);
    const [backlog] = await tx
      .select({ hours: sql<number>`coalesce(sum(${tasks.estimatedHours}), 0)::float` })
      .from(tasks)
      .leftJoin(sites, eq(sites.id, tasks.siteId))
      .where(and(isNull(tasks.deletedAt), isNull(sites.deletedAt), sql`${tasks.status} in ('todo','in_progress','blocked')`, sql`coalesce(${tasks.startDate}, ${tasks.dueDate}) <= current_date + 60`));
    const monthlyRevenue = Math.round(Number(rev.ht) / 3);
    const monthlyCosts = Math.round((Number(exp.ht) + Number(labor.cents)) / 3);
    return {
      employees: team.length,
      employeeIds: team.map((t) => t.id),
      avgHourlyCostCents: costs.length ? Math.round(costs.reduce((a, b) => a + b, 0) / costs.length) : (ctx.settings.laborHourlyCostCents ?? DEFAULT_HOURLY_COST),
      monthlyRevenueCents: monthlyRevenue,
      monthlyCostsCents: monthlyCosts,
      monthlyMarginRate: monthlyRevenue ? (monthlyRevenue - monthlyCosts) / monthlyRevenue : null,
      backlogHours60d: Math.round(backlog.hours),
      capacityHours60d: Math.round(team.length * HOURS_PER_MONTH * 2),
      paymentTermsDays: ctx.settings.paymentTermsDays ?? 30,
    };
  });
}

const pct = (v: number) => Math.round(v * 1000) / 10;
/** Pourcentage écrit en français dans les phrases (virgule décimale). */
const pctTxt = (v: number) => String(pct(v)).replace(".", ",");

/* ---------- Embauche ---------- */

export const hireInput = z.object({
  count: z.number().int().min(1).max(50),
  hourlyCostCents: z.number().int().min(1000).max(20000).nullish(),
  hourlySaleCents: z.number().int().min(1000).max(50000).nullish(),
  billableRate: z.number().min(0.1).max(1).default(0.75),
  rampUpMonths: z.number().int().min(0).max(6).default(1),
});

export async function simulateHire(ctx: Ctx, input: z.input<typeof hireInput>): Promise<SimResult> {
  const d = parse(hireInput, input);
  const b = await baseline(ctx);
  const cost = d.hourlyCostCents ?? b.avgHourlyCostCents;
  const sale = d.hourlySaleCents ?? DEFAULT_HOURLY_SALE;
  const monthlyCost = Math.round(d.count * cost * HOURS_PER_MONTH);
  const monthlyRevenue = Math.round(d.count * HOURS_PER_MONTH * d.billableRate * sale);
  const monthlyMargin = monthlyRevenue - monthlyCost;
  const breakEvenRate = sale ? cost / sale : 1;
  const lagMonths = d.rampUpMonths + Math.ceil(b.paymentTermsDays / 30);
  const cashNeed = monthlyCost * lagMonths;
  const extraCapacity = Math.round(d.count * HOURS_PER_MONTH * 2 * d.billableRate);
  const overload = b.backlogHours60d - b.capacityHours60d;
  const warnings: string[] = [];
  if (!d.hourlySaleCents) warnings.push("Prix de vente horaire par défaut (55 € HT) : indiquez le vôtre pour un résultat fiable.");
  if (b.backlogHours60d === 0) warnings.push("Aucune tâche chiffrée en heures sur 60 jours : la charge de travail à venir est inconnue.");
  const tone = monthlyMargin <= 0 ? "bad" : overload > 0 ? "ok" : "warn";
  return {
    simulation: true,
    kind: "hire",
    title: `Embaucher ${d.count} personne${d.count > 1 ? "s" : ""}`,
    metrics: [
      { key: "monthlyCost", label: "Coût mensuel", value: monthlyCost, unit: "cents" },
      { key: "monthlyRevenue", label: "Chiffre d'affaires possible / mois", value: monthlyRevenue, unit: "cents" },
      { key: "monthlyMargin", label: "Marge mensuelle", value: monthlyMargin, unit: "cents" },
      { key: "breakEven", label: "Taux d'occupation minimal", value: pct(breakEvenRate), unit: "percent" },
      { key: "cashNeed", label: "Trésorerie à avancer", value: cashNeed, unit: "cents" },
      { key: "extraCapacity", label: "Heures facturables en plus (60 j)", value: extraCapacity, unit: "hours" },
    ],
    verdict: {
      tone,
      text:
        tone === "bad"
          ? "Non rentable avec ces hypothèses : le coût dépasse le chiffre d'affaires facturable."
          : overload > 0
            ? `Rentable si l'occupation dépasse ${pctTxt(breakEvenRate)} %. La charge prévue dépasse déjà votre capacité de ${overload} h sur 60 jours.`
            : `Rentable si l'occupation dépasse ${pctTxt(breakEvenRate)} %, mais votre charge prévue tient dans la capacité actuelle : il faut d'abord remplir le planning.`,
    },
    assumptions: [
      `${Math.round(HOURS_PER_MONTH)} h par mois et par personne (35 h/semaine)`,
      `Coût horaire chargé ${(cost / 100).toFixed(2).replace(".", ",")} €${d.hourlyCostCents ? "" : " (moyenne de vos salariés)"}`,
      `Vente ${(sale / 100).toFixed(2).replace(".", ",")} € HT de l'heure, ${pctTxt(d.billableRate)} % du temps facturé`,
      `${d.rampUpMonths} mois de montée en charge puis encaissement à ${b.paymentTermsDays} jours`,
      `Charge prévue : ${b.backlogHours60d} h de tâches sur 60 jours pour ${b.capacityHours60d} h de capacité actuelle`,
    ],
    warnings,
  };
}

/* ---------- Nouveau chantier (ou plusieurs) ---------- */

export const newSiteInput = z.object({
  label: z.string().trim().max(120).nullish(),
  count: z.number().int().min(1).max(20).default(1),
  revenueHtCents: z.number().int().min(0).max(1_000_000_000),
  materialCostCents: z.number().int().min(0).max(1_000_000_000).default(0),
  subcontractCostCents: z.number().int().min(0).max(1_000_000_000).default(0),
  laborHours: z.number().min(0).max(100_000).default(0),
  startDate: zDate,
  durationDays: z.number().int().min(1).max(730),
  workersNeeded: z.number().int().min(0).max(100).default(1),
  depositPercent: z.number().min(0).max(100).default(30),
});

export async function simulateNewSite(ctx: Ctx, input: z.input<typeof newSiteInput>): Promise<SimResult> {
  const d = parse(newSiteInput, input);
  const b = await baseline(ctx);
  const laborCost = Math.round(d.laborHours * b.avgHourlyCostCents);
  const cost = d.materialCostCents + d.subcontractCostCents + laborCost;
  const margin = d.revenueHtCents - cost;
  const rate = d.revenueHtCents ? margin / d.revenueHtCents : 0;
  const end = new Date(Date.parse(d.startDate) + (d.durationDays - 1) * 86400000).toISOString().slice(0, 10);

  // Disponibilité de l'équipe sur la période (absences et autres chantiers).
  const conflicts = b.employeeIds.length ? await read(ctx, (tx) => findConflicts(tx, b.employeeIds, d.startDate, end)) : [];
  const busy = new Set(conflicts.map((c) => c.workerId));
  const free = b.employeeIds.length - busy.size;
  const needed = d.workersNeeded * d.count;

  // Trésorerie : acompte au démarrage, coûts étalés, solde encaissé après la fin + délai de paiement.
  const deposit = Math.round((d.revenueHtCents * d.depositPercent) / 100);
  const lowestCash = Math.min(0, deposit - cost) * d.count;
  const cashBackDay = d.durationDays + b.paymentTermsDays;

  const warnings: string[] = [];
  if (!d.laborHours) warnings.push("Heures de main-d'œuvre non renseignées : le coût est sous-estimé.");
  if (needed > free) warnings.push(`Équipe insuffisante : ${needed} personne(s) nécessaire(s), ${free} disponible(s) sur la période. Prévoir sous-traitance ou embauche.`);
  if (b.monthlyMarginRate !== null && rate < b.monthlyMarginRate - 0.05) warnings.push(`Marge inférieure à votre moyenne récente (${pctTxt(b.monthlyMarginRate)} %).`);
  const tone = margin <= 0 ? "bad" : rate < TARGET_MARGIN || needed > free ? "warn" : "ok";
  return {
    simulation: true,
    kind: "new_site",
    title: d.count > 1 ? `${d.count} chantiers supplémentaires${d.label ? ` (${d.label})` : ""}` : `Accepter le chantier${d.label ? ` « ${d.label} »` : ""}`,
    metrics: [
      { key: "revenue", label: "Chiffre d'affaires HT", value: d.revenueHtCents * d.count, unit: "cents" },
      { key: "cost", label: "Coût total estimé", value: cost * d.count, unit: "cents" },
      { key: "margin", label: "Marge", value: margin * d.count, unit: "cents" },
      { key: "marginRate", label: "Taux de marge", value: pct(rate), unit: "percent" },
      { key: "lowestCash", label: "Trésorerie à avancer", value: -lowestCash, unit: "cents" },
      { key: "freeWorkers", label: "Salariés disponibles sur la période", value: free, unit: "count" },
    ],
    verdict: {
      tone,
      text:
        tone === "bad"
          ? "À refuser ou à rechiffrer : le chantier perd de l'argent."
          : tone === "warn"
            ? `Acceptable sous conditions : ${rate < TARGET_MARGIN ? `marge de ${pctTxt(rate)} % sous l'objectif de ${pctTxt(TARGET_MARGIN)} %` : "équipe à compléter"}.`
            : `Rentable : ${pctTxt(rate)} % de marge et équipe disponible.`,
    },
    assumptions: [
      `Main-d'œuvre à ${(b.avgHourlyCostCents / 100).toFixed(2).replace(".", ",")} € de l'heure (moyenne de vos salariés)`,
      `Du ${dateFr(d.startDate)} au ${dateFr(end)}, ${d.workersNeeded} personne(s) par chantier`,
      `Acompte de ${d.depositPercent} % au démarrage, solde encaissé environ ${cashBackDay} jours après le début`,
      "Coûts payés pendant le chantier ; frais généraux non inclus",
    ],
    warnings,
    details: { busy: conflicts.slice(0, 20) },
  };
}

/* ---------- Achat de matériel ---------- */

export const equipmentInput = z.object({
  label: z.string().trim().max(120).nullish(),
  priceCents: z.number().int().min(100).max(1_000_000_000),
  financingMonths: z.number().int().min(0).max(120).default(0),
  annualRatePercent: z.number().min(0).max(30).default(0),
  monthlySavingsCents: z.number().int().min(0).max(100_000_000).default(0),
  monthlyExtraRevenueCents: z.number().int().min(0).max(100_000_000).default(0),
  monthlyUpkeepCents: z.number().int().min(0).max(10_000_000).default(0),
  lifetimeMonths: z.number().int().min(6).max(240).default(60),
});

export async function simulateEquipment(ctx: Ctx, input: z.input<typeof equipmentInput>): Promise<SimResult> {
  guard(ctx);
  const d = parse(equipmentInput, input);
  const r = d.annualRatePercent / 100 / 12;
  const payment = d.financingMonths ? Math.round(r ? (d.priceCents * r) / (1 - Math.pow(1 + r, -d.financingMonths)) : d.priceCents / d.financingMonths) : 0;
  const totalCost = d.financingMonths ? payment * d.financingMonths : d.priceCents;
  const monthlyGain = d.monthlySavingsCents + d.monthlyExtraRevenueCents - d.monthlyUpkeepCents;
  const payback = monthlyGain > 0 ? Math.ceil(totalCost / monthlyGain) : 0;
  const net = monthlyGain * d.lifetimeMonths - totalCost;
  const warnings: string[] = [];
  if (!monthlyGain) warnings.push("Aucun gain mensuel renseigné (location évitée, sous-traitance évitée, chantiers en plus) : la rentabilité ne peut pas être calculée.");
  const tone = monthlyGain <= 0 || net <= 0 ? "bad" : payback > d.lifetimeMonths / 2 ? "warn" : "ok";
  return {
    simulation: true,
    kind: "equipment",
    title: `Acheter ${d.label ?? "le matériel"}`,
    metrics: [
      { key: "totalCost", label: "Coût total", value: totalCost, unit: "cents" },
      { key: "payment", label: "Mensualité", value: payment, unit: "cents" },
      { key: "monthlyGain", label: "Gain mensuel net", value: monthlyGain, unit: "cents" },
      { key: "payback", label: "Retour sur investissement", value: payback, unit: "months" },
      { key: "net", label: `Gain net sur ${d.lifetimeMonths} mois`, value: net, unit: "cents" },
    ],
    verdict: {
      tone,
      text: tone === "bad" ? "Non rentable avec ces hypothèses." : tone === "warn" ? `Rentable mais lent : remboursé en ${payback} mois.` : `Rentable : remboursé en ${payback} mois.`,
    },
    assumptions: [
      d.financingMonths ? `Financement sur ${d.financingMonths} mois à ${d.annualRatePercent} % par an` : "Paiement comptant",
      `Durée d'utilisation ${d.lifetimeMonths} mois, sans valeur de revente`,
      "Gains déclarés par vous : location évitée, sous-traitance évitée ou chantiers supplémentaires",
    ],
    warnings,
  };
}

/* ---------- Scénarios enregistrés ---------- */

const saveInput = z.object({ name: zText(120), kind: z.enum(["hire", "new_site", "equipment"]), inputs: z.record(z.string(), z.unknown()) });

export async function runSimulation(ctx: Ctx, kind: string, inputs: unknown) {
  if (kind === "hire") return simulateHire(ctx, inputs as z.input<typeof hireInput>);
  if (kind === "new_site") return simulateNewSite(ctx, inputs as z.input<typeof newSiteInput>);
  if (kind === "equipment") return simulateEquipment(ctx, inputs as z.input<typeof equipmentInput>);
  throw new AppError("Type de simulation inconnu", "invalid");
}

/** Le scénario est recalculé côté serveur au moment de l'enregistrement : le résultat stocké est fiable. */
export async function saveScenario(ctx: Ctx, input: z.input<typeof saveInput>) {
  guard(ctx);
  const d = parse(saveInput, input);
  const result = await runSimulation(ctx, d.kind, d.inputs);
  return mutate(ctx, async (tx) => {
    const [s] = await tx.insert(simulations).values({ companyId: ctx.companyId, userId: ctx.userId, name: d.name, kind: d.kind, inputs: d.inputs, result: result as unknown as Record<string, unknown> }).returning();
    await record(tx, ctx, { type: "simulation.saved", entityType: "simulation", entityId: s.id, payload: { kind: d.kind }, audit: false });
    return s;
  });
}

export async function listScenarios(ctx: Ctx) {
  guard(ctx);
  return read(ctx, (tx) => tx.select().from(simulations).orderBy(desc(simulations.createdAt)).limit(50));
}

export async function getScenarios(ctx: Ctx, ids: string[]) {
  guard(ctx);
  const list = parse(z.array(zId).max(4), ids);
  if (!list.length) return [];
  return read(ctx, (tx) => tx.select().from(simulations).where(inArray(simulations.id, list)));
}

export async function deleteScenario(ctx: Ctx, id: string) {
  guard(ctx);
  const sid = parse(zId, id);
  return mutate(ctx, async (tx) => {
    const r = await tx.delete(simulations).where(eq(simulations.id, sid)).returning({ id: simulations.id });
    if (!r.length) throw notFound("Scénario");
  });
}
