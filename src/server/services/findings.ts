import "server-only";
import { companyOpen } from "../lib/trial";
import { eachCompany } from "../jobs/each-company";
import { z } from "zod";
import { and, asc, desc, eq, inArray, isNull, notInArray, or, sql } from "drizzle-orm";
import { withSystem, type Tx } from "../db";
import { dateFr } from "@/lib/format";
import { alerts, companies, domainEvents, lessons, quotes, scheduledJobs, siteFindings, siteSnapshots, sites, users } from "../db/schema";
import { accessibleSiteIds, assertSiteAccess, can, requirePerm, siteFilter, type Ctx } from "../permissions";
import { record } from "../events/record";
import { resolveAlerts, upsertAlert } from "../events/processor";
import { AppError, notFound } from "../lib/errors";
import { alike, type FindingDraft } from "@/lib/findings";
import { createQuote } from "./billing";
import { createTask } from "./tasks";
import { forecastSites } from "./forecast";
import { checkExtraWork, checkIncoherences, estimateExtra, loadSiteFile, priceRefs, RULE_NEEDS } from "./site-check";
import { mutate, parse, read, today, zDate, zId, zOptText, zText } from "./_base";

export type Finding = typeof siteFindings.$inferSelect;

/** Une demande lue dans un message sort de la fenêtre de lecture au bout de 90 jours : elle n'est pas réglée pour autant. */
const FROM_TEXT = ["extra_message", "extra_mail", "extra_photo", "extra_report"];

/**
 * Relance les contrôles écrits d'un chantier et met la liste à jour : nouveaux points, points disparus, points revenus.
 * Une décision prise par une personne n'est jamais modifiée ici.
 */
export async function refreshSite(tx: Tx, companyId: string, siteId: string) {
  const file = await loadSiteFile(tx, siteId);
  if (!file) return { found: 0, fresh: 0 };
  const drafts = [...checkIncoherences(file), ...checkExtraWork(file, await priceRefs(tx, companyId))];
  const known = await tx.select().from(siteFindings).where(and(eq(siteFindings.siteId, siteId), eq(siteFindings.source, "rule")));
  const fresh: FindingDraft[] = [];
  for (const d of drafts) {
    const cur = known.find((k) => k.key === d.key);
    const content = { certainty: d.certainty, severity: d.severity, title: d.title.slice(0, 300), explanation: d.explanation, proposal: d.proposal, evidence: d.evidence, estimate: d.estimate ?? null, need: RULE_NEEDS[d.rule] ?? null };
    if (!cur) {
      const [row] = await tx.insert(siteFindings).values({ ...content, companyId, siteId, kind: d.kind, rule: d.rule, key: d.key }).onConflictDoNothing().returning({ id: siteFindings.id });
      if (row) fresh.push(d);
    } else if (cur.status === "open") await tx.update(siteFindings).set(content).where(eq(siteFindings.id, cur.id));
    else if (cur.status === "resolved" && !cur.decidedBy) {
      await tx.update(siteFindings).set({ ...content, status: "open", decidedAt: null, decisionNote: null }).where(eq(siteFindings.id, cur.id));
      fresh.push(d);
    }
  }
  const gone = known.filter((k) => !drafts.some((d) => d.key === k.key) && (k.status === "open" || (k.status === "confirmed" && k.kind === "incoherence")) && !(FROM_TEXT.includes(k.rule) && k.createdAt.getTime() < Date.now() - 80 * 86_400_000));
  if (gone.length) await tx.update(siteFindings).set({ status: "resolved", decidedAt: new Date(), decidedBy: null, decisionNote: "La cause a disparu" }).where(inArray(siteFindings.id, gone.map((g) => g.id)));
  await syncAlerts(tx, companyId, { id: siteId, name: file.site.name }, fresh);
  // Un seul événement par contrôle et par famille : une automatisation prévient une fois, pas dix.
  for (const kind of ["incoherence", "extra_work"] as const) {
    const list = fresh.filter((d) => d.kind === kind);
    if (!list.length) continue;
    const certain = list.filter((d) => d.certainty === "certain").length;
    await tx.insert(domainEvents).values({ companyId, type: kind === "incoherence" ? "finding.detected" : "extra_work.detected", entityType: "site", entityId: siteId, actorKind: "system", payload: { siteId, siteName: file.site.name, count: list.length, certain, toCheck: list.length - certain, severity: Math.min(...list.map((d) => d.severity)) } });
  }
  return { found: drafts.length, fresh: fresh.length };
}

