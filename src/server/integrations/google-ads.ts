import "server-only";
import type { AdExternal, AdStats, adCampaigns } from "../db/schema";
import { AppError } from "../lib/errors";
import { httpJson, type Connection } from "./connections";
import { accessToken } from "./mail";
import type { AdAccount } from "./meta-ads";

/**
 * Annonces dans les résultats de recherche Google (API Google Ads, officielle), sur le compte Google Ads de l'entreprise.
 * Le niveau d'accès dépend du projet Google Cloud de BTP Pro (plus de jeton de développeur depuis septembre 2026).
 */

const BASE = () => `https://googleads.googleapis.com/${process.env.GOOGLE_ADS_VERSION || "v26"}`;
export interface GoogleAdsConfig { accounts: AdAccount[]; accountId: string }

/** Recherches qui coûtent des clics sans jamais amener de client. */
const NEGATIVE = ["emploi", "recrutement", "salaire", "formation", "stage", "alternance"];

async function call<T>(token: string, path: string, body?: unknown, loginId?: string) {
  return httpJson<T>(`${BASE()}/${path}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(loginId ? { "login-customer-id": loginId } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    timeoutMs: 30_000,
  });
}
interface Row {
  customer?: { id: string; descriptiveName?: string; manager?: boolean; currencyCode?: string; status?: string };
  customerClient?: { id: string; descriptiveName?: string; currencyCode?: string };
  campaign?: { primaryStatus?: string };
  metrics?: { costMicros?: string; impressions?: string; clicks?: string };
}
const search = async (token: string, customerId: string, query: string, loginId?: string) => (await call<{ results?: Row[] }>(token, `customers/${customerId}/googleAds:search`, { query }, loginId)).results ?? [];

/** Comptes annonceurs accessibles, y compris ceux gérés par une agence (compte administrateur). */
export async function googleAdsAccounts(token: string): Promise<AdAccount[]> {
  const { resourceNames = [] } = await call<{ resourceNames?: string[] }>(token, "customers:listAccessibleCustomers");
  const out = new Map<string, AdAccount>();
  let lastError: unknown;
  for (const id of resourceNames.slice(0, 20).map((r) => r.split("/")[1])) {
    try {
      const c = (await search(token, id, "SELECT customer.id, customer.descriptive_name, customer.manager, customer.currency_code, customer.status FROM customer LIMIT 1"))[0]?.customer;
      if (!c || (c.status && c.status !== "ENABLED")) continue;
      if (!c.manager) out.set(id, { id, name: c.descriptiveName || id, currency: c.currencyCode ?? "EUR" });
      else
        for (const { customerClient: k } of await search(token, id, "SELECT customer_client.id, customer_client.descriptive_name, customer_client.currency_code FROM customer_client WHERE customer_client.manager = FALSE AND customer_client.status = 'ENABLED' LIMIT 50", id))
          if (k && !out.has(k.id)) out.set(k.id, { id: k.id, name: k.descriptiveName || k.id, currency: k.currencyCode ?? "EUR", loginId: id });
    } catch (e) {
      lastError = e; // compte fermé ou non autorisé : on garde les autres
    }
  }
  if (!out.size) throw lastError instanceof AppError ? lastError : new AppError("Aucun compte Google Ads actif : créez-en un sur ads.google.com avec cette adresse, puis recommencez", "invalid");
  return [...out.values()];
}

export const lines = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean);

type Ad = typeof adCampaigns.$inferSelect;

/** Crée la campagne en une seule opération, à l'arrêt, puis l'active : une erreur en route ne dépense rien. */
export async function createGoogleAd(c: Connection, ad: Ad, o: { finalUrl: string; startsOn: string; endsOn: string; save: (e: AdExternal) => Promise<void> }) {
  const cfg = c.config as unknown as GoogleAdsConfig;
  const id = cfg.accountId;
  const loginId = cfg.accounts.find((a) => a.id === id)?.loginId;
  const token = await accessToken(c);
  const rn = (kind: string, n: number) => `customers/${id}/${kind}/${n}`;
  const budget = rn("campaignBudgets", -1);
  const campaign = rn("campaigns", -2);
  const adGroup = rn("adGroups", -3);
  const name = `${ad.name} (BTP Pro ${ad.id.slice(0, 8)} ${Date.now()})`;
  const r = await call<{ mutateOperationResponses: { campaignResult?: { resourceName: string } }[] }>(
    token,
    `customers/${id}/googleAds:mutate`,
    {
      mutateOperations: [
        { campaignBudgetOperation: { create: { resourceName: budget, name, period: "CUSTOM_PERIOD", totalAmountMicros: String(ad.budgetCents * 10_000), explicitlyShared: false } } },
        {
          campaignOperation: {
            create: {
              resourceName: campaign,
              name,
              status: "PAUSED",
              advertisingChannelType: "SEARCH",
              campaignBudget: budget,
              targetSpend: {},
              startDateTime: `${o.startsOn} 00:00:00`,
              endDateTime: `${o.endsOn} 23:59:59`,
              networkSettings: { targetGoogleSearch: true, targetSearchNetwork: false, targetContentNetwork: false },
              geoTargetTypeSetting: { positiveGeoTargetType: "PRESENCE" },
              containsEuPoliticalAdvertising: "DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING",
            },
          },
        },
        { campaignCriterionOperation: { create: { campaign, proximity: { geoPoint: { latitudeInMicroDegrees: Math.round(ad.latitude! * 1e6), longitudeInMicroDegrees: Math.round(ad.longitude! * 1e6) }, radius: ad.radiusKm, radiusUnits: "KILOMETERS" } } } },
        ...NEGATIVE.map((text) => ({ campaignCriterionOperation: { create: { campaign, negative: true, keyword: { text, matchType: "BROAD" } } } })),
        { adGroupOperation: { create: { resourceName: adGroup, name, campaign, type: "SEARCH_STANDARD", status: "ENABLED" } } },
        ...ad.keywords.map((text) => ({ adGroupCriterionOperation: { create: { adGroup, status: "ENABLED", keyword: { text, matchType: "PHRASE" } } } })),
        {
          adGroupAdOperation: {
            create: {
              adGroup,
              status: "ENABLED",
              ad: { finalUrls: [o.finalUrl], responsiveSearchAd: { headlines: lines(ad.headline).map((text) => ({ text })), descriptions: lines(ad.body).map((text) => ({ text })) } },
            },
          },
        },
      ],
    },
    loginId,
  );
  const created = r.mutateOperationResponses.find((x) => x.campaignResult)?.campaignResult?.resourceName;
  if (!created) throw new AppError("Google n'a pas confirmé la création de la campagne", "invalid");
  const ext: AdExternal = { accountId: id, loginId, campaign: created };
  await o.save(ext);
  await googleSetStatus(c, ext, "ENABLED");
}

export async function googleSetStatus(c: Connection, e: AdExternal, status: "ENABLED" | "PAUSED") {
  await call(await accessToken(c), `customers/${e.accountId}/googleAds:mutate`, { mutateOperations: [{ campaignOperation: { update: { resourceName: e.campaign, status }, updateMask: "status" } }] }, e.loginId);
}

export async function googleStats(c: Connection, e: AdExternal): Promise<{ stats: AdStats; issue: string | null }> {
  const [r] = await search(await accessToken(c), e.accountId!, `SELECT campaign.primary_status, metrics.cost_micros, metrics.impressions, metrics.clicks FROM campaign WHERE campaign.resource_name = '${e.campaign}'`, e.loginId);
  return {
    stats: { spendCents: Math.round(Number(r?.metrics?.costMicros ?? 0) / 10_000), impressions: Number(r?.metrics?.impressions ?? 0), clicks: Number(r?.metrics?.clicks ?? 0) },
    issue: r?.campaign?.primaryStatus === "NOT_ELIGIBLE" ? "Google ne diffuse pas cette annonce : vérifiez le paiement et la validation dans Google Ads" : null,
  };
}
