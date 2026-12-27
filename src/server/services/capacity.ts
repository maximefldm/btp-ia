import "server-only";
import { z } from "zod";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { quoteLines, simulations, siteAssignments, sites, stockItems, workerCertifications, workers } from "../db/schema";
import { can, grantOf, requirePerm, type Ctx } from "../permissions";
import { record } from "../events/record";
import { forbidden, notFound } from "../lib/errors";
import { crewFor, firstStart, lateBy, type CapacityPerson, type CapacityPlan } from "@/lib/capacity";
import { alike } from "@/lib/findings";
import { TRADES, TRADE_KEYS, tradesIn, type Trade } from "@/lib/watch";
import { simulatePresign } from "@/lib/presign";
import { dateFr, euros, qtyFr } from "@/lib/format";
import { addDays, nextWorkday } from "@/lib/workdays";
import { mutate, parse, read, today, zDate, zId, zOptText } from "./_base";
import { cashPlanTx, canSeeCash } from "./cash";
import { siteForecasts, teamLoad } from "./forecast";
import { freeWeeks, presignFor } from "./presign";
import type { SimResult } from "./simulations";

/** Charge de toute l'équipe et finances : réservé à qui voit toute l'entreprise. */
export const canCapacity = (ctx: Ctx) => can(ctx, "team.read") && can(ctx, "sites.write") && grantOf(ctx, "sites.read")?.scope === "all";
function guard(ctx: Ctx) {
  requirePerm(ctx, "team.read");
  requirePerm(ctx, "sites.write");
  if (grantOf(ctx, "sites.read")?.scope !== "all") throw forbidden("Cette page est réservée aux personnes qui voient tous les chantiers");
}

export const capacityInput = z.object({
  quoteId: zId.nullish(), title: zOptText(200), hours: z.number().min(1, "Indiquez les heures de travail").max(200_000), crew: z.number().int().min(1).max(100), start: zDate, mustEnd: zDate.nullish(),
  trade: z.enum(TRADE_KEYS).nullish(), equipment: z.array(zId).max(30).default([]), saleCents: z.number().int().min(0).max(1_000_000_000).nullish(),
});

