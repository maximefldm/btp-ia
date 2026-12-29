import "server-only";
import { and, desc, eq, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { withSystem } from "../db";
import { adCampaigns, companies, companyConnections, memberships, type AdExternal } from "../db/schema";
import { notify } from "../events/processor";
import { record } from "../events/record";
import { getConnection, type Connection, type Provider } from "../integrations/connections";
import { createGoogleAd, googleSetStatus, googleStats, lines, type GoogleAdsConfig } from "../integrations/google-ads";
import { createMetaAd, metaFormLeads, metaSetStatus, metaStats, type MetaAdsConfig } from "../integrations/meta-ads";
import { AppError, notFound } from "../lib/errors";
import { geocode } from "../lib/geocode";
import { can, requirePerm, type Ctx } from "../permissions";
import { mutate, parse, read, zId, zOptText, zText } from "./_base";
import { listDocuments, readDocumentFile } from "./documents";
import { leadCounts, leadPageUrl, recordMetaLead } from "./leads";

/**
 * Publicités. Règles :
 * - budget total choisi à l'avance, plafond mensuel par entreprise, aucune mise en ligne sans validation humaine ;
 * - tout est créé à l'arrêt chez Meta ou Google, l'activation est la dernière étape ;
 * - Leboncoin et groupes Facebook n'ont pas d'API de dépôt pour les artisans : texte préparé, dépôt à la main.
 */

export const AD_CHANNELS = ["meta", "google", "leboncoin", "facebook_group"] as const;
export type AdChannel = (typeof AD_CHANNELS)[number];
export const isManual = (c: string) => c === "leboncoin" || c === "facebook_group";
const PROVIDER: Record<string, Provider> = { meta: "meta_ads", google: "google_ads" };
const DEFAULT_CAP = 50_000;
export const adsCap = (ctx: Ctx) => ctx.settings.adsMonthlyCapCents ?? DEFAULT_CAP;

const keyword = z.string().trim().min(2).max(80).refine((k) => k.split(/\s+/).length <= 10, "10 mots maximum par recherche");
const adInput = z.object({
  id: zId.nullish(),
  channel: z.enum(AD_CHANNELS),
  name: zText(100),
  headline: zText(600),
  body: zText(4000),
  keywords: z.array(keyword).max(40, "40 recherches maximum").default([]),
  photoIds: z.array(zId).max(2, "2 photos maximum").default([]),
  city: zOptText(120),
  radiusKm: z.number().int().min(5, "5 km minimum").max(80, "80 km maximum").default(25),
  budgetCents: z.number().int().min(0).max(1_000_000, "10 000 € maximum").default(0),
  days: z.number().int().min(3, "3 jours minimum").max(60, "60 jours maximum").default(14),
  landingUrl: z.url().refine((u) => u.startsWith("https://"), "adresse https attendue").nullish().or(z.literal("").transform(() => null)),
});
export type AdInput = z.input<typeof adInput>;

const CONTACT = /(?:\+33|0033|\b0)[\s.-]?[1-9](?:[\s.-]?\d{2}){4}\b|[\w.+-]+@[\w-]+\.\w+|https?:\/\/|www\./i;

function check(d: z.infer<typeof adInput>) {
  const bad = (m: string) => {
    throw new AppError(m, "invalid");
  };
  if (d.channel === "google") {
    const h = lines(d.headline);
    const b = lines(d.body);
    if (h.length < 3 || h.length > 15 || h.some((x) => x.length > 30)) bad("Google : 3 à 15 titres, un par ligne, 30 caractères maximum chacun");
    if (b.length < 2 || b.length > 4 || b.some((x) => x.length > 90)) bad("Google : 2 à 4 descriptions, une par ligne, 90 caractères maximum chacune");
    if (!d.keywords.length) bad("Google : indiquez au moins une recherche tapée par vos clients");
  }
  if (d.channel === "leboncoin" && CONTACT.test(`${d.headline}\n${d.body}`)) bad("Leboncoin interdit les coordonnées et les liens dans l'annonce : retirez téléphone, email et adresse de site");
  if (d.channel === "meta" && d.headline.length > 100) bad("Facebook : titre de 100 caractères maximum");
}

export async function listAds(ctx: Ctx) {
  requirePerm(ctx, "prospects.read");
  return read(ctx, async (tx) => {
    const rows = await tx.select().from(adCampaigns).orderBy(desc(adCampaigns.createdAt)).limit(100);
    const leads = await leadCounts(tx);
    return rows.map((a) => ({ ...a, leads: leads.find((l) => l.adId === a.id)?.n ?? 0, won: leads.find((l) => l.adId === a.id)?.won ?? 0 }));
  });
}

export async function getAd(ctx: Ctx, id: string) {
  requirePerm(ctx, "prospects.read");
  const aid = parse(zId, id);
  return read(ctx, async (tx) => {
    const [ad] = await tx.select().from(adCampaigns).where(eq(adCampaigns.id, aid));
    if (!ad) throw notFound("Publicité");
    const l = (await leadCounts(tx)).find((x) => x.adId === aid);
    return { ...ad, leads: l?.n ?? 0, won: l?.won ?? 0 };
  });
}

export async function saveAd(ctx: Ctx, input: AdInput) {
  requirePerm(ctx, "prospects.write");
  const d = parse(adInput, input);
  check(d);
  for (const p of d.photoIds) {
    const { doc } = await readDocumentFile(ctx, p, { view: true });
    if (!["image/jpeg", "image/png"].includes(doc.mimeType)) throw new AppError("Photo au format JPEG ou PNG attendue", "invalid");
  }
  // Zone de diffusion : la ville est placée sur la carte une fois pour toutes.
  let point: { latitude: number | null; longitude: number | null } = { latitude: null, longitude: null };
  if (d.city && !isManual(d.channel)) {
    const [g] = await geocode(d.city, 1);
    if (!g || g.score < 0.5) throw new AppError(`Ville « ${d.city} » introuvable : précisez avec le code postal`, "invalid");
    point = { latitude: g.latitude, longitude: g.longitude };
  }
  const { id, ...rest } = d;
  const values = { ...rest, ...point, landingUrl: d.landingUrl || null };
  return mutate(ctx, async (tx) => {
    if (id) {
      const [u] = await tx.update(adCampaigns).set({ ...values, lastError: null }).where(and(eq(adCampaigns.id, id), eq(adCampaigns.status, "draft"))).returning();
      if (!u) throw new AppError("Une publicité lancée ne se modifie plus : mettez-la en pause et créez-en une autre", "conflict");
      return u;
    }
    const [a] = await tx.insert(adCampaigns).values({ ...values, companyId: ctx.companyId, createdBy: ctx.userId }).returning();
    await record(tx, ctx, { type: "ad.created", entityType: "ad_campaign", entityId: a.id, payload: { name: a.name, channel: a.channel } });
    return a;
  });
}

/** Budgets déjà engagés ce mois-ci (publicités lancées, en pause ou terminées). */
const monthTotal = sql<number>`coalesce(sum(${adCampaigns.budgetCents}), 0)::int`;
const launchedThisMonth = and(ne(adCampaigns.status, "draft"), sql`${adCampaigns.launchedAt} >= date_trunc('month', now() at time zone 'Europe/Paris') at time zone 'Europe/Paris'`);
export const adsCommitted = (ctx: Ctx) => read(ctx, async (tx) => (await tx.select({ n: monthTotal }).from(adCampaigns).where(launchedThisMonth))[0].n);

const patch = (id: string, set: Partial<typeof adCampaigns.$inferInsert>) => withSystem((tx) => tx.update(adCampaigns).set(set).where(eq(adCampaigns.id, id)));
const parisDay = (d: Date) => new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris" }).format(d);
const DAY = 86_400_000;

async function needConnection(companyId: string, channel: string): Promise<Connection> {
  const c = await getConnection(companyId, PROVIDER[channel]);
  if (!c || c.status !== "connected") throw new AppError(`${channel === "meta" ? "Facebook / Instagram" : "Google Ads"} n'est pas relié (Prospection > Canaux)`, "invalid");
  return c;
}

/** Met la publicité en ligne sur le compte de l'entreprise. Dépense réelle : validation humaine obligatoire. */
export async function launchAd(ctx: Ctx, id: string) {
  requirePerm(ctx, "prospects.send");
  const ad = await getAd(ctx, id);
  if (isManual(ad.channel)) throw new AppError("Cette annonce se dépose à la main : copiez le texte, puis indiquez qu'elle est en ligne", "invalid");
  if (ad.latitude == null || ad.longitude == null) throw new AppError("Indiquez la ville autour de laquelle diffuser", "invalid");
  if (ad.budgetCents < ad.days * 100) throw new AppError("Budget trop faible : comptez au moins 1 € par jour", "invalid");
  if (ad.channel === "meta" && !ad.photoIds.length) throw new AppError("Ajoutez une photo de chantier", "invalid");
  const conn = await needConnection(ctx.companyId, ad.channel);
  const cfg = conn.config as unknown as MetaAdsConfig | GoogleAdsConfig;
  const currency = cfg.accounts.find((a) => a.id === cfg.accountId)?.currency;
  if (currency !== "EUR") throw new AppError(`Le compte publicitaire est en ${currency ?? "devise inconnue"} : un compte en euros est nécessaire`, "invalid");
  const photos = [];
  if (ad.channel === "meta") for (const p of ad.photoIds) photos.push(await readDocumentFile(ctx, p, { view: true }).then((f) => ({ bytes: f.bytes, mime: f.doc.mimeType })));

  const now = new Date();
  // Google démarre à minuit (jour entier), Meta tout de suite.
  const startsAt = ad.channel === "google" ? new Date(now.getTime() + DAY) : now;
  const endsAt = ad.channel === "google" ? new Date(startsAt.getTime() + (ad.days - 1) * DAY) : new Date(now.getTime() + ad.days * DAY);
  // Réservation du budget sous verrou : deux lancements simultanés ne dépassent pas le plafond, ni ne créent deux fois la publicité.
  await mutate(ctx, async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`ads:${ctx.companyId}`}))`);
    const [{ n }] = await tx.select({ n: monthTotal }).from(adCampaigns).where(launchedThisMonth);
    if (n + ad.budgetCents > adsCap(ctx)) throw new AppError(`Plafond publicitaire du mois atteint : ${n / 100} € déjà engagés sur ${adsCap(ctx) / 100} €. Réduisez le budget ou relevez le plafond dans Prospection > Canaux.`, "limit");
    const [ok] = await tx.update(adCampaigns).set({ status: "launching", launchedAt: now, endsAt, approvedBy: ctx.userId, lastError: null, external: {} }).where(and(eq(adCampaigns.id, ad.id), eq(adCampaigns.status, "draft"))).returning({ id: adCampaigns.id });
    if (!ok) throw new AppError("Cette publicité est déjà lancée ou en cours de lancement", "conflict");
  });

  let external: AdExternal = {};
  const save = async (e: AdExternal) => {
    external = e;
    await patch(ad.id, { external: e });
  };
  try {
    if (ad.channel === "meta") await createMetaAd(conn, ad, { photos, companyName: ctx.companyName, privacyUrl: leadPageUrl(ctx.companyId, { source: "meta", adId: ad.id }), startsAt, endsAt, save });
    else await createGoogleAd(conn, ad, { finalUrl: ad.landingUrl ?? leadPageUrl(ctx.companyId, { source: "google", adId: ad.id }), startsOn: parisDay(startsAt), endsOn: parisDay(endsAt), save });
  } catch (e) {
    const msg = e instanceof AppError ? e.message : "La plateforme n'a pas répondu";
    // Rien n'a pu être activé avant la dernière étape. Si la campagne existe, on s'assure qu'elle est bien arrêtée.
    const stopped = !external.campaign || (await setRemote(conn, ad.channel, external, false).then(() => true, () => false));
    await patch(ad.id, stopped ? { status: "draft", launchedAt: null, endsAt: null, lastError: msg } : { status: "error", lastError: `${msg}. Vérifiez dans le compte publicitaire que la campagne est bien arrêtée.` });
    if (!(e instanceof AppError)) console.error("[ads] launch", e);
    throw new AppError(`Publicité non lancée : ${msg}`, "invalid");
  }
  await mutate(ctx, async (tx) => {
    await tx.update(adCampaigns).set({ status: "active" }).where(eq(adCampaigns.id, ad.id));
    await record(tx, ctx, { type: "ad.launched", entityType: "ad_campaign", entityId: ad.id, payload: { name: ad.name, channel: ad.channel, budgetCents: ad.budgetCents, days: ad.days } });
  });
  return { id: ad.id, endsAt };
}

const setRemote = (c: Connection, channel: string, e: AdExternal, on: boolean) => (channel === "meta" ? metaSetStatus(c, e.campaign!, on ? "ACTIVE" : "PAUSED") : googleSetStatus(c, e, on ? "ENABLED" : "PAUSED"));

/** Pause ou reprise. Le budget total et la date de fin ne changent pas. */
export async function setAdRunning(ctx: Ctx, id: string, on: boolean) {
  requirePerm(ctx, "prospects.send");
  const ad = await getAd(ctx, id);
  if (!(on ? ["paused"] : ["active", "error"]).includes(ad.status)) throw new AppError(on ? "Seule une publicité en pause peut reprendre" : "Cette publicité n'est pas en ligne", "conflict");
  if (on && ad.endsAt && ad.endsAt < new Date()) throw new AppError("La période de diffusion est terminée : créez une nouvelle publicité", "invalid");
  if (!isManual(ad.channel) && ad.external.campaign) await setRemote(await needConnection(ctx.companyId, ad.channel), ad.channel, ad.external, on);
  await mutate(ctx, async (tx) => {
    await tx.update(adCampaigns).set({ status: on ? "active" : "paused", lastError: null }).where(eq(adCampaigns.id, ad.id));
    await record(tx, ctx, { type: on ? "ad.resumed" : "ad.paused", entityType: "ad_campaign", entityId: ad.id, payload: { name: ad.name } });
  });
}

/** Annonce Leboncoin ou groupe Facebook déposée à la main par l'utilisateur. */
export async function markPublished(ctx: Ctx, id: string, url: string | null) {
  requirePerm(ctx, "prospects.write");
  const ad = await getAd(ctx, id);
  if (!isManual(ad.channel) || ad.status !== "draft") throw new AppError("Annonce déjà en ligne", "conflict");
  const publishedUrl = parse(z.url().refine((u) => u.startsWith("https://"), "adresse https attendue").nullable(), url);
  await mutate(ctx, async (tx) => {
    await tx.update(adCampaigns).set({ status: "active", launchedAt: new Date(), publishedUrl, budgetCents: 0 }).where(eq(adCampaigns.id, ad.id));
    await record(tx, ctx, { type: "ad.published", entityType: "ad_campaign", entityId: ad.id, payload: { name: ad.name, channel: ad.channel } });
  });
}

export async function deleteAd(ctx: Ctx, id: string) {
  requirePerm(ctx, "prospects.write");
  await mutate(ctx, async (tx) => {
    const [d] = await tx.delete(adCampaigns).where(and(eq(adCampaigns.id, parse(zId, id)), eq(adCampaigns.status, "draft"))).returning({ name: adCampaigns.name });
    if (!d) throw new AppError("Seul un brouillon peut être supprimé", "conflict");
    await record(tx, ctx, { type: "ad.deleted", entityType: "ad_campaign", entityId: id, payload: d });
  });
}

export async function setAdsCap(ctx: Ctx, cents: number) {
  requirePerm(ctx, "admin.settings");
  const cap = parse(z.number().int().min(0).max(2_000_000, "20 000 € maximum"), cents);
  await mutate(ctx, async (tx) => {
    await tx.update(companies).set({ settings: sql`${companies.settings} || ${JSON.stringify({ adsMonthlyCapCents: cap })}::jsonb` }).where(eq(companies.id, ctx.companyId));
    await record(tx, ctx, { type: "company.settings_updated", entityType: "company", entityId: ctx.companyId, payload: { keys: ["adsMonthlyCapCents"], cap } });
  });
}

/** Arrête ce qui tourne avant de retirer l'accès au compte publicitaire. */
export async function pauseAllFor(ctx: Ctx, provider: "meta_ads" | "google_ads") {
  const channel = provider === "meta_ads" ? "meta" : "google";
  const rows = await read(ctx, (tx) => tx.select({ id: adCampaigns.id }).from(adCampaigns).where(and(eq(adCampaigns.channel, channel), inArray(adCampaigns.status, ["active", "error"]))));
  if (rows.length && !can(ctx, "prospects.send")) throw new AppError("Des publicités sont en ligne : mettez-les en pause d'abord", "conflict");
  for (const r of rows) await setAdRunning(ctx, r.id, false);
}

/** Tâche de fond : résultats, refus de la plateforme, fin de diffusion et relève de secours des demandes. */
export async function refreshAds() {
  // Lancement interrompu (serveur coupé en route) : rien n'est actif tant que la dernière étape n'est pas faite, mais on le signale.
  await withSystem((tx) => tx.update(adCampaigns).set({ status: "error", lastError: "Lancement interrompu : mettez en pause pour vous assurer qu'elle est arrêtée, puis recréez-la." }).where(and(eq(adCampaigns.status, "launching"), lt(adCampaigns.updatedAt, new Date(Date.now() - 15 * 60_000)))));
  const rows = await withSystem((tx) =>
    tx
      .select({ ad: adCampaigns, c: companyConnections })
      .from(adCampaigns)
      .innerJoin(companyConnections, and(eq(companyConnections.companyId, adCampaigns.companyId), eq(companyConnections.status, "connected"), sql`${companyConnections.provider} = case ${adCampaigns.channel} when 'meta' then 'meta_ads' else 'google_ads' end`))
      .where(
        and(
          inArray(adCampaigns.channel, ["meta", "google"]),
          // Les chiffres et les demandes arrivent encore quelques jours après la fin.
          or(inArray(adCampaigns.status, ["active", "paused"]), and(eq(adCampaigns.status, "ended"), sql`${adCampaigns.endsAt} > now() - interval '3 days'`)),
          or(isNull(adCampaigns.statsAt), lt(adCampaigns.statsAt, new Date(Date.now() - 25 * 60_000))),
        ),
      )
      .orderBy(sql`${adCampaigns.statsAt} asc nulls first`)
      .limit(40),
  );
  for (const { ad, c } of rows) {
    try {
      const { stats, issue } = ad.channel === "meta" ? await metaStats(c, ad.external) : await googleStats(c, ad.external);
      const ended = ad.endsAt && ad.endsAt.getTime() + (ad.channel === "google" ? DAY : 0) < Date.now();
      await patch(ad.id, { stats, statsAt: new Date(), lastError: issue, ...(ended ? { status: "ended" } : {}) });
      if (issue && issue !== ad.lastError) await alertTeam(ad.companyId, `Publicité « ${ad.name} » bloquée`, issue, ad.id);
      if (ad.channel === "meta") for (const l of await metaFormLeads(c, ad.external)) await recordMetaLead(ad.companyId, l);
    } catch (e) {
      await patch(ad.id, { statsAt: new Date(), lastError: (e as Error).message.slice(0, 300) });
    }
  }
}

async function alertTeam(companyId: string, title: string, body: string, adId: string) {
  await withSystem(async (tx) => {
    const leaders = await tx.select({ u: memberships.userId }).from(memberships).where(and(eq(memberships.companyId, companyId), inArray(memberships.role, ["owner", "admin"]), eq(memberships.status, "active")));
    await notify(tx, companyId, leaders.map((l) => l.u), { type: "ad", title, body, link: `/prospects/ads/${adId}`, priority: 1 });
  });
}

/** Photos de chantier utilisables en publicité (formats acceptés par Meta), les choisies d'abord. */
export async function adPhotos(ctx: Ctx, selected: string[] = []) {
  if (!can(ctx, "documents.read")) return [];
  const rows = (await listDocuments(ctx, { kind: "photo", limit: 200 })).filter((d) => ["image/jpeg", "image/png"].includes(d.mimeType));
  return rows.sort((a, b) => Number(selected.includes(b.id)) - Number(selected.includes(a.id))).slice(0, 60).map((d) => ({ id: d.id, name: d.name, siteName: d.siteName }));
}
