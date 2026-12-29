import "server-only";
import type { AdExternal, AdStats, adCampaigns } from "../db/schema";
import { AppError } from "../lib/errors";
import { httpJson, readSecrets, type Connection } from "./connections";
import { redirectUri } from "./mail";

/**
 * Publicités Facebook et Instagram (API Marketing de Meta, officielle).
 * L'entreprise autorise BTP IA sur SON compte publicitaire et SA page ; elle paie Meta directement.
 * Format : photo (ou avant/après en carrousel) + formulaire de demande affiché dans Facebook/Instagram.
 */

const V = () => process.env.META_GRAPH_VERSION || "v26.0";
const G = (path: string) => `https://graph.facebook.com/${V()}/${path}`;

export interface AdAccount { id: string; name: string; currency: string; loginId?: string }
export interface MetaPage { id: string; name: string }
export interface MetaAdsConfig { accounts: AdAccount[]; pages: MetaPage[]; accountId: string; pageId: string }
interface MetaAdsSecrets { token: string; pageTokens: Record<string, string> }

const get = <T>(token: string, path: string) => httpJson<T>(G(path), { headers: { Authorization: `Bearer ${token}` } });
const post = <T = { id: string }>(token: string, path: string, body: Record<string, unknown> = {}) =>
  httpJson<T>(G(path), { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body), timeoutMs: 30_000 });

export function metaAdsAuthorizeUrl(state: string) {
  const q = new URLSearchParams({
    client_id: process.env.META_APP_ID ?? "",
    config_id: process.env.META_ADS_CONFIG_ID ?? "",
    redirect_uri: redirectUri("meta_ads"),
    response_type: "code",
    override_default_response_type: "true",
    state,
  });
  return `https://www.facebook.com/${V()}/dialog/oauth?${q}`;
}

/** Code d'autorisation contre jeton (publicités et publications : même application Meta, autorisations séparées). */
export async function metaCode(provider: "meta_ads" | "meta_social", code: string) {
  const q = new URLSearchParams({ client_id: process.env.META_APP_ID ?? "", client_secret: process.env.META_APP_SECRET ?? "", code, redirect_uri: redirectUri(provider) });
  return (await httpJson<{ access_token: string }>(G(`oauth/access_token?${q}`))).access_token;
}
/** Jeton d'utilisateur système : les éléments partagés sont listés dans les autorisations du jeton. */
export async function metaSharedIds(token: string, scope: string) {
  const dbg = await httpJson<{ data: { granular_scopes?: { scope: string; target_ids?: string[] }[] } }>(G(`debug_token?${new URLSearchParams({ input_token: token, access_token: `${process.env.META_APP_ID}|${process.env.META_APP_SECRET}` })}`));
  return dbg.data.granular_scopes?.find((s) => s.scope === scope)?.target_ids?.slice(0, 20) ?? [];
}

/** Échange du code, puis lecture des comptes publicitaires et des pages que l'entreprise a partagés. */
export async function metaAdsOnboard(code: string) {
  const token = await metaCode("meta_ads", code);
  type Acc = { account_id: string; name?: string; currency: string };
  type Page = { id: string; name: string; access_token?: string };
  let accs = (await get<{ data: Acc[] }>(token, "me/adaccounts?fields=account_id,name,currency&limit=50")).data;
  let pages = (await get<{ data: Page[] }>(token, "me/accounts?fields=id,name,access_token&limit=50")).data;
  if (!accs.length) accs = await Promise.all((await metaSharedIds(token, "ads_management")).map((id) => get<Acc>(token, `act_${id.replace(/^act_/, "")}?fields=account_id,name,currency`)));
  if (!pages.length) pages = await Promise.all((await metaSharedIds(token, "pages_show_list")).map((id) => get<Page>(token, `${id}?fields=id,name,access_token`)));
  pages = pages.filter((p) => p.access_token);
  if (!accs.length) throw new AppError("Aucun compte publicitaire partagé : créez-en un dans Meta Business Suite, puis recommencez", "invalid");
  if (!pages.length) throw new AppError("Aucune page Facebook partagée : une page est nécessaire pour diffuser une publicité", "invalid");
  const config: MetaAdsConfig = {
    accounts: accs.map((a) => ({ id: a.account_id, name: a.name || a.account_id, currency: a.currency })),
    pages: pages.map((p) => ({ id: p.id, name: p.name })),
    accountId: accs[0].account_id,
    pageId: pages[0].id,
  };
  const secrets: MetaAdsSecrets = { token, pageTokens: Object.fromEntries(pages.map((p) => [p.id, p.access_token!])) };
  await subscribePage(secrets.pageTokens[config.pageId], config.pageId);
  return { config, secrets };
}