/** Une alerte par chantier et par famille, sans montant ni citation : le détail reste sur la page, selon les droits. */
async function syncAlerts(tx: Tx, companyId: string, site: { id: string; name: string }, fresh: { kind: string }[]) {
  const open = await tx.select({ kind: siteFindings.kind, certainty: siteFindings.certainty, severity: siteFindings.severity }).from(siteFindings).where(and(eq(siteFindings.siteId, site.id), eq(siteFindings.status, "open")));
  for (const [kind, type, one, many] of [["incoherence", "findings", "point incohérent", "points incohérents"], ["extra_work", "extra_work", "travail peut-être hors devis", "travaux peut-être hors devis"]] as const) {
    const list = open.filter((f) => f.kind === kind && f.severity <= 2);
    const key = `${type}:${site.id}`;
    if (!list.length) { await resolveAlerts(tx, companyId, [key]); continue; }
    const certain = list.filter((f) => f.certainty === "certain").length;
    await upsertAlert(tx, companyId, { key, type, severity: list.some((f) => f.certainty === "certain" && f.severity === 1) ? 1 : 2, title: `${list.length} ${list.length > 1 ? many : one} sur « ${site.name} »`, body: kind === "extra_work" ? "À confirmer, puis à chiffrer en avenant avant de commencer." : [certain && `${certain} certain${certain > 1 ? "s" : ""}`, list.length - certain && `${list.length - certain} à vérifier`].filter(Boolean).join(", "), siteId: site.id, entityType: "site", entityId: site.id });
    // Alerte écartée auparavant : elle revient s'il y a du nouveau.
    if (fresh.some((f) => f.kind === kind)) await tx.update(alerts).set({ status: "open" }).where(and(eq(alerts.companyId, companyId), eq(alerts.key, key)));
  }
}

/** Relevé du jour : une ligne par chantier en cours, pour suivre l'évolution des écarts. */
export async function snapshotSites(tx: Tx, companyId: string) {
  const list = await forecastSites(tx, companyId);
  if (!list.length) return;
  const hours = await tx.execute(sql`select site_id, coalesce(sum(greatest(extract(epoch from (ended_at - started_at)) / 60 - break_minutes, 0)), 0)::int as m from time_entries where company_id = ${companyId} and status <> 'rejected' and site_id is not null group by site_id`);
  const minutes = new Map((hours.rows as { site_id: string; m: number }[]).map((r) => [r.site_id, Number(r.m)]));
  for (const f of list) {
    const row = { progress: f.progress, expectedProgress: f.expectedProgress, lateDays: f.lateDays, minutes: minutes.get(f.siteId) ?? 0, spentCents: f.spentCents };
    await tx.insert(siteSnapshots).values({ ...row, companyId, siteId: f.siteId, day: today() }).onConflictDoUpdate({ target: [siteSnapshots.siteId, siteSnapshots.day], set: row });
  }
}

/** Passage régulier sur toutes les entreprises. Suivi suspendu avec la surveillance (Agents → Tâches programmées). */
export async function refreshAllSites() {
  const list = await withSystem((tx) => tx.select({ id: companies.id }).from(companies).where(companyOpen()));
  const off = new Set((await withSystem((tx) => tx.select({ c: scheduledJobs.companyId }).from(scheduledJobs).where(and(eq(scheduledJobs.kind, "monitor"), eq(scheduledJobs.enabled, false))))).map((r) => r.c));
  await eachCompany("findings", list.filter((c) => !off.has(c.id)), async (c) => {
    const active = await withSystem((tx) => tx.select({ id: sites.id }).from(sites).where(and(eq(sites.companyId, c.id), isNull(sites.deletedAt), sql`(${sites.status} in ('planned','in_progress','delayed','paused') or (${sites.status} = 'completed' and ${sites.updatedAt} > now() - interval '60 days'))`)).limit(300));
    for (const s of active) await withSystem((tx) => refreshSite(tx, c.id, s.id)).catch((e) => console.error("[findings]", s.id, e));
    await withSystem((tx) => snapshotSites(tx, c.id)).catch((e) => console.error("[snapshots]", c.id, e));
  });
}

