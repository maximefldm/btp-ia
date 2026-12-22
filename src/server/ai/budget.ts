import "server-only";
import { eq, gte, sql } from "drizzle-orm";
import { withSystem } from "../db";
import { aiUsage, companies } from "../db/schema";
import { AppError } from "../lib/errors";
import { envLimit } from "../lib/limits";
import { assertQuota } from "../services/support";
import type { LLMProvider, LLMUsage } from "./providers/types";

/**
 * Plafond de dépense IA de la plateforme, vérifié avant CHAQUE appel au modèle (pas seulement au début d'une demande).
 * Il s'ajoute au quota de jetons de la formule de chaque entreprise. Dépassement possible : les seuls appels déjà partis.
 */

/** Prix en dollars par million de jetons : entrée, sortie, lecture du cache (Anthropic, décembre 2026). Écriture du cache = entrée × 1,25. */
const PRICES: [prefix: string, input: number, output: number, cacheRead: number][] = [
  ["claude-haiku-5-5", 0.1, 0.5, 0.01],
  ["claude-sonnet-5", 2, 10, 0.1],
  ["claude-opus-5-", 4, 20, 0.2],
];
/** Modèle inconnu (passerelle, nouveau modèle) : compté au prix fort, pour que le plafond protège toujours. */
const UNKNOWN: [number, number, number] = [10, 50, 1];

export function costMicros(model: string, u: LLMUsage) {
  const p = PRICES.find(([prefix]) => model.startsWith(prefix));
  let [input, output, cacheRead] = p ? [p[1], p[2], p[3]] : UNKNOWN;
  // Haiku 5.5 : tarif × 5 au-delà de 100 000 jetons d'entrée.
  if (model.startsWith("claude-haiku-5-5") && u.input + (u.cacheRead ?? 0) + (u.cacheWrite ?? 0) > 100_000) [input, output, cacheRead] = [input * 5, output * 5, cacheRead * 5];
  return Math.ceil(u.input * input + u.output * output + (u.cacheRead ?? 0) * cacheRead + (u.cacheWrite ?? 0) * input * 1.25);
}

export async function platformAiSpend() {
  const now = new Date();
  const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const [r] = await withSystem((tx) =>
    tx
      .select({ month: sql<string>`coalesce(sum(${aiUsage.costMicros}), 0)`, day: sql<string>`coalesce(sum(${aiUsage.costMicros}) filter (where ${gte(aiUsage.createdAt, day)}), 0)` })
      .from(aiUsage)
      .where(gte(aiUsage.createdAt, month)),
  );
  return { monthUsd: Number(r.month) / 1e6, dayUsd: Number(r.day) / 1e6, monthMax: envLimit("AI_BUDGET_MONTHLY_USD", 50), dayMax: envLimit("AI_BUDGET_DAILY_USD", 10) };
}

/** Refuse l'appel si l'entreprise a coupé l'IA, ou si sa formule ou le budget de la plateforme est épuisé. */
export async function assertAiBudget(companyId: string) {
  // Module « Assistant IA » désactivé : aucune donnée de l'entreprise ne part vers un fournisseur d'IA, tâches de fond et appels compris.
  const [c] = await withSystem((tx) => tx.select({ settings: companies.settings }).from(companies).where(eq(companies.id, companyId)));
  if (c?.settings.disabledModules?.includes("ai")) throw new AppError("L'assistant IA est désactivé dans les paramètres de l'entreprise", "forbidden");
  await assertQuota(companyId, "ai");
  const s = await platformAiSpend();
  if (s.monthUsd >= s.monthMax || s.dayUsd >= s.dayMax) {
    console.error(`[ai-budget] plafond atteint : jour ${s.dayUsd.toFixed(2)}/${s.dayMax} $, mois ${s.monthUsd.toFixed(2)}/${s.monthMax} $`);
    throw new AppError("L'IA est en pause : le plafond de dépense est atteint. Vos données et le reste de l'application fonctionnent normalement.", "limit");
  }
}

/** Enregistre la consommation d'un appel, tout de suite : un arrêt en cours de route reste compté. */
export async function recordAiUsage(companyId: string, userId: string | null, provider: LLMProvider, u: LLMUsage) {
  await withSystem((tx) => tx.insert(aiUsage).values({ companyId, userId, provider: provider.name, model: provider.model, tokensIn: u.input + (u.cacheWrite ?? 0), tokensOut: u.output, costMicros: costMicros(provider.model, u) }));
}