/** Les demandes reçues sur les formulaires de la page sont envoyées à BTP IA dès leur dépôt. */
const subscribePage = (pageToken: string, pageId: string) => post<unknown>(pageToken, `${pageId}/subscribed_apps`, { subscribed_fields: ["leadgen"] });

export async function metaSelectPage(c: Connection, pageId: string) {
  const token = readSecrets<MetaAdsSecrets>(c).pageTokens[pageId];
  if (!token) throw new AppError("Page inconnue : reconnectez Facebook", "invalid");
  await subscribePage(token, pageId);
}

type Ad = typeof adCampaigns.$inferSelect;
export interface AdPhoto { bytes: Uint8Array; mime: string }

/**
 * Crée la publicité complète, à l'arrêt, puis l'active en dernier : une erreur en route ne dépense rien.
 * `save` garde les identifiants au fur et à mesure pour pouvoir arrêter ou supprimer ce qui a été créé.
 */
export async function createMetaAd(c: Connection, ad: Ad, o: { photos: AdPhoto[]; companyName: string; privacyUrl: string; startsAt: Date; endsAt: Date; save: (e: AdExternal) => Promise<void> }) {
  const { token, pageTokens } = readSecrets<MetaAdsSecrets>(c);
  const cfg = c.config as unknown as MetaAdsConfig;
  const act = `act_${cfg.accountId}`;
  const name = `${ad.name} (BTP IA)`;

  const hashes: string[] = [];
  for (const p of o.photos) {
    const r = await post<{ images: Record<string, { hash: string }> }>(token, `${act}/adimages`, { bytes: Buffer.from(p.bytes).toString("base64") });
    hashes.push(Object.values(r.images)[0].hash);
  }
  const form = await post(pageTokens[cfg.pageId], `${cfg.pageId}/leadgen_forms`, {
    name: `${name} ${ad.id.slice(0, 8)} ${Date.now()}`,
    locale: "FR_FR",
    questions: [{ type: "FULL_NAME" }, { type: "PHONE" }, { type: "EMAIL" }, { type: "CITY" }, { type: "CUSTOM", key: "projet", label: "Quels travaux souhaitez-vous ?" }],
    privacy_policy: { url: o.privacyUrl, link_text: "Utilisation de vos données" },
    follow_up_action_url: o.privacyUrl,
  });
  const campaign = await post(token, `${act}/campaigns`, { name, objective: "OUTCOME_LEADS", buying_type: "AUCTION", special_ad_categories: [], is_adset_budget_sharing_enabled: false, status: "PAUSED" });
  const ext: AdExternal = { accountId: cfg.accountId, pageId: cfg.pageId, formId: form.id, campaign: campaign.id };
  await o.save(ext);
  const adSet = await post(token, `${act}/adsets`, {
    name,
    campaign_id: campaign.id,
    lifetime_budget: ad.budgetCents,
    start_time: o.startsAt.toISOString(),
    end_time: o.endsAt.toISOString(),
    billing_event: "IMPRESSIONS",
    optimization_goal: "LEAD_GENERATION",
    bid_strategy: "LOWEST_COST_WITHOUT_CAP",
    destination_type: "ON_AD",
    promoted_object: { page_id: cfg.pageId },
    targeting: { geo_locations: { custom_locations: [{ latitude: ad.latitude, longitude: ad.longitude, radius: ad.radiusKm, distance_unit: "kilometer" }] }, targeting_automation: { advantage_audience: 1 } },
    dsa_beneficiary: o.companyName,
    dsa_payor: o.companyName,
    status: "ACTIVE",
  });
  const cta = { type: "GET_QUOTE", value: { lead_gen_form_id: form.id } };
  const link = "https://fb.me/";
  const link_data =
    hashes.length > 1
      ? { message: ad.body, link, call_to_action: cta, multi_share_optimized: false, multi_share_end_card: false, child_attachments: hashes.map((image_hash, i) => ({ link, image_hash, name: i === 0 ? "Avant" : "Après", call_to_action: cta })) }
      : { message: ad.body, name: ad.headline, link, image_hash: hashes[0], call_to_action: cta };
  const creative = await post(token, `${act}/adcreatives`, { name, object_story_spec: { page_id: cfg.pageId, link_data } });
  const metaAd = await post(token, `${act}/ads`, { name, adset_id: adSet.id, creative: { creative_id: creative.id }, status: "ACTIVE" });
  await o.save({ ...ext, adSetId: adSet.id, adId: metaAd.id });
  await metaSetStatus(c, campaign.id, "ACTIVE");
}