// ---------- Lecture et décisions ----------

/** Réservé à ceux qui pilotent le chantier : ni les ouvriers, ni les sous-traitants, ni les clients. */
function guard(ctx: Ctx) {
  if (["client", "subcontractor", "worker"].includes(ctx.role)) throw notFound("Contrôle du chantier");
  requirePerm(ctx, "sites.write");
}
export const canControl = (ctx: Ctx) => !["client", "subcontractor", "worker"].includes(ctx.role) && can(ctx, "sites.write");
const visible = (ctx: Ctx) => {
  const hidden = [...new Set([...Object.values(RULE_NEEDS)])].filter((p) => !can(ctx, p));
  return hidden.length ? or(isNull(siteFindings.need), notInArray(siteFindings.need, hidden)) : undefined;
};
const redactFinding = <T extends Finding>(ctx: Ctx, f: T): T => ({ ...f, estimate: !f.estimate || !can(ctx, "quotes.read") ? null : can(ctx, "field.site.budget") ? f.estimate : { ...f.estimate, lines: f.estimate.lines.map((l) => ({ ...l, unitCostCents: null })) } });

export async function listFindings(ctx: Ctx, o: { siteId?: string; kind?: "incoherence" | "extra_work"; done?: boolean } = {}) {
  guard(ctx);
  return read(ctx, async (tx) => {
    if (o.siteId) await assertSiteAccess(tx, ctx, "sites.write", o.siteId);
    const ids = await accessibleSiteIds(tx, ctx, "sites.write");
    const rows = await tx
      .select({ f: siteFindings, siteName: sites.name, quoteNumber: quotes.number, quoteStatus: quotes.status, decidedByName: users.name })
      .from(siteFindings).innerJoin(sites, eq(sites.id, siteFindings.siteId)).leftJoin(quotes, eq(quotes.id, siteFindings.quoteId)).leftJoin(users, eq(users.id, siteFindings.decidedBy))
      .where(and(isNull(sites.deletedAt), siteFilter(siteFindings.siteId, ids), visible(ctx), o.siteId ? eq(siteFindings.siteId, o.siteId) : undefined, o.kind ? eq(siteFindings.kind, o.kind) : undefined, inArray(siteFindings.status, o.done ? ["resolved", "dismissed"] : ["open", "confirmed"])))
      .orderBy(...(o.done ? [desc(siteFindings.decidedAt)] : [asc(siteFindings.severity), asc(siteFindings.certainty), desc(siteFindings.createdAt)]))
      .limit(o.done ? 50 : 300);
    return rows.map((r) => ({ ...redactFinding(ctx, r.f), siteName: r.siteName, quoteNumber: r.quoteNumber, quoteStatus: r.quoteStatus, decidedByName: r.decidedByName }));
  });
}
export type FindingRow = Awaited<ReturnType<typeof listFindings>>[number];

async function loadFinding(tx: Tx, ctx: Ctx, id: string) {
  const [f] = await tx.select().from(siteFindings).where(and(eq(siteFindings.id, id), visible(ctx))).for("update");
  if (!f) throw notFound("Point de contrôle");
  await assertSiteAccess(tx, ctx, "sites.write", f.siteId);
  return f;
}

