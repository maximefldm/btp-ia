import "server-only";
import { and, count, desc, eq, exists, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import { withSystem, type Tx } from "../db";
import { companies, companyConnections, documents, domainEvents, memberships, sites, socialPosts, socialTargets } from "../db/schema";
import { notify } from "../events/processor";
import { record } from "../events/record";
import { getConnection, patchConnection } from "../integrations/connections";
import { accountOn, NETWORK_PROVIDER, publishOn, socialAccounts, socialConfig, SocialError, type SocialAccount } from "../integrations/social";
import { eachCompany } from "../jobs/each-company";
import { AppError, notFound } from "../lib/errors";
import { companyOpen } from "../lib/trial";
import { socialPhotoPath } from "../lib/social-photo";
import { assertSiteAccess, can, requirePerm, type Ctx } from "../permissions";
import { NETWORK_LABEL, NETWORKS, PHOTOS_MAX, socialProblems, type Network, type SocialView, type TargetStatus } from "@/lib/social";
import { parisParts, parisTime } from "./appointments";
import { mutate, pageWindow, parse, read, zDate, zId } from "./_base";
import { listDocuments, visibleDocumentScope } from "./documents";

/**
 * Publications programmées. Règles :
 * - rien ne part sans qu'une personne ait programmé ce texte, ces photos et cette page ;
 * - réseau relié : BTP IA publie à l'heure ; sinon, la personne est prévenue à l'heure et publie elle-même ;
 * - jamais deux fois : si la dernière étape reste sans réponse, on demande de vérifier au lieu de recommencer.
 */

export type SocialPost = typeof socialPosts.$inferSelect;
export type SocialTarget = Omit<typeof socialTargets.$inferSelect, "network" | "status"> & { network: Network; status: TargetStatus };
export interface SocialItem { post: SocialPost; siteName: string | null; targets: SocialTarget[] }

const MIN = 60_000;
const MAX_TRIES = 4;
/** Au-delà, un message daté n'a plus de sens : la personne décide. */
const LATE = 12 * 60 * MIN;
const MOVING = ["sending", "posting"];

const order = (t: SocialTarget[]) => [...t].sort((a, b) => NETWORKS.indexOf(a.network) - NETWORKS.indexOf(b.network));
async function withTargets(tx: Tx, rows: { post: SocialPost; siteName: string | null }[]): Promise<SocialItem[]> {
  if (!rows.length) return [];
  const all = (await tx.select().from(socialTargets).where(inArray(socialTargets.postId, rows.map((r) => r.post.id)))) as SocialTarget[];
  return rows.map((r) => ({ ...r, targets: order(all.filter((t) => t.postId === r.post.id)) }));
}

// ---------- Lecture ----------

export async function socialSetup(ctx: Ctx) {
  requirePerm(ctx, "prospects.read");
  const [meta, linkedin] = await Promise.all([getConnection(ctx.companyId, "meta_social"), getConnection(ctx.companyId, "linkedin")]);
  const view = (c: typeof meta) => (!c || c.status === "disconnected" ? null : { status: c.status, lastError: c.lastError, ...socialConfig(c) });
  return { meta: view(meta), linkedin: view(linkedin), accounts: { facebook: accountOn(meta, "facebook"), instagram: accountOn(meta, "instagram"), linkedin: accountOn(linkedin, "linkedin") } };
}

const needsPerson = sql<boolean>`exists (select 1 from social_targets t where t.post_id = ${socialPosts.id} and t.status in ('todo', 'failed', 'check'))`;
const inView = (v: SocialView) => eq(socialPosts.status, v === "upcoming" ? "scheduled" : v);

/** À venir : d'abord ce qui attend un geste, puis dans l'ordre des dates. */
export async function listSocialPosts(ctx: Ctx, view: SocialView = "upcoming", page = 1) {
  requirePerm(ctx, "prospects.read");
  const w = pageWindow(page, 50);
  return read(ctx, async (tx) => {
    const rows = await tx.select({ post: socialPosts, siteName: sites.name }).from(socialPosts).leftJoin(sites, eq(sites.id, socialPosts.siteId)).where(inView(view))
      .orderBy(...(view === "upcoming" ? [desc(needsPerson), socialPosts.scheduledAt] : view === "done" ? [desc(socialPosts.scheduledAt)] : [desc(socialPosts.updatedAt)]), socialPosts.id).limit(w.limit).offset(w.offset);
    return withTargets(tx, rows);
  });
}

export async function socialCounts(ctx: Ctx) {
  requirePerm(ctx, "prospects.read");
  const rows = await read(ctx, (tx) => tx.select({ s: socialPosts.status, n: count() }).from(socialPosts).groupBy(socialPosts.status));
  const n = (s: string) => rows.find((r) => r.s === s)?.n ?? 0;
  return { upcoming: n("scheduled"), draft: n("draft"), done: n("done") };
}

export async function getSocialPost(ctx: Ctx, id: string): Promise<SocialItem> {
  requirePerm(ctx, "prospects.read");
  const [r] = await read(ctx, async (tx) => withTargets(tx, await tx.select({ post: socialPosts, siteName: sites.name }).from(socialPosts).leftJoin(sites, eq(sites.id, socialPosts.siteId)).where(eq(socialPosts.id, parse(zId, id)))));
  if (!r) throw notFound("Publication");
  return r;
}

/** Photos prêtes à partager depuis le téléphone, par liens temporaires. */
export const sharePaths = (ctx: Ctx, photoIds: string[]) => photoIds.map((id) => socialPhotoPath(ctx.companyId, id, null, 24));

/** Photos à proposer : celles déjà choisies, puis les plus récentes que cette personne peut voir. */
export async function socialPhotos(ctx: Ctx, selected: string[] = []) {
  if (!can(ctx, "documents.read")) return selected.map((id) => ({ id, name: "Photo", siteId: null as string | null, siteName: null as string | null }));
  const rows = (await listDocuments(ctx, { kind: "photo", limit: 300 })).filter((d) => d.viewable).map((d) => ({ id: d.id, name: d.name, siteId: d.siteId, siteName: d.siteName }));
  const missing = selected.filter((id) => !rows.some((r) => r.id === id)).map((id) => ({ id, name: "Photo", siteId: null, siteName: null }));
  return [...missing, ...rows];
}

// ---------- Écriture ----------

const postInput = z.object({
  id: zId.nullish(),
  siteId: zId.nullish(),
  body: z.string().trim().max(5000, "5 000 caractères au plus"),
  photoIds: z.array(zId).max(PHOTOS_MAX, `${PHOTOS_MAX} photos au plus`).default([]),
  photosAllowed: z.boolean().default(false),
  networks: z.array(z.object({ network: z.enum(NETWORKS), body: z.string().trim().max(5000).nullish() })).max(NETWORKS.length).refine((l) => new Set(l.map((x) => x.network)).size === l.length, "réseau en double"),
  day: zDate.nullish(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Heure invalide").nullish(),
  /** draft : gardé de côté. schedule : part à la date choisie. now : part tout de suite. */
  mode: z.enum(["draft", "schedule", "now"]),
});
export type SocialInput = z.input<typeof postInput>;

const lock = async (tx: Tx, id: string) => {
  const [post] = await tx.select().from(socialPosts).where(eq(socialPosts.id, parse(zId, id))).for("update");
  if (!post) throw notFound("Publication");
  return { post, targets: (await tx.select().from(socialTargets).where(eq(socialTargets.postId, post.id))) as SocialTarget[] };
};

export async function saveSocialPost(ctx: Ctx, input: unknown): Promise<{ id: string; scheduledAt: Date | null; targets: SocialTarget[] }> {
  requirePerm(ctx, "prospects.write");
  const d = parse(postInput, input);
  const go = d.mode !== "draft";
  if (go) requirePerm(ctx, "prospects.send");
  let at: Date | null = d.day && d.time ? parisTime(d.day, d.time) : null;
  if (d.mode === "now") at = new Date();
  if (go) {
    if (!d.networks.length) throw new AppError("Choisissez au moins un réseau", "invalid");
    if (!at) throw new AppError("Choisissez le jour et l'heure", "invalid");
    if (at.getTime() < Date.now() - 5 * MIN) throw new AppError("Cette heure est déjà passée", "invalid");
    if (at.getTime() > Date.now() + 366 * 86_400_000) throw new AppError("Un an à l'avance au plus", "invalid");
    const problems = [...new Set(d.networks.flatMap((n) => socialProblems(n.network, n.body || d.body, d.photoIds.length)))];
    if (problems.length) throw new AppError(problems.join(". "), "invalid");
    if (d.photoIds.length && !d.photosAllowed) throw new AppError("Confirmez l'accord des clients et des personnes que l'on voit sur les photos", "invalid");
  } else if (!d.body && !d.photoIds.length) throw new AppError("Écrivez un texte ou ajoutez une photo", "invalid");
  const accounts = await socialAccounts(ctx.companyId);
  const out = await mutate(ctx, async (tx) => {
    if (d.siteId) await assertSiteAccess(tx, ctx, "sites.read", d.siteId);
    const ids = [...new Set(d.photoIds)];
    const old = d.id ? await lock(tx, d.id) : null;
    if (old?.post.status === "done") throw new AppError("Cette publication est déjà partie : créez-en une autre", "conflict");
    if (old?.targets.some((t) => MOVING.includes(t.status))) throw new AppError("Cette publication est en train de partir", "conflict");
    if (old?.targets.some((t) => t.status === "check")) throw new AppError("Vérifiez d'abord si cette publication est en ligne", "conflict");
    // Une photo déjà choisie par quelqu'un d'autre peut rester ; une nouvelle doit être visible de cette personne.
    const added = ids.filter((id) => !old?.post.photoIds.includes(id));
    if (added.length) {
      const seen = await tx.select({ id: documents.id }).from(documents).where(and(inArray(documents.id, added), eq(documents.kind, "photo"), await visibleDocumentScope(tx, ctx)));
      if (seen.length !== added.length) throw notFound("Photo");
    }
    // Déjà en ligne sur un réseau : ce réseau-là ne bouge plus.
    const kept = old?.targets.filter((t) => t.status === "published") ?? [];
    if (kept.length && !go) throw new AppError("Cette publication est déjà en ligne sur un réseau : programmez les autres ou laissez-les", "conflict");
    const values = { siteId: d.siteId ?? null, body: d.body, photoIds: ids, photosAllowed: d.photosAllowed && ids.length > 0, status: go ? "scheduled" : "draft", scheduledAt: at, approvedBy: go ? ctx.userId : null };
    const [post] = old ? await tx.update(socialPosts).set(values).where(eq(socialPosts.id, old.post.id)).returning() : await tx.insert(socialPosts).values({ ...values, companyId: ctx.companyId, createdBy: ctx.userId }).returning();
    await tx.delete(socialTargets).where(and(eq(socialTargets.postId, post.id), sql`${socialTargets.status} <> 'published'`));
    const fresh = d.networks.filter((n) => !kept.some((k) => k.network === n.network));
    if (go && !fresh.length) throw new AppError("Cette publication est déjà en ligne sur ces réseaux", "conflict");
    const rows = fresh.map((n) => ({ companyId: ctx.companyId, postId: post.id, network: n.network, body: n.body && n.body !== d.body ? n.body : null, auto: go && !!accounts[n.network], accountId: accounts[n.network]?.id ?? null, accountName: accounts[n.network]?.name ?? null }));
    const targets = rows.length ? await tx.insert(socialTargets).values(rows).returning() : [];
    await record(tx, ctx, { type: go ? "social_post.scheduled" : "social_post.saved", entityType: "social_post", entityId: post.id, payload: { networks: d.networks.map((n) => n.network), photos: ids.length, ...(go ? { at: post.scheduledAt!.toISOString(), ...(ids.length ? { photosAllowed: true } : {}) } : {}) } });
    return { id: post.id, scheduledAt: post.scheduledAt, targets: order(targets as SocialTarget[]) };
  });
  if (d.mode !== "now") return out;
  await processPost(ctx.companyId, out.id, { quiet: true });
  return { ...out, targets: (await getSocialPost(ctx, out.id)).targets };
}

/** Annule la programmation : la publication redevient un brouillon. */
export async function unscheduleSocialPost(ctx: Ctx, id: string) {
  requirePerm(ctx, "prospects.write");
  await mutate(ctx, async (tx) => {
    const { post, targets } = await lock(tx, id);
    if (post.status !== "scheduled" || targets.some((t) => t.status !== "waiting" || t.tries)) throw new AppError("Cette publication est déjà partie ou en train de partir", "conflict");
    await tx.update(socialPosts).set({ status: "draft", approvedBy: null }).where(eq(socialPosts.id, post.id));
    await record(tx, ctx, { type: "social_post.unscheduled", entityType: "social_post", entityId: post.id, payload: {} });
  });
}

export async function deleteSocialPost(ctx: Ctx, id: string) {
  requirePerm(ctx, "prospects.write");
  await mutate(ctx, async (tx) => {
    const { post, targets } = await lock(tx, id);
    if (targets.some((t) => MOVING.includes(t.status) || t.status === "published" || t.status === "check")) throw new AppError("Cette publication est en ligne ou en train de partir : supprimez-la depuis le réseau", "conflict");
    await tx.delete(socialPosts).where(eq(socialPosts.id, post.id));
    await record(tx, ctx, { type: "social_post.deleted", entityType: "social_post", entityId: post.id, payload: {} });
  });
}

/** Terminée quand chaque réseau est servi ou abandonné. */
const settle = (tx: Tx, postId: string) =>
  tx.update(socialPosts).set({ status: "done" }).where(and(eq(socialPosts.id, postId), eq(socialPosts.status, "scheduled"), sql`not exists (select 1 from social_targets t where t.post_id = ${postId} and t.status not in ('published', 'skipped'))`));

const zLink = z.url().max(500).refine((u) => u.startsWith("https://"), "adresse https attendue").nullish().or(z.literal("").transform(() => null));

/** Suite donnée par une personne : publié à la main, à renvoyer, ou abandonné sur ce réseau. */
export async function resolveSocialTarget(ctx: Ctx, input: unknown) {
  const d = parse(z.object({ id: zId, do: z.enum(["published", "retry", "skip"]), url: zLink }), input);
  requirePerm(ctx, d.do === "retry" ? "prospects.send" : "prospects.write");
  const accounts = d.do === "retry" ? await socialAccounts(ctx.companyId) : null;
  const postId = await mutate(ctx, async (tx) => {
    const [ref] = await tx.select({ postId: socialTargets.postId }).from(socialTargets).where(eq(socialTargets.id, d.id));
    if (!ref) throw notFound("Publication");
    const { post, targets } = await lock(tx, ref.postId);
    const t = targets.find((x) => x.id === d.id)!;
    if (!["todo", "failed", "check"].includes(t.status)) throw new AppError("Cette publication n'attend rien de vous", "conflict");
    const mine = eq(socialTargets.id, t.id);
    if (d.do === "retry") {
      const account = accounts![t.network];
      if (!account) throw new AppError(`Reliez d'abord ${NETWORK_LABEL[t.network]}, ou publiez à la main`, "invalid");
      await tx.update(socialTargets).set({ status: "waiting", auto: true, accountId: account.id, accountName: account.name, tries: 0, retryAt: null, lastError: null }).where(mine);
    } else {
      await tx.update(socialTargets).set({ status: d.do === "skip" ? "skipped" : "published", lastError: null, ...(d.do === "published" ? { auto: false, url: d.url ?? null, publishedAt: new Date(), body: t.body ?? post.body } : {}) }).where(mine);
      await settle(tx, post.id);
    }
    await record(tx, ctx, { type: d.do === "published" ? "social_post.published" : d.do === "retry" ? "social_post.retried" : "social_post.skipped", entityType: "social_post", entityId: post.id, payload: { network: t.network, byHand: d.do === "published" } });
    return post.id;
  });
  if (d.do !== "retry") return null;
  await processPost(ctx.companyId, postId, { quiet: true, late: true });
  return (await getSocialPost(ctx, postId)).targets.find((t) => t.id === d.id) ?? null;
}

// ---------- Comptes ----------

/** Page choisie quand l'entreprise en a plusieurs. Ce qui est programmé suit la nouvelle page. */
export async function selectSocialPage(ctx: Ctx, input: unknown) {
  requirePerm(ctx, "admin.settings");
  const d = parse(z.object({ provider: z.enum(["meta_social", "linkedin"]), pageId: z.string().max(60) }), input);
  const c = await getConnection(ctx.companyId, d.provider);
  if (!c || c.status === "disconnected") throw notFound("Compte");
  const page = socialConfig(c).pages.find((p) => p.id === d.pageId);
  if (!page) throw notFound("Page");
  const next = { ...c, config: { ...c.config, pageId: page.id } };
  await mutate(ctx, async (tx) => {
    await tx.update(companyConnections).set({ config: next.config, label: page.name }).where(eq(companyConnections.id, c.id));
    for (const n of NETWORKS) if (NETWORK_PROVIDER[n] === d.provider) await follow(tx, n, accountOn(next, n));
    await record(tx, ctx, { type: "social_post.page_selected", entityType: "connection", entityId: c.id, payload: { provider: d.provider, page: page.name } });
  });
}
const follow = (tx: Tx, n: Network, a: SocialAccount | null) =>
  tx.update(socialTargets).set(a ? { accountId: a.id, accountName: a.name } : { auto: false, accountId: null, accountName: null }).where(and(eq(socialTargets.network, n), eq(socialTargets.status, "waiting"), eq(socialTargets.auto, true)));

/** Compte débranché : ce qui devait partir seul devient un rappel, rien n'est perdu. */
export async function socialDisconnected(tx: Tx, provider: string) {
  for (const n of NETWORKS) if (NETWORK_PROVIDER[n] === provider) await follow(tx, n, null);
}

// ---------- Envoi ----------

type Outcome = { network: Network; status: "published" | "todo" | "failed" | "check"; error?: string };

async function deliver(companyId: string, post: SocialPost, t: SocialTarget, late: boolean): Promise<Outcome | null> {
  const n = t.network, mine = and(eq(socialTargets.id, t.id), eq(socialTargets.companyId, companyId));
  const set = (v: Partial<typeof socialTargets.$inferInsert>) => withSystem((tx) => tx.update(socialTargets).set(v).where(mine));
  const fail = async (error: string): Promise<Outcome> => {
    await set({ status: "failed", lastError: error });
    return { network: n, status: "failed", error };
  };
  if (!t.auto) {
    await set({ status: "todo" });
    return { network: n, status: "todo" };
  }
  if (!late && Date.now() - post.scheduledAt!.getTime() > LATE) return fail("L'heure prévue est dépassée de plus de 12 heures : relisez, puis publiez si c'est encore d'actualité");
  const c = await getConnection(companyId, NETWORK_PROVIDER[n]);
  const account = accountOn(c, n);
  if (!c || !account) return fail(`${NETWORK_LABEL[n]} n'est plus relié : reliez le compte, ou publiez à la main`);
  if (account.id !== t.accountId) return fail("La page choisie a changé depuis la programmation : vérifiez, puis publiez");
  const text = t.body ?? post.body;
  try {
    const done = await publishOn(n, c, account.id, { companyId, text, photoIds: post.photoIds, committing: () => set({ status: "posting" }).then(() => undefined) });
    await set({ status: "published", externalId: done.id, url: done.url, publishedAt: new Date(), lastError: null, body: text });
    await withSystem((tx) => tx.insert(domainEvents).values({ companyId, type: "social_post.published", entityType: "social_post", entityId: post.id, payload: { network: n }, actorKind: "system" }));
    if (c.lastError) await patchConnection(c.id, { lastError: null });
    return { network: n, status: "published" };
  } catch (e) {
    const kind = e instanceof SocialError ? e.kind : null;
    if (!kind) console.error("[social]", t.id, e);
    const [now] = await withSystem((tx) => tx.select({ status: socialTargets.status }).from(socialTargets).where(mine));
    const message = kind ? (e as Error).message : "L'envoi a échoué";
    if (kind === "unsure" || (!kind && now?.status === "posting")) {
      const error = `${message}. La publication est peut-être en ligne : vérifiez sur ${NETWORK_LABEL[n]} avant de recommencer`;
      await set({ status: "check", lastError: error });
      return { network: n, status: "check", error };
    }
    if (kind === "auth") await patchConnection(c.id, { status: "error", lastError: message });
    if ((kind === "retry" || !kind) && t.tries < MAX_TRIES) {
      await set({ status: "waiting", retryAt: new Date(Date.now() + 5 * MIN * t.tries), lastError: `${message} : nouvel essai dans quelques minutes` });
      return null;
    }
    return fail(message);
  }
}

const list = (o: Outcome[]) => o.map((x) => NETWORK_LABEL[x.network]).join(", ").replace(/, ([^,]+)$/, " et $1");

/** Tous les réseaux d'une publication arrivée à son heure, puis une seule notification. */
async function processPost(companyId: string, postId: string, o: { quiet?: boolean; late?: boolean } = {}) {
  const out: Outcome[] = [];
  let post: SocialPost | undefined;
  for (;;) {
    // Pris sous le verrou de la publication : ni modification en même temps, ni double envoi.
    const claimed = await withSystem(async (tx) => {
      const [p] = await tx.select().from(socialPosts).where(and(eq(socialPosts.id, postId), eq(socialPosts.companyId, companyId), eq(socialPosts.status, "scheduled"), lte(socialPosts.scheduledAt, sql`now() + interval '1 second'`))).for("update");
      if (!p) return null;
      const [t] = await tx.select().from(socialTargets).where(and(eq(socialTargets.postId, p.id), eq(socialTargets.status, "waiting"), or(isNull(socialTargets.retryAt), lte(socialTargets.retryAt, new Date())))).limit(1);
      if (!t) return null;
      const [u] = await tx.update(socialTargets).set({ status: "sending", tries: t.tries + 1, retryAt: null }).where(eq(socialTargets.id, t.id)).returning();
      return { p, t: u as SocialTarget };
    });
    if (!claimed) break;
    post = claimed.p;
    const r = await deliver(companyId, claimed.p, claimed.t, !!o.late);
    if (r) out.push(r);
  }
  if (!post) return;
  const p = post;
  await withSystem(async (tx) => {
    await settle(tx, p.id);
    if (o.quiet || !out.length) return; // la personne est devant l'écran
    const by = (s: Outcome["status"]) => out.filter((x) => x.status === s);
    const todo = by("todo"), bad = [...by("failed"), ...by("check")], ok = by("published");
    const title = bad.length ? `Publication à vérifier sur ${list(bad)}` : todo.length ? `C'est l'heure de publier sur ${list(todo)}` : `Publication en ligne sur ${list(ok)}`;
    await notify(tx, companyId, await recipients(tx, companyId, p), { type: "social", title, body: bad[0]?.error ?? p.body.slice(0, 140), link: bad.length || todo.length ? `/publications/${p.id}` : "/publications?view=done", priority: bad.length || todo.length ? 1 : 2 });
  });
}

/** Celui qui a programmé ; s'il est parti, la direction. */
async function recipients(tx: Tx, companyId: string, p: SocialPost) {
  const rows = await tx.select({ u: memberships.userId, role: memberships.role }).from(memberships).where(and(eq(memberships.companyId, companyId), eq(memberships.status, "active")));
  const who = p.approvedBy ?? p.createdBy;
  return rows.some((r) => r.u === who) ? [who!] : rows.filter((r) => ["owner", "admin"].includes(r.role)).map((r) => r.u);
}

/** Tâche de fond : ce qui est arrivé à son heure. */
export async function sendDueSocialPosts() {
  await withSystem(async (tx) => {
    const stale = lt(socialTargets.updatedAt, new Date(Date.now() - 10 * MIN));
    // Coupé pendant la préparation : rien n'est parti, on reprend. Coupé pendant la dernière étape : impossible de savoir.
    await tx.update(socialTargets).set({ status: "waiting" }).where(and(eq(socialTargets.status, "sending"), stale));
    const lost = await tx.update(socialTargets).set({ status: "check", lastError: "L'envoi a été coupé. La publication est peut-être en ligne : vérifiez avant de recommencer" }).where(and(eq(socialTargets.status, "posting"), stale)).returning();
    for (const t of lost) {
      const [p] = await tx.select().from(socialPosts).where(eq(socialPosts.id, t.postId));
      await notify(tx, t.companyId, await recipients(tx, t.companyId, p), { type: "social", title: `Publication à vérifier sur ${NETWORK_LABEL[t.network as Network]}`, body: t.lastError!, link: `/publications/${p.id}`, priority: 1 });
    }
  });
  const due = await withSystem((tx) =>
    tx.select({ id: socialPosts.companyId, postId: socialPosts.id }).from(socialPosts).innerJoin(companies, eq(companies.id, socialPosts.companyId))
      .where(and(companyOpen(), eq(socialPosts.status, "scheduled"), lte(socialPosts.scheduledAt, new Date()), exists(tx.select({ x: sql`1` }).from(socialTargets).where(and(eq(socialTargets.postId, socialPosts.id), eq(socialTargets.status, "waiting"), or(isNull(socialTargets.retryAt), lte(socialTargets.retryAt, new Date())))))))
      .orderBy(socialPosts.scheduledAt).limit(500),
  );
  const perCompany = [...new Set(due.map((d) => d.id))].map((id) => ({ id, posts: due.filter((d) => d.id === id) }));
  await eachCompany("social", perCompany, async (c) => {
    for (const p of c.posts) await processPost(c.id, p.postId);
  });
}

/** Jour et heure proposés à la création : demain, en fin de journée. */
export const defaultSlot = () => ({ day: parisParts(new Date(Date.now() + 86_400_000)).day, time: "18:00" });
export const slotOf = (d: Date) => parisParts(d);