export const metaSetStatus = (c: Connection, campaignId: string, status: "ACTIVE" | "PAUSED" | "DELETED") => post<unknown>(readSecrets<MetaAdsSecrets>(c).token, campaignId, { status });

export async function metaStats(c: Connection, e: AdExternal): Promise<{ stats: AdStats; issue: string | null }> {
  const { token } = readSecrets<MetaAdsSecrets>(c);
  const r = await get<{ data: { spend?: string; impressions?: string; clicks?: string }[] }>(token, `${e.campaign}/insights?fields=spend,impressions,clicks&date_preset=maximum`);
  const s = r.data[0];
  const review = e.adId ? await get<{ effective_status?: string }>(token, `${e.adId}?fields=effective_status`) : {};
  return {
    stats: { spendCents: Math.round(Number(s?.spend ?? 0) * 100), impressions: Number(s?.impressions ?? 0), clicks: Number(s?.clicks ?? 0) },
    issue: review.effective_status === "DISAPPROVED" ? "Meta a refusé cette publicité : ouvrez le Gestionnaire de publicités pour en voir la raison" : review.effective_status === "PENDING_BILLING_INFO" ? "Moyen de paiement manquant sur le compte publicitaire Meta" : null,
  };
}

// ---------- Demandes reçues ----------

export interface MetaLead { id: string; campaign_id?: string; form_id?: string; created_time: string; field_data?: { name: string; values: string[] }[] }
const LEAD_FIELDS = "fields=id,created_time,campaign_id,form_id,field_data";

export const metaLead = (c: Connection, pageId: string, leadId: string) => get<MetaLead>(readSecrets<MetaAdsSecrets>(c).pageTokens[pageId], `${leadId}?${LEAD_FIELDS}`);

/** Relève de secours, si une notification de Meta s'est perdue. */
export async function metaFormLeads(c: Connection, e: AdExternal) {
  const token = readSecrets<MetaAdsSecrets>(c).pageTokens[e.pageId ?? ""];
  if (!token || !e.formId) return [];
  return (await get<{ data: MetaLead[] }>(token, `${e.formId}/leads?${LEAD_FIELDS}&limit=100`)).data;
}

export function parseLeadgenWebhook(payload: unknown): { pageId: string; leadId: string }[] {
  const p = payload as { object?: string; entry?: { id?: string; changes?: { field?: string; value?: { leadgen_id?: string | number; page_id?: string | number } }[] }[] };
  if (p?.object !== "page") return [];
  return (p.entry ?? []).flatMap((e) =>
    (e.changes ?? []).filter((ch) => ch.field === "leadgen" && ch.value?.leadgen_id).map((ch) => ({ pageId: String(ch.value!.page_id ?? e.id), leadId: String(ch.value!.leadgen_id) })),
  );
}