/** « Contrôler maintenant » : relit les données enregistrées du chantier. */
export async function checkSiteNow(ctx: Ctx, siteId: string) {
  guard(ctx);
  const id = parse(zId, siteId);
  return mutate(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "sites.write", id);
    const r = await refreshSite(tx, ctx.companyId, id);
    await record(tx, ctx, { type: "site.checked", entityType: "site", entityId: id, payload: { found: r.found, fresh: r.fresh } });
    return r;
  });
}

/** Ces points citent des montants ou des messages reçus : ce que l'équipe peut lire (tâche, mémoire) n'en dit pas plus. */
export const PRIVATE = ["invoices.read", "expenses.read", "field.site.budget", "inbox.read"];
export const decisionInput = z.object({ id: zId, action: z.enum(["confirm", "dismiss", "resolve", "reopen"]), note: zOptText(2000), remember: z.boolean().default(false), /** État affiché au moment de la décision, qui a pu changer entre-temps. */ seen: z.enum(["open", "confirmed", "dismissed", "resolved"]).nullish() });
export async function decideFinding(ctx: Ctx, input: z.input<typeof decisionInput>) {
  guard(ctx);
  const d = parse(decisionInput, input);
  if (d.remember && !d.note) throw new AppError("Écrivez la solution pour la garder en mémoire", "invalid");
  return mutate(ctx, async (tx) => {
    const f = await loadFinding(tx, ctx, d.id);
    if (d.seen && d.seen !== f.status && f.decidedBy !== ctx.userId) {
      const [who] = f.decidedBy ? await tx.select({ name: users.name }).from(users).where(eq(users.id, f.decidedBy)) : [];
      const now = { open: "Rouvert", confirmed: "Confirmé", dismissed: "Écarté", resolved: "Réglé" }[f.status];
      throw new AppError(`${now} entre-temps${who ? ` par ${who.name}` : ""}${f.decidedAt ? ` le ${dateFr(f.decidedAt)}` : ""}. Votre choix n'a pas été appliqué`, "conflict");
    }
    // La mémoire est lue par toute l'équipe : ni montants, ni messages reçus.
    if (d.remember && f.need && PRIVATE.includes(f.need)) throw new AppError("Ce point cite des montants : notez la leçon vous-même dans la mémoire, sans les chiffres", "invalid");
    const from = { confirm: ["open"], dismiss: ["open", "confirmed"], resolve: ["open", "confirmed"], reopen: ["dismissed", "resolved", "confirmed"] }[d.action];
    if (!from.includes(f.status)) throw new AppError("Ce point a déjà été traité", "conflict");
    const status = ({ confirm: "confirmed", dismiss: "dismissed", resolve: "resolved", reopen: "open" } as const)[d.action];
    const [row] = await tx.update(siteFindings).set({ status, decisionNote: d.note, ...(d.action === "reopen" ? { decidedBy: null, decidedAt: null } : { decidedBy: ctx.userId, decidedAt: new Date() }) }).where(eq(siteFindings.id, f.id)).returning();
    if (d.remember) {
      const [site] = await tx.select({ workType: sites.workType }).from(sites).where(eq(sites.id, f.siteId));
      await tx.insert(lessons).values({ companyId: ctx.companyId, siteId: f.siteId, kind: "problem", title: f.title.slice(0, 200), problem: f.explanation, solution: d.note!, workType: site?.workType ?? null, source: { type: "finding", id: f.id }, createdBy: ctx.userId });
    }
    await record(tx, ctx, { type: `finding.${status === "open" ? "reopened" : status}`, entityType: "site", entityId: f.siteId, payload: { findingId: f.id, kind: f.kind, rule: f.rule, title: f.need ? undefined : f.title, note: d.note ?? undefined } });
    const [s] = await tx.select({ id: sites.id, name: sites.name }).from(sites).where(eq(sites.id, f.siteId));
    await syncAlerts(tx, ctx.companyId, s, []);
    return row;
  });
}

