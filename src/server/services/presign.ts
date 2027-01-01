import "server-only";
import { z } from "zod";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { clients, priceItems, quoteLines, quotes, simulations, sites, takeoffs } from "../db/schema";
import { assertSiteAccess, can, grantOf, requirePerm, type Ctx } from "../permissions";
import { record } from "../events/record";
import { forbidden, notFound } from "../lib/errors";
import { DEFAULT_FACTORS, simulatePresign, type FreeWeek, type PresignInputs } from "@/lib/presign";
import { addDays, nextWorkday, workdays } from "@/lib/workdays";
import { mutate, parse, read, today, zDate, zId, zText } from "./_base";
import { teamLoad } from "./forecast";
import { pastSites, quantile, ratiosFor, similarSites, type Ratio } from "./memory-bank";
import { baseline, type SimResult } from "./simulations";

/** Coûts, marges et charge de toute l'équipe : réservé à ceux qui voient toutes les finances. */
function guard(ctx: Ctx) {
  requirePerm(ctx, "finance.read");
  requirePerm(ctx, "quotes.read");
  if (grantOf(ctx, "finance.read")?.scope !== "all") throw forbidden("Le simulateur est réservé aux personnes qui voient toutes les finances");
}

/** Heures libres de l'équipe, par semaine, une fois les autres engagements et les absences déduits. */
export async function freeWeeks(ctx: Ctx): Promise<FreeWeek[]> {
  if (!can(ctx, "team.read")) return [];
  const now = today();
  const day = new Date(`${now}T12:00:00Z`).getUTCDay();
  const team = (await teamLoad(ctx, addDays(now, -((day + 6) % 7)), 12)).filter((p) => p.kind === "employee");
  return (team[0]?.weeks ?? []).map((w, k) => ({ from: w.from, to: w.to, freePerDay: team.reduce((s, p) => s + Math.max(p.weeks[k].capacityHours - p.weeks[k].plannedHours, 0), 0) / Math.max(workdays(w.from, w.to).length, 1) }));
}

const factorsFrom = (hours: Ratio | null, cost: Ratio | null): PresignInputs["factors"] => {
  const r = (x: Ratio | null, key: "low" | "mid" | "high", fallback: number) => (x && x.n >= 3 ? Math.round(Math.min(Math.max(x[key], 0.5), 3) * 100) / 100 : fallback);
  return {
    optimistic: { hours: r(hours, "low", DEFAULT_FACTORS.optimistic.hours), purchases: r(cost, "low", DEFAULT_FACTORS.optimistic.purchases) },
    central: { hours: r(hours, "mid", DEFAULT_FACTORS.central.hours), purchases: r(cost, "mid", DEFAULT_FACTORS.central.purchases) },
    careful: { hours: r(hours, "high", DEFAULT_FACTORS.careful.hours), purchases: r(cost, "high", DEFAULT_FACTORS.careful.purchases) },
  };
};

