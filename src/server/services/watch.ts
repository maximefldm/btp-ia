import "server-only";
import { companyOpen } from "../lib/trial";
import { z } from "zod";
import { and, asc, desc, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";
import { withSystem, type Tx } from "../db";
import { companies, memberships, regulationFollows, regulations, sites, users, workers } from "../db/schema";
import { accessibleSiteIds, can, grantOf, requirePerm, type Ctx } from "../permissions";
import { record } from "../events/record";
import { notify, resolveAlerts, upsertAlert } from "../events/processor";
import { AppError, notFound } from "../lib/errors";
import { CHECKED_ON, CURATED, FEEDS } from "@/lib/regulations";
import { officialUrl, readFeed, REGULATION_KINDS, TOPIC_KEYS, topicsIn, TRADE_KEYS, tradesIn, WATCH_LIMIT, type Topic, type Trade } from "@/lib/watch";
import { dateFr } from "@/lib/format";
import { addDays } from "@/lib/workdays";
import { mutate, parse, read, today, zDate, zId, zOptText, zText } from "./_base";
import { createTask } from "./tasks";

export const canWatch = (ctx: Ctx) => !["client", "subcontractor", "worker"].includes(ctx.role) && can(ctx, "sites.write");
function guard(ctx: Ctx) {
  if (["client", "subcontractor", "worker"].includes(ctx.role)) throw notFound("Vigie");
  requirePerm(ctx, "sites.write");
}
/** Ce que l'entreprise décide d'un texte engage toute l'entreprise. */
export const canDecideWatch = (ctx: Ctx) => canWatch(ctx) && grantOf(ctx, "sites.write")?.scope === "all";

// ---------- Mise à jour des textes ----------

/** Textes relevés à la main : ajoutés, corrigés, ou retirés s'ils ont quitté la liste. */
export async function syncCurated() {
  await withSystem(async (tx) => {
    for (const { sourceOn, ...r } of CURATED) {
      const row = { ...r, publishedOn: sourceOn, checkedOn: CHECKED_ON, origin: "curated" as const, active: true };
      await tx.insert(regulations).values({ ...row, companyId: null }).onConflictDoUpdate({ target: [regulations.companyId, regulations.key], set: row });
    }
    await tx.update(regulations).set({ active: false }).where(and(isNull(regulations.companyId), eq(regulations.origin, "curated"), notInArray(regulations.key, CURATED.map((r) => r.key))));
  });
}

/** Fils officiels : titre, résumé et date repris tels quels. Rien n'est déduit, rien n'est rangé en obligation. */
export async function readFeeds() {
  let added = 0;
  for (const f of FEEDS) {
    try {
      const res = await fetch(f.url, { signal: AbortSignal.timeout(15_000), headers: { accept: "application/rss+xml, application/xml" } });
      if (!res.ok || !officialUrl(res.url)) throw new Error(`HTTP ${res.status}`);
      const xml = await res.text();
      if (xml.length > 3_000_000) throw new Error("fil trop lourd");
      const items = readFeed(xml);
      if (!items.length) throw new Error("fil vide ou illisible");
      const known = new Set(CURATED.map((r) => r.sourceUrl));
      await withSystem(async (tx) => {
        for (const i of items) {
          const text = `${i.title} ${i.summary}`, topics = topicsIn(text);
          const url = i.url.split("?")[0];
          if (!topics.length || known.has(url)) continue;
          const row = { title: i.title, summary: i.summary || i.title, publishedOn: i.publishedOn, checkedOn: today() };
          // Une actualité mise à jour garde la même ligne : l'adresse sert de clé.
          const [r] = await tx.insert(regulations).values({ ...row, companyId: null, key: `${f.key}:${url}`.slice(0, 300), kind: "news", sourceName: f.name, sourceUrl: url, importance: 3, topics, trades: tradesIn(i.title), origin: "feed" }).onConflictDoUpdate({ target: [regulations.companyId, regulations.key], set: row }).returning({ fresh: sql<boolean>`xmax = 0` });
          if (r?.fresh) added++;
        }
        await tx.delete(regulations).where(and(isNull(regulations.companyId), eq(regulations.origin, "feed"), sql`${regulations.publishedOn} < current_date - 365`, sql`not exists (select 1 from ${regulationFollows} f where f.regulation_id = ${regulations.id})`));
      });
    } catch (e) {
      console.error("[vigie]", f.key, e instanceof Error ? e.message : e);
    }
  }
  return added;
}

const profileOf = async (tx: Tx, companyId: string) => {
  const w = await tx.select({ trade: workers.trade, job: workers.jobTitle, skills: workers.skills }).from(workers).where(and(eq(workers.companyId, companyId), isNull(workers.deletedAt), eq(workers.active, true)));
  const s = await tx.select({ id: sites.id, name: sites.name, workType: sites.workType, description: sites.description }).from(sites).where(and(eq(sites.companyId, companyId), isNull(sites.deletedAt), inArray(sites.status, ["planned", "in_progress", "delayed"])));
  const active = s.map((x) => ({ id: x.id, name: x.name, trades: tradesIn(`${x.workType ?? ""} ${x.name} ${x.description ?? ""}`) }));
  return { trades: new Set<Trade>([...w.flatMap((x) => tradesIn([x.trade, x.job, ...x.skills].filter(Boolean).join(" "))), ...active.flatMap((x) => x.trades)]), sites: active };
};
/** Sans métier connu, rien n'est écarté : mieux vaut un texte de trop qu'un texte manqué. */
const concerns = (trades: string[], mine: Set<Trade>) => !trades.length || !mine.size || trades.some((t) => mine.has(t as Trade));

/** Passage quotidien : textes, fils, puis rappel des dates proches pas encore traitées. */
export async function runWatch() {
  await syncCurated();
  await readFeeds();
  const now = today();
  const list = await withSystem((tx) => tx.select({ id: companies.id }).from(companies).where(companyOpen()));
  for (const c of list) await withSystem(async (tx) => {
    const mine = (await profileOf(tx, c.id)).trades;
    const near = await tx.select().from(regulations).where(and(eq(regulations.active, true), eq(regulations.importance, 1), sql`(${regulations.companyId} is null or ${regulations.companyId} = ${c.id})`, sql`${regulations.effectiveOn} between ${now}::date and ${addDays(now, 45)}::date`, sql`not exists (select 1 from ${regulationFollows} f where f.regulation_id = ${regulations.id} and f.company_id = ${c.id} and f.status <> 'todo')`));
    const due = near.filter((r) => concerns(r.trades, mine));
    for (const r of due) await upsertAlert(tx, c.id, { key: `regulation:${r.id}`, type: "regulation", severity: 2, title: `Le ${dateFr(r.effectiveOn)} : ${r.title}`, body: r.action ?? r.summary, entityType: "regulation", entityId: r.id });
    const open = await tx.execute(sql`select key from alerts where company_id = ${c.id} and type = 'regulation' and status = 'open'`);
    await resolveAlerts(tx, c.id, (open.rows as { key: string }[]).map((x) => x.key).filter((k) => !due.some((r) => `regulation:${r.id}` === k)));
  }).catch((e) => console.error("[vigie]", c.id, e));
}

// ---------- Lecture et suivi ----------

export interface WatchFilter { topic?: string; status?: string; q?: string; all?: boolean }
export async function watchView(ctx: Ctx, f: WatchFilter = {}) {
  guard(ctx);
  return read(ctx, async (tx) => {
    const profile = await profileOf(tx, ctx.companyId);
    const ids = await accessibleSiteIds(tx, ctx, "sites.read");
    const mine = profile.sites.filter((s) => ids === null || ids.includes(s.id));
    const rows = await tx.select({ r: regulations, f: regulationFollows, responsible: users.name }).from(regulations).leftJoin(regulationFollows, and(eq(regulationFollows.regulationId, regulations.id), eq(regulationFollows.companyId, ctx.companyId))).leftJoin(users, eq(users.id, regulationFollows.responsibleId)).where(eq(regulations.active, true)).orderBy(asc(regulations.importance), desc(regulations.publishedOn)).limit(400);
    const now = today();
    const all = rows.map(({ r, f: follow, responsible }) => ({
      ...r, trades: r.trades as Trade[], topics: r.topics as Topic[], follow, responsible, status: (follow?.status ?? "new") as "new" | "todo" | "done" | "not_concerned", concerned: concerns(r.trades, profile.trades), upcoming: !!r.effectiveOn && r.effectiveOn > now,
      sites: r.trades.length ? mine.filter((s) => s.trades.some((t) => r.trades.includes(t))).slice(0, 6).map((s) => ({ id: s.id, name: s.name })) : [],
    }));
    const q = f.q?.toLowerCase().trim();
    const shown = all.filter((r) => (f.all || r.concerned || r.follow) && (!f.topic || r.topics.includes(f.topic as Topic)) && (f.status ? r.status === f.status : true) && (!q || `${r.title} ${r.summary} ${r.reference ?? ""}`.toLowerCase().includes(q)));
    // À venir d'abord, par date ; puis ce qui reste à lire, puis l'important.
    const rank = (r: (typeof all)[number]) => (["done", "not_concerned"].includes(r.status) ? 3 : r.origin === "feed" ? 2 : r.upcoming ? 0 : 1);
    shown.sort((a, b) => rank(a) - rank(b) || (rank(a) === 0 ? a.effectiveOn!.localeCompare(b.effectiveOn!) : a.importance - b.importance || (b.publishedOn ?? "").localeCompare(a.publishedOn ?? "")));
    const people = await tx.select({ id: users.id, name: users.name }).from(memberships).innerJoin(users, eq(users.id, memberships.userId)).where(and(eq(memberships.companyId, ctx.companyId), eq(memberships.status, "active"), inArray(memberships.role, ["owner", "admin", "site_manager", "office"]))).orderBy(asc(users.name));
    return { rows: shown, hidden: all.length - all.filter((r) => r.concerned || r.follow).length, trades: [...profile.trades], people, limit: WATCH_LIMIT, toRead: all.filter((r) => r.concerned && r.status === "new" && r.origin !== "feed").length, checkedOn: all.map((r) => r.checkedOn).sort().at(-1) ?? null };
  });
}
export type WatchRow = Awaited<ReturnType<typeof watchView>>["rows"][number];

export const followInput = z.object({ id: zId, status: z.enum(["todo", "done", "not_concerned"]), note: zOptText(2000), responsibleId: zId.nullish(), dueDate: zDate.nullish(), task: z.boolean().default(false) });
/** Décision de l'entreprise sur un texte : qui s'en charge, et une tâche si besoin. La personne choisie est prévenue. */
export async function followRegulation(ctx: Ctx, input: z.input<typeof followInput>) {
  guard(ctx);
  if (!canDecideWatch(ctx)) throw new AppError("La direction décide de la suite à donner à un texte", "forbidden");
  const d = parse(followInput, input);
  if (d.status === "not_concerned" && !d.note) throw new AppError("Dites en quelques mots pourquoi vous n'êtes pas concerné", "invalid");
  const r = await read(ctx, async (tx) => {
    const [row] = await tx.select({ r: regulations, f: regulationFollows }).from(regulations).leftJoin(regulationFollows, and(eq(regulationFollows.regulationId, regulations.id), eq(regulationFollows.companyId, ctx.companyId))).where(eq(regulations.id, d.id));
    if (!row) throw notFound("Texte");
    if (d.responsibleId && !(await tx.select({ id: memberships.id }).from(memberships).where(and(eq(memberships.companyId, ctx.companyId), eq(memberships.userId, d.responsibleId), eq(memberships.status, "active")))).length) throw notFound("Personne");
    return row;
  });
  const task = d.task && !r.f?.taskId ? await createTask(ctx, { title: `À vérifier : ${r.r.title}`.slice(0, 300), description: [r.r.action, r.r.reference, r.r.sourceUrl].filter(Boolean).join("\n"), priority: r.r.importance, dueDate: d.dueDate ?? null, assigneeIds: [] }) : null;
  return mutate(ctx, async (tx) => {
    const set = { status: d.status, note: d.note ?? null, responsibleId: d.responsibleId ?? r.f?.responsibleId ?? null, decidedBy: ctx.userId, decidedAt: new Date(), ...(task ? { taskId: task.id } : {}) };
    await tx.insert(regulationFollows).values({ ...set, companyId: ctx.companyId, regulationId: r.r.id }).onConflictDoUpdate({ target: [regulationFollows.companyId, regulationFollows.regulationId], set });
    if (d.status !== "todo") await resolveAlerts(tx, ctx.companyId, [`regulation:${r.r.id}`]);
    if (d.responsibleId && d.responsibleId !== ctx.userId && d.responsibleId !== r.f?.responsibleId) await notify(tx, ctx.companyId, [d.responsibleId], { type: "regulation", title: `À suivre pour l'entreprise : ${r.r.title}`, body: r.r.effectiveOn ? `Date d'effet : ${dateFr(r.r.effectiveOn)}` : undefined, link: `/vigie#texte-${r.r.id}` });
    await record(tx, ctx, { type: "regulation.followed", entityType: "regulation", entityId: r.r.id, payload: { title: r.r.title, status: d.status, taskId: task?.id } });
    return { title: r.r.title, task };
  });
}

export const regulationInput = z.object({ title: zText(300), summary: zText(2000), action: zOptText(1000), reference: zOptText(300), sourceUrl: z.string().trim().min(8).max(500), publishedOn: zDate, effectiveOn: zDate.nullish(), kind: z.enum(Object.keys(REGULATION_KINDS) as ["obligation"]), topics: z.array(z.enum(TOPIC_KEYS)).min(1, "Choisissez un sujet").max(5), trades: z.array(z.enum(TRADE_KEYS)).max(9).default([]) });
/** Texte ajouté par l'entreprise, visible d'elle seule. Adresse officielle et date exigées. */
export async function addRegulation(ctx: Ctx, input: z.input<typeof regulationInput>) {
  guard(ctx);
  if (!canDecideWatch(ctx)) throw new AppError("Seule la direction peut ajouter un texte", "forbidden");
  const d = parse(regulationInput, input);
  const url = officialUrl(d.sourceUrl);
  if (!url) throw new AppError("Donnez l'adresse d'un site officiel (legifrance.gouv.fr, service-public.gouv.fr, inrs.fr…)", "invalid");
  return mutate(ctx, async (tx) => {
    const [r] = await tx.insert(regulations).values({ ...d, companyId: ctx.companyId, key: url, sourceUrl: url, sourceName: new URL(url).hostname.replace(/^www\./, ""), checkedOn: today(), importance: 2, origin: "company", createdBy: ctx.userId }).onConflictDoNothing().returning();
    if (!r) throw new AppError("Ce texte est déjà dans votre liste", "conflict");
    await record(tx, ctx, { type: "regulation.added", entityType: "regulation", entityId: r.id, payload: { title: r.title, sourceUrl: url } });
    return r;
  });
}
export async function removeRegulation(ctx: Ctx, id: string) {
  guard(ctx);
  if (!canDecideWatch(ctx)) throw new AppError("Seule la direction peut retirer un texte", "forbidden");
  return mutate(ctx, async (tx) => {
    const [r] = await tx.delete(regulations).where(and(eq(regulations.id, parse(zId, id)), eq(regulations.companyId, ctx.companyId))).returning();
    if (!r) throw notFound("Texte");
    await record(tx, ctx, { type: "regulation.removed", entityType: "regulation", entityId: r.id, payload: { title: r.title } });
  });
}