export async function planFinding(ctx: Ctx, input: { id: string; workerId?: string | null; dueDate?: string | null }) {
  guard(ctx);
  requirePerm(ctx, "tasks.write");
  const d = parse(z.object({ id: zId, workerId: zId.nullish(), dueDate: zDate.nullish() }), input);
  const f = await read(ctx, (tx) => loadFinding(tx, ctx, d.id));
  if (!["open", "confirmed"].includes(f.status)) throw new AppError("Ce point est déjà réglé", "conflict");
  if (f.taskId) throw new AppError("Une tâche existe déjà pour ce point", "conflict");
  const hide = !!f.need && PRIVATE.includes(f.need);
  const task = await createTask(ctx, { siteId: f.siteId, title: hide ? "Point à vérifier au bureau" : `À régler : ${f.title}`.slice(0, 300), description: hide ? "Le détail est dans la page Contrôle du chantier." : [f.explanation, f.proposal].filter(Boolean).join("\n"), priority: f.severity, dueDate: d.dueDate ?? null, assigneeIds: d.workerId ? [d.workerId] : [] });
  return mutate(ctx, async (tx) => {
    const [row] = await tx.update(siteFindings).set({ taskId: task.id, status: "confirmed", decidedBy: ctx.userId, decidedAt: new Date() }).where(and(eq(siteFindings.id, f.id), isNull(siteFindings.taskId))).returning();
    if (!row) throw new AppError("Une tâche existe déjà pour ce point", "conflict");
    await record(tx, ctx, { type: "finding.planned", entityType: "site", entityId: f.siteId, payload: { findingId: f.id, taskId: task.id } });
    return { finding: row, task };
  });
}

/** Travail en plus signalé par une personne, sans attendre qu'il soit repéré. */
export const extraWorkInput = z.object({ siteId: zId, title: zText(200), detail: zOptText(4000), requestedBy: zOptText(200) });
export async function reportExtraWork(ctx: Ctx, input: z.input<typeof extraWorkInput>) {
  guard(ctx);
  const d = parse(extraWorkInput, input);
  return mutate(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "sites.write", d.siteId);
    const file = await loadSiteFile(tx, d.siteId);
    if (!file) throw notFound("Chantier");
    const accepted = file.quotes.filter((q) => q.status === "accepted");
    const [row] = await tx.insert(siteFindings).values({
      companyId: ctx.companyId, siteId: d.siteId, kind: "extra_work", rule: "manual", key: `${d.siteId}:manual:${crypto.randomUUID()}`, certainty: "suspicion", severity: 2, source: "manual", createdBy: ctx.userId,
      title: d.title, explanation: d.detail ?? "Signalé par l'équipe, à comparer avec le devis.", proposal: "Chiffrez, puis faites signer un avenant avant de commencer.",
      evidence: [{ label: `Signalé par ${ctx.userName}`, value: d.requestedBy ? `Demandé par ${d.requestedBy}` : undefined }],
      estimate: estimateExtra(`${d.title}. ${d.detail ?? ""}`, await priceRefs(tx, ctx.companyId), file.lines.filter((l) => accepted.some((q) => q.id === l.quoteId))),
    }).returning();
    await record(tx, ctx, { type: "extra_work.reported", entityType: "site", entityId: d.siteId, payload: { findingId: row.id, title: d.title } });
    await syncAlerts(tx, ctx.companyId, file.site, [{ kind: "extra_work" }]);
    return redactFinding(ctx, row);
  });
}

/**
 * Prépare l'avenant (ou un devis complémentaire si rien n'est encore signé). C'est un brouillon :
 * il ne part jamais seul, et rien n'est facturé sans la signature du client.
 */