/** Prépare les hypothèses d'un devis, et dit d'où vient chacune et ce qui manque. */
export async function presignFor(ctx: Ctx, quoteId?: string | null) {
  guard(ctx);
  const base = await baseline(ctx);
  const free = await freeWeeks(ctx);
  return read(ctx, async (tx) => {
    const past = await pastSites(tx, ctx.companyId);
    const missing: string[] = [];
    const basis: string[] = [];
    let q: typeof quotes.$inferSelect | null = null, client: string | null = null, workType: string | null = null;
    const inputs: PresignInputs = {
      title: "Chantier à chiffrer", quoteId: null, saleCents: 0, laborHours: 0, hourlyCostCents: base.avgHourlyCostCents, purchasesCents: 0, subcontractCents: 0, equipmentCents: 0,
      crew: Math.min(Math.max(base.employees, 1), 2), startDate: nextWorkday(addDays(today(), 14)), idleDays: 0, overheadPercent: 0, delayDayCents: 0, depositPercent: ctx.settings.depositPercent ?? 30, factors: DEFAULT_FACTORS,
    };
    let checks = { hours: false, costs: false, takeoff: false };
    if (quoteId) {
      [q] = await tx.select().from(quotes).where(and(eq(quotes.id, parse(zId, quoteId)), isNull(quotes.deletedAt)));
      if (!q) throw notFound("Devis");
      if (q.siteId) await assertSiteAccess(tx, ctx, "quotes.read", q.siteId);
      const lines = await tx.select().from(quoteLines).where(eq(quoteLines.quoteId, q.id)).orderBy(asc(quoteLines.position));
      const ids = lines.map((l) => l.priceItemId).filter((x): x is string => !!x);
      const items = ids.length ? await tx.select({ id: priceItems.id, minutes: priceItems.estimatedMinutes }).from(priceItems).where(inArray(priceItems.id, ids)) : [];
      client = (await tx.select({ n: clients.name }).from(clients).where(eq(clients.id, q.clientId)))[0]?.n ?? null;
      const [site] = q.siteId ? await tx.select().from(sites).where(eq(sites.id, q.siteId)) : [];
      workType = site?.workType ?? null;
      if (site?.startDate && site.startDate > today()) inputs.startDate = site.startDate;
      let noTime = 0, noCost = 0, untimed = 0;
      for (const l of lines) {
        const cost = l.unitCostCents == null ? null : Math.round(l.quantity * l.unitCostCents);
        const minutes = items.find((i) => i.id === l.priceItemId)?.minutes ?? null;
        if (l.kind === "labor") {
          if (l.unit === "h") inputs.laborHours += l.quantity;
          else if (l.unit === "j" || l.unit === "jour") inputs.laborHours += l.quantity * 7;
          else if (minutes) inputs.laborHours += (l.quantity * minutes) / 60;
          else if (cost) inputs.laborHours += cost / base.avgHourlyCostCents;
          else noTime++;
          continue;
        }
        if (cost == null && l.unitPriceCents > 0) noCost++;
        if (l.kind === "subcontracting") inputs.subcontractCents += cost ?? 0;
        else if (l.kind === "equipment") inputs.equipmentCents += cost ?? 0;
        else {
          // Le coût d'un ouvrage comprend la main-d'œuvre (comme la marge du devis) : on la sort des achats pour ne pas la compter deux fois.
          const hours = l.kind !== "material" && minutes ? (l.quantity * minutes) / 60 : 0;
          inputs.laborHours += hours;
          inputs.purchasesCents += Math.max((cost ?? 0) - Math.round(hours * base.avgHourlyCostCents), 0);
          if (l.kind !== "material" && !minutes) { noTime++; untimed += cost ?? 0; }
        }
      }
      Object.assign(inputs, { title: q.title, quoteId: q.id, saleCents: q.totalHtCents });
      basis.push(`Prix, quantités et coûts : devis ${q.number}`);
      // Temps inconnu : les chantiers comparables disent combien d'heures ils demandaient pour le même prix.
      const near = similarSites(past, { text: `${q.title} ${workType ?? ""}`, workType, saleCents: q.totalHtCents, id: q.siteId ?? undefined }).map((s) => s.site).filter((s) => s.plannedHours && s.saleCents);
      if (noTime && near.length >= 3) {
        const total = q.totalHtCents * (quantile(near.map((s) => s.plannedHours! / s.saleCents!), 0.5) ?? 0);
        const added = Math.max(total - inputs.laborHours, 0);
        inputs.laborHours += added;
        inputs.purchasesCents -= Math.min(Math.round(added * base.avgHourlyCostCents), untimed);
        basis.push(`Heures sans temps de pose : estimées d'après ${near.length} chantiers comparables, à prix égal`);
      }
      inputs.laborHours = Math.round(inputs.laborHours * 2) / 2;
      if (noTime) missing.push(`Le temps de pose de ${noTime} ligne${noTime > 1 ? "s" : ""} du devis : complétez les heures à la main ou dans votre base de prix`);
      if (noCost) missing.push(`Le coût de ${noCost} ligne${noCost > 1 ? "s" : ""} du devis : la marge est surestimée`);
      const metres = await tx.select({ items: takeoffs.items }).from(takeoffs).where(and(eq(takeoffs.quoteId, q.id), isNull(takeoffs.deletedAt)));
      if (!metres.length) missing.push("Un métré relié au devis : les quantités ne sont pas vérifiables");
      else if (metres.some((m) => m.items.some((i) => i.check))) missing.push("Des ouvrages du métré restent à vérifier");
      checks = { hours: !noTime && inputs.laborHours > 0, costs: !noCost, takeoff: metres.length > 0 && !metres.some((m) => m.items.some((i) => i.check)) };
      if (inputs.laborHours > 0) inputs.crew = Math.min(Math.max(Math.round(inputs.laborHours / 70), 1), Math.max(base.employees, 1), 6); // environ deux semaines de travail
    } else missing.push("Un devis : partez d'un devis pour reprendre ses quantités et ses coûts");
    const like = q ? similarSites(past, { text: `${q.title} ${workType ?? ""}`, workType, saleCents: q.totalHtCents, id: q.siteId ?? undefined }) : [];
    const r = ratiosFor(like.map((s) => s.site));
    inputs.factors = factorsFrom(r.hours, r.purchases);
    const learned = (r.hours?.n ?? 0) >= 3;
    basis.push(learned ? `Écarts d'heures : ${r.hours!.n} chantiers comparables que vous avez terminés` : "Écarts entre scénarios : valeurs générales, pas les vôtres");
    if (!learned) missing.push(`L'historique : ${r.hours?.n ?? 0} chantier${(r.hours?.n ?? 0) > 1 ? "s" : ""} comparable${(r.hours?.n ?? 0) > 1 ? "s" : ""} avec heures prévues et pointées, il en faut 3`);
    if (!base.employees) missing.push("Vos salariés : la capacité de l'équipe est inconnue");
    basis.push(`Coût horaire : ${(base.avgHourlyCostCents / 100).toLocaleString("fr-FR", { minimumFractionDigits: 2 })} €, moyenne de vos salariés ou réglage`, "Disponibilité de l'équipe : planning et absences des 12 prochaines semaines");
    missing.push("Vos frais généraux : à indiquer en pourcentage du prix, sinon ils ne sont pas comptés");
    const score = [checks.hours, checks.costs, checks.takeoff, learned].filter(Boolean).length;
    return {
      inputs, free, basis, missing, client, quote: q && { id: q.id, number: q.number, status: q.status, title: q.title },
      reliability: { level: score >= 4 ? ("good" as const) : score >= 2 && inputs.laborHours > 0 ? ("medium" as const) : ("low" as const), score, checks: [{ label: "Heures connues pour chaque ouvrage", ok: checks.hours }, { label: "Coûts connus pour chaque ligne", ok: checks.costs }, { label: "Métré vérifié", ok: checks.takeoff }, { label: "Au moins 3 chantiers comparables terminés", ok: learned }] },
      similar: like.slice(0, 5).map(({ site: s }) => ({ id: s.id, name: s.name, plannedDays: s.plannedDays, actualDays: s.actualDays, plannedHours: s.plannedHours, actualHours: s.actualHours })),
    };
  });
}
export type PresignSetup = Awaited<ReturnType<typeof presignFor>>;