const monday = (d: string) => addDays(d, -((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7));

/** Pré-remplit la question à partir d'un devis. */
export async function capacitySetup(ctx: Ctx, quoteId?: string | null) {
  guard(ctx);
  const money = canSeeCash(ctx) && can(ctx, "quotes.read");
  const setup = quoteId && money ? await presignFor(ctx, quoteId) : null;
  return read(ctx, async (tx) => {
    const equipment = can(ctx, "stock.read") ? await tx.select({ id: stockItems.id, name: stockItems.name }).from(stockItems).where(and(eq(stockItems.kind, "equipment"), isNull(stockItems.deletedAt))).orderBy(asc(stockItems.name)).limit(300) : [];
    const lines = quoteId && setup ? await tx.select({ label: quoteLines.label, kind: quoteLines.kind, section: quoteLines.section }).from(quoteLines).where(eq(quoteLines.quoteId, quoteId)) : [];
    const needed = equipment.filter((e) => lines.some((l) => l.kind === "equipment" && alike(l.label, e.name) >= 0.6)).map((e) => e.id);
    return {
      equipment, needed, quote: setup?.quote ?? null, client: setup?.client ?? null, missing: setup?.missing ?? [],
      inputs: { title: setup?.quote?.title ?? "", hours: setup?.inputs.laborHours || null, crew: setup?.inputs.crew ?? 2, start: setup?.inputs.startDate ?? nextWorkday(addDays(today(), 14)), saleCents: setup?.inputs.saleCents || null, trade: (tradesIn(`${setup?.quote?.title ?? ""} ${lines.map((l) => l.section ?? "").join(" ")}`).find((t) => t !== "renovation") ?? null) as Trade | null },
    };
  });
}

type Tone = "ok" | "warn" | "bad";
export interface CapacityAnswer { question: string; answer: string; tone: Tone; details: string[]; href?: string }

/** Peut-on accepter ce chantier ? Chaque réponse dit sur quoi elle s'appuie, et ce qui n'est pas connu. */
export async function capacityFor(ctx: Ctx, raw: z.input<typeof capacityInput>) {
  guard(ctx);
  const d = parse(capacityInput, raw);
  // « Rénovation » décrit le chantier, pas un métier : elle ne départage personne.
  if (d.trade === "renovation") d.trade = null;
  const now = today();
  const from = monday(now);
  const load = await teamLoad(ctx, from, 12);
  const money = canSeeCash(ctx);
  const setup = d.quoteId && money && can(ctx, "quotes.read") ? await presignFor(ctx, d.quoteId) : null;
  const free = money ? await freeWeeks(ctx) : [];
  const forecasts = await siteForecasts(ctx);
  return read(ctx, async (tx) => {
    const ids = load.map((p) => p.workerId);
    const info = ids.length ? await tx.select({ id: workers.id, trade: workers.trade, jobTitle: workers.jobTitle, skills: workers.skills, companyName: workers.companyName }).from(workers).where(inArray(workers.id, ids)) : [];
    const certs = ids.length ? await tx.select({ workerId: workerCertifications.workerId, name: workerCertifications.name, expiresOn: workerCertifications.expiresOn }).from(workerCertifications).where(and(inArray(workerCertifications.workerId, ids), sql`${workerCertifications.expiresOn} < ${d.start}`, sql`not exists (select 1 from worker_certifications n where n.worker_id = ${workerCertifications.workerId} and lower(n.name) = lower(${workerCertifications.name}) and (n.expires_on is null or n.expires_on > ${workerCertifications.expiresOn}))`)) : [];
    const all: CapacityPerson[] = load.map((p) => {
      const w = info.find((x) => x.id === p.workerId);
      return { id: p.workerId, name: p.kind === "subcontractor" && w?.companyName ? w.companyName : p.name, kind: p.kind, trades: tradesIn([w?.trade, w?.jobTitle, ...(w?.skills ?? [])].filter(Boolean).join(" ")), weeks: p.weeks.map((x) => ({ from: x.from, to: x.to, free: Math.max(x.capacityHours - x.plannedHours, 0), sites: x.sites })), missingCert: certs.filter((c) => c.workerId === p.workerId).map((c) => c.name) };
    });
    const staff = all.filter((p) => p.kind === "employee"), subs = all.filter((p) => p.kind === "subcontractor");
    const question = { hours: d.hours, crew: d.crew, start: d.start < now ? now : d.start, mustEnd: d.mustEnd ?? null, trade: d.trade ?? null };
    const { wanted, first } = firstStart(question, staff);
    const plan: CapacityPlan = first ?? wanted;
    const unknown: string[] = [];
    const noTrade = staff.filter((p) => !p.trades.length).length;
    if (!staff.length) unknown.push("vos salariés");
    if (noTrade) unknown.push(`le métier de ${noTrade} salarié${noTrade > 1 ? "s" : ""}`);
    const answers: CapacityAnswer[] = [];

    // ----- Quand et avec qui -----
    const late = lateBy(plan.end, d.mustEnd ?? null);
    const need = d.mustEnd ? crewFor(d.hours, plan.start, d.mustEnd) : null;
    answers.push({
      question: "Quand peut-on commencer ?",
      answer: first ? (first === wanted ? `Le ${dateFr(first.start)}, comme prévu` : `Le ${dateFr(first.start)} au plus tôt`) : "Pas dans les 12 prochaines semaines avec cette équipe",
      tone: first === wanted ? "ok" : first ? "warn" : "bad",
      details: [
        `${plan.days} jour${plan.days > 1 ? "s" : ""} de travail à ${d.crew} personne${d.crew > 1 ? "s" : ""}, fin vers le ${dateFr(plan.end)}`,
        ...(first !== wanted && wanted.short.length ? [`Semaine du ${dateFr(wanted.short[0].from)} : ${wanted.short[0].free} h libres pour ${wanted.short[0].needed} h nécessaires`] : []),
        ...(late ? [`${late} jour${late > 1 ? "s" : ""} après la fin demandée${need && need > d.crew ? `. Il faudrait ${need} personnes` : ""}`] : []),
      ],
      href: "/planning/load",
    });
    const trade = d.trade ? TRADES[d.trade].label.toLowerCase() : null;
    const helpers = subs.filter((p) => !d.trade || p.trades.includes(d.trade));
    const crewOk = plan.people.length >= d.crew && plan.people.every((p) => p.knows && p.share >= 0.8);
    answers.push({
      question: "Quelle équipe ?",
      answer: plan.people.length ? plan.people.map((p) => p.name).join(", ") : "Personne de disponible",
      tone: crewOk ? "ok" : plan.people.length ? "warn" : "bad",
      details: [
        ...plan.people.map((p) => `${p.name} : ${Math.round(p.share * 100)} % disponible${p.note ? `. ${p.note}` : ""}`),
        ...(plan.people.length < d.crew ? [`Il manque ${d.crew - plan.people.length} personne${d.crew - plan.people.length > 1 ? "s" : ""}`] : []),
        ...(helpers.length && !crewOk ? [`Sous-traitants${trade ? ` en ${trade}` : ""} : ${helpers.slice(0, 5).map((p) => p.name).join(", ")}. Disponibilité à leur demander`] : !crewOk && !helpers.length ? [`Aucun sous-traitant${trade ? ` en ${trade}` : ""} enregistré`] : []),
      ],
      href: "/team",
    });

    // ----- Matériel et stock -----
    if (can(ctx, "stock.read")) {
      const tools = d.equipment.length ? await tx.select({ id: stockItems.id, name: stockItems.name, condition: stockItems.condition, siteId: stockItems.currentSiteId, siteName: sites.name, end: sites.endDate, status: sites.status }).from(stockItems).leftJoin(sites, eq(sites.id, stockItems.currentSiteId)).where(and(inArray(stockItems.id, d.equipment), isNull(stockItems.deletedAt))) : [];
      if (tools.length !== new Set(d.equipment).size) throw notFound("Matériel");
      const taken = tools.filter((t) => t.siteId && ["planned", "in_progress", "delayed"].includes(t.status ?? "") && (!t.end || t.end >= plan.start));
      const broken = tools.filter((t) => /panne|casse|cassé|hors service|repar|répar/i.test(t.condition ?? ""));
      const materials = d.quoteId && can(ctx, "quotes.read") ? await tx.select({ label: quoteLines.label, unit: quoteLines.unit, quantity: quoteLines.quantity, priceItemId: quoteLines.priceItemId, stock: stockItems.quantity, minimum: stockItems.minQuantity }).from(quoteLines).innerJoin(stockItems, and(eq(stockItems.priceItemId, quoteLines.priceItemId), eq(stockItems.kind, "consumable"), isNull(stockItems.deletedAt))).where(and(eq(quoteLines.quoteId, d.quoteId), sql`${quoteLines.priceItemId} is not null`)) : [];
      const lack = materials.filter((m) => m.stock < m.quantity);
      if (!d.equipment.length) unknown.push("le matériel nécessaire");
      answers.push({
        question: "Que manque-t-il ?",
        answer: broken.length || taken.length || lack.length ? [...broken.map((t) => t.name), ...taken.filter((t) => !broken.includes(t)).map((t) => t.name), ...lack.map((m) => m.label)].slice(0, 4).join(", ") : d.equipment.length ? "Rien, le matériel choisi est libre" : "Indiquez le matériel pour le savoir",
        tone: broken.length || taken.length ? "warn" : lack.length || !d.equipment.length ? "warn" : "ok",
        details: [
          ...broken.map((t) => `${t.name} : ${t.condition}`),
          ...taken.map((t) => `${t.name} est sur « ${t.siteName} »${t.end ? ` jusqu'au ${dateFr(t.end)}` : ", sans date de fin"}`),
          ...lack.map((m) => `${m.label} : ${qtyFr(m.stock)} ${m.unit} en stock pour ${qtyFr(m.quantity)}`),
        ],
        href: "/stock",
      });
    }

    // ----- Chantiers touchés -----
    const crew = plan.people.map((p) => p.id);
    const busy = crew.length ? await tx.select({ id: sites.id, name: sites.name, end: sites.endDate, workerId: siteAssignments.workerId }).from(siteAssignments).innerJoin(sites, eq(sites.id, siteAssignments.siteId)).where(and(inArray(siteAssignments.workerId, crew), isNull(sites.deletedAt), sql`${sites.status} in ('planned','in_progress','delayed') and coalesce(${siteAssignments.startDate}, ${sites.startDate}, current_date) <= ${plan.end} and coalesce(${siteAssignments.endDate}, ${sites.endDate}, ${plan.end}) >= ${plan.start}`)) : [];
    const touched = [...new Map(busy.map((b) => [b.id, b])).values()];
    const fragile = forecasts.filter((f) => f.risk === "late" || f.risk === "both" || f.endDate < now);
    answers.push({
      question: "Quels chantiers seraient touchés ?",
      answer: touched.length ? touched.slice(0, 3).map((t) => t.name).join(", ") + (touched.length > 3 ? ` et ${touched.length - 3} autres` : "") : "Aucun aux mêmes dates",
      tone: touched.some((t) => fragile.some((f) => f.siteId === t.id)) ? "bad" : touched.length ? "warn" : "ok",
      details: [
        ...touched.map((t) => `${t.name} : ${busy.filter((b) => b.id === t.id).map((b) => plan.people.find((p) => p.id === b.workerId)!.name).join(", ")} y ${busy.filter((b) => b.id === t.id).length > 1 ? "sont affectés" : "est affecté"}${fragile.some((f) => f.siteId === t.id) ? ", et ce chantier est déjà en retard ou menacé" : ""}`),
        ...(fragile.length ? [`${fragile.length} chantier${fragile.length > 1 ? "s" : ""} déjà en retard ou menacé${fragile.length > 1 ? "s" : ""} : ils peuvent déborder sur ces dates`] : []),
      ],
      href: "/planning",
    });

    // ----- Rentabilité et trésorerie -----
    let margin: { cents: number; rate: number | null; low: number } | null = null;
    if (money) {
      if (setup) {
        const sim = simulatePresign({ ...setup.inputs, laborHours: d.hours, crew: d.crew, startDate: plan.start, saleCents: d.saleCents ?? setup.inputs.saleCents }, free);
        const mid = sim.scenarios.find((s) => s.key === "central")!, low = sim.scenarios.find((s) => s.key === "careful")!;
        margin = { cents: mid.marginCents, rate: mid.marginRate, low: low.marginCents };
        answers.push({ question: "Est-ce rentable ?", answer: `${euros(mid.marginCents)} de marge probable${mid.marginRate != null ? ` (${Math.round(mid.marginRate * 100)} %)` : ""}`, tone: mid.marginCents <= 0 ? "bad" : low.marginCents < 0 ? "warn" : "ok", details: [`${euros(low.marginCents)} si les imprévus s'accumulent`, `Une semaine de retard coûte ${euros(mid.weekDelayCents)}`, ...setup.missing.slice(0, 2).map((m) => `Manque : ${m}`)], href: `/simulations/chantier?quote=${d.quoteId}` });
        const cash = await cashPlanTx(tx, ctx.settings, ctx.companyId);
        if (!cash.configured) unknown.push("votre solde bancaire");
        else {
          const low2 = cash.likely.low.balance - mid.advanceCents;
          answers.push({ question: "La trésorerie suit-elle ?", answer: low2 < 0 ? `Non : jusqu'à ${euros(-low2)} à trouver` : `Oui, il resterait au moins ${euros(low2)}`, tone: low2 < 0 ? "bad" : "ok", details: [`Vous avancez jusqu'à ${euros(mid.advanceCents)} avant le solde`, `Point le plus bas prévu sans ce chantier : ${euros(cash.likely.low.balance)} le ${dateFr(cash.likely.low.date)}`], href: "/finance" });
        }
      } else unknown.push("la rentabilité : partez d'un devis pour la calculer");
    }

    const bad = answers.filter((a) => a.tone === "bad"), warn = answers.filter((a) => a.tone === "warn");
    const verdict = bad.length
      ? { tone: "bad" as Tone, text: !first ? "Pas en l'état : l'équipe ne peut pas le faire dans les 12 semaines." : `Risqué : ${bad.map((b) => b.question.replace(/ \?$/, "").toLowerCase()).join(", ")}.` }
      : warn.length ? { tone: "warn" as Tone, text: `Oui, sous conditions : ${warn.length} point${warn.length > 1 ? "s" : ""} à régler avant de signer.` }
        : { tone: "ok" as Tone, text: "Oui, l'entreprise peut prendre ce chantier." };
    return {
      title: d.title ?? setup?.quote?.title ?? "Nouveau chantier", verdict, answers, unknown, margin, plan, wantedStart: d.start,
      weeks: (staff[0]?.weeks ?? []).map((w, k) => ({ from: w.from, to: w.to, free: Math.round(staff.reduce((s, p) => s + p.weeks[k].free, 0)), inside: w.to >= plan.start && w.from <= plan.end })),
      basis: "Planning, absences, affectations, matériel et stock du jour, sur 12 semaines. Une journée compte 7 heures.",
    };
  });
}
export type CapacityReport = Awaited<ReturnType<typeof capacityFor>>;

/** Garde la réponse du jour : elle reste lisible quand le planning a changé. */
export async function saveCapacity(ctx: Ctx, raw: z.input<typeof capacityInput>) {
  const r = await capacityFor(ctx, raw);
  const result: SimResult = {
    simulation: true, kind: "capacity", title: r.title, verdict: r.verdict,
    metrics: [{ key: "days", label: "Durée (jours ouvrés)", value: r.plan.days, unit: "count" }, ...(r.margin ? [{ key: "margin", label: "Marge probable", value: r.margin.cents, unit: "cents" as const }] : [])],
    assumptions: [r.basis, ...r.answers.map((a) => `${a.question} ${a.answer}`)], warnings: r.answers.filter((a) => a.tone !== "ok").flatMap((a) => a.details).slice(0, 12),
  };
  return mutate(ctx, async (tx) => {
    const [s] = await tx.insert(simulations).values({ companyId: ctx.companyId, userId: ctx.userId, name: r.title.slice(0, 120), kind: "capacity", inputs: raw as unknown as Record<string, unknown>, result: result as unknown as Record<string, unknown> }).returning();
    await record(tx, ctx, { type: "simulation.saved", entityType: "simulation", entityId: s.id, payload: { kind: "capacity" } });
    return s;
  });
}