export async function findingToQuote(ctx: Ctx, id: string) {
  guard(ctx);
  requirePerm(ctx, "quotes.write");
  const { f, site, parent } = await read(ctx, async (tx) => {
    const f = await loadFinding(tx, ctx, parse(zId, id));
    const [site] = await tx.select().from(sites).where(eq(sites.id, f.siteId));
    const [parent] = await tx.select().from(quotes).where(and(eq(quotes.siteId, f.siteId), eq(quotes.status, "accepted"), isNull(quotes.parentQuoteId), isNull(quotes.deletedAt))).orderBy(asc(quotes.acceptedAt)).limit(1);
    return { f, site, parent };
  });
  if (f.quoteId) throw new AppError("Un avenant est déjà préparé pour ce point", "conflict");
  if (!["open", "confirmed"].includes(f.status)) throw new AppError("Rouvrez d'abord ce point", "conflict");
  const clientId = parent?.clientId ?? site.clientId;
  if (!clientId) throw new AppError("Rattachez d'abord un client au chantier", "invalid");
  const name = f.title.replace(/^(Demande du client|Signalé par l'équipe|Tâche hors devis|Photo) : /, "").slice(0, 200);
  const rate = ctx.settings.defaultVatRate ?? 20;
  const quote = await createQuote(ctx, {
    clientId, siteId: f.siteId, parentQuoteId: parent?.id ?? null, reverseCharge: parent?.reverseCharge ?? false,
    title: `${parent ? "Avenant" : "Devis complémentaire"} : ${name}`,
    notes: parent ? `Travaux non compris au devis ${parent.number}. Ils commenceront après votre accord.` : null,
    lines: f.estimate?.lines.length
      ? f.estimate.lines.map((l) => ({ label: l.label, unit: l.unit, quantity: l.quantity, unitPriceCents: l.unitPriceCents, unitCostCents: l.unitCostCents, vatRate: rate, priceItemId: l.priceItemId, priceStatus: "estimate" as const }))
      : [{ label: name, unit: "forfait", quantity: 1, unitPriceCents: 0, vatRate: rate, priceStatus: "missing" as const }],
  });
  await mutate(ctx, async (tx) => {
    const [row] = await tx.update(siteFindings).set({ quoteId: quote.id, status: "confirmed", decidedBy: ctx.userId, decidedAt: new Date() }).where(and(eq(siteFindings.id, f.id), isNull(siteFindings.quoteId))).returning();
    if (!row) throw new AppError("Un avenant est déjà préparé pour ce point", "conflict");
    await record(tx, ctx, { type: "extra_work.quoted", entityType: "site", entityId: f.siteId, payload: { findingId: f.id, quoteId: quote.id, number: quote.number } });
    await syncAlerts(tx, ctx.companyId, site, []);
  });
  return quote;
}

/** Nombre de points ouverts par chantier, pour la fiche et les listes. */
export async function findingCounts(ctx: Ctx, siteId: string) {
  if (!canControl(ctx)) return null;
  const rows = await listFindings(ctx, { siteId });
  const n = (kind: string) => rows.filter((r) => r.kind === kind && r.status === "open");
  return { incoherences: n("incoherence").length, certain: n("incoherence").filter((r) => r.certainty === "certain").length, extra: n("extra_work").length };
}

/** Points trouvés par l'IA dans les documents. Toujours « à vérifier » : une lecture n'est pas une preuve. */
export async function saveAiFindings(ctx: Ctx, siteId: string, list: (Omit<FindingDraft, "certainty" | "rule"> & { mail?: boolean })[]) {
  return mutate(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "sites.write", siteId);
    const known = await tx.select({ title: siteFindings.title, kind: siteFindings.kind, id: siteFindings.id }).from(siteFindings).where(eq(siteFindings.siteId, siteId));
    const fresh = list.filter((d) => !known.some((k) => k.kind === d.kind && alike(k.title, d.title) >= 0.8));
    for (const { mail, ...d } of fresh) await tx.insert(siteFindings).values({ ...d, estimate: d.estimate ?? null, companyId: ctx.companyId, siteId, rule: "ai", source: "ai", certainty: "suspicion", need: mail ? "inbox.read" : "quotes.read", createdBy: ctx.userId }).onConflictDoNothing();
    const [s] = await tx.select({ id: sites.id, name: sites.name }).from(sites).where(eq(sites.id, siteId));
    await syncAlerts(tx, ctx.companyId, s, fresh);
    await record(tx, ctx, { type: "site.documents_compared", entityType: "site", entityId: siteId, payload: { found: fresh.length } });
    return fresh.length;
  });
}