/** Devis encore à décider, pour le choix en haut de la page. */
export async function quotesToSimulate(ctx: Ctx) {
  guard(ctx);
  return read(ctx, (tx) => tx.select({ id: quotes.id, number: quotes.number, title: quotes.title, client: clients.name }).from(quotes).innerJoin(clients, eq(clients.id, quotes.clientId)).where(and(isNull(quotes.deletedAt), inArray(quotes.status, ["draft", "sent"]))).orderBy(asc(quotes.number)).limit(200));
}

const money = z.number().int().min(0).max(1_000_000_000);
const factor = z.object({ hours: z.number().min(0.3).max(5), purchases: z.number().min(0.3).max(5) });
export const presignInput = z.object({
  title: zText(200), quoteId: zId.nullish(), saleCents: money, laborHours: z.number().min(0).max(200_000), hourlyCostCents: z.number().int().min(0).max(50_000), purchasesCents: money, subcontractCents: money, equipmentCents: money,
  crew: z.number().int().min(1).max(200), startDate: zDate, idleDays: z.number().int().min(0).max(365), overheadPercent: z.number().min(0).max(80), delayDayCents: money, depositPercent: z.number().min(0).max(100),
  factors: z.object({ optimistic: factor, central: factor, careful: factor }),
});

/** Le serveur refait le calcul avant d'enregistrer : le résultat gardé ne dépend pas du navigateur. */
export async function savePresign(ctx: Ctx, name: string, input: unknown) {
  guard(ctx);
  const inputs = parse(presignInput, input);
  const label = parse(zText(120), name);
  const free = await freeWeeks(ctx);
  const r = simulatePresign(inputs, free);
  const [careful, central, optimistic] = r.scenarios;
  const result: SimResult = {
    simulation: true, kind: "presign", title: inputs.title, verdict: r.verdict,
    metrics: [
      { key: "sale", label: "Prix de vente HT", value: inputs.saleCents, unit: "cents" },
      { key: "margin", label: "Marge probable", value: central.marginCents, unit: "cents" },
      { key: "marginLow", label: "Marge, cas prudent", value: careful.marginCents, unit: "cents" },
      { key: "marginHigh", label: "Marge, cas optimiste", value: optimistic.marginCents, unit: "cents" },
      { key: "hours", label: "Heures probables", value: Math.round(central.hours), unit: "hours" },
      { key: "days", label: "Durée probable (jours ouvrés)", value: central.days, unit: "count" },
      { key: "advance", label: "Trésorerie à avancer", value: central.advanceCents, unit: "cents" },
      { key: "weekDelay", label: "Coût d'une semaine de retard", value: central.weekDelayCents, unit: "cents" },
    ],
    assumptions: [`${inputs.crew} personne(s) à partir du ${inputs.startDate.split("-").reverse().join("/")}`, `Frais généraux : ${inputs.overheadPercent} %`, `Heures : × ${inputs.factors.optimistic.hours} / ${inputs.factors.central.hours} / ${inputs.factors.careful.hours}`],
    warnings: r.risks.map((x) => `${x.title}. ${x.detail}`),
  };
  return mutate(ctx, async (tx) => {
    const [s] = await tx.insert(simulations).values({ companyId: ctx.companyId, userId: ctx.userId, name: label, kind: "presign", inputs: inputs as unknown as Record<string, unknown>, result: result as unknown as Record<string, unknown> }).returning();
    await record(tx, ctx, { type: "simulation.saved", entityType: "simulation", entityId: s.id, payload: { kind: "presign", quoteId: inputs.quoteId ?? undefined } });
    return s;
  });
}
