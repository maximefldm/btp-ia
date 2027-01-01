import "server-only";
import { anthropicProvider } from "./anthropic";
import { openAICompatibleProvider } from "./openai-compatible";
import type { LLMProvider } from "./types";

/**
 * Niveaux de modèle (décision D-011) :
 * - fast : tâches simples et fréquentes (tri des messages, relances, pointages) → Claude Haiku 5.5 ;
 * - standard : la plupart des demandes de l'assistant et des agents → Claude Sonnet 5.5 ;
 * - deep : raisonnement difficile (devis depuis un plan ou une photo, réorganisation, analyses) → Claude Opus 5.5.
 * Chaque niveau se règle par AI_MODEL_FAST / AI_MODEL_STANDARD / AI_MODEL_DEEP ; AI_MODEL force un modèle unique.
 */
export type Tier = "fast" | "standard" | "deep";
export const TIERS: Tier[] = ["fast", "standard", "deep"];

const DEFAULT_MODELS: Record<Tier, string> = { fast: "claude-haiku-5-5", standard: "claude-sonnet-5-5", deep: "claude-opus-5-5" };
// Effort de réflexion par niveau : peu pour le tri, moyen pour le travail courant avec outils, élevé pour le difficile.
const EFFORT: Record<Tier, "low" | "medium" | "high"> = { fast: "low", standard: "medium", deep: "high" };
const ENV: Record<Tier, string> = { fast: "AI_MODEL_FAST", standard: "AI_MODEL_STANDARD", deep: "AI_MODEL_DEEP" };

export function modelFor(tier: Tier) {
  return process.env.AI_MODEL || process.env[ENV[tier]] || DEFAULT_MODELS[tier];
}

/** Sélection du fournisseur IA, interchangeable sans toucher au reste de l'application. */
export function getProvider(tier: Tier = "standard"): LLMProvider | null {
  const p = process.env.AI_PROVIDER ?? "anthropic";
  if (p === "openai-compatible") return process.env.OPENAI_COMPAT_BASE_URL ? openAICompatibleProvider() : null;
  // Sans clé explicite, le SDK peut aussi utiliser un profil `ant auth login` ; en production une clé est requise.
  if (!process.env.ANTHROPIC_API_KEY && process.env.NODE_ENV === "production") return null;
  return anthropicProvider({ model: modelFor(tier), effort: EFFORT[tier] });
}

/**
 * Route optionnelle des tâches simples vers une passerelle compatible OpenAI (OmniRoute auto-hébergé) :
 * AI_FAST_ROUTE=openai-compatible + OPENAI_COMPAT_BASE_URL / OPENAI_COMPAT_MODEL / OPENAI_COMPAT_API_KEY.
 * Utilisée seulement pour le niveau « fast » et seulement en lecture : dès qu'une écriture est demandée
 * ou que la passerelle échoue, la tâche est refaite sur Claude (voir runTiered).
 * Ne configurer la passerelle qu'avec des fournisseurs et des clés utilisés dans le respect de leurs conditions
 * (pas de rotation de comptes ni de contournement de quotas).
 */
export function fastRouteProvider(): LLMProvider | null {
  if (process.env.AI_FAST_ROUTE !== "openai-compatible" || !process.env.OPENAI_COMPAT_BASE_URL || !process.env.OPENAI_COMPAT_MODEL) return null;
  if ((process.env.AI_PROVIDER ?? "anthropic") !== "anthropic") return null; // déjà tout sur la passerelle
  return openAICompatibleProvider();
}

/** Configuration explicite (clé ou passerelle) : requise pour les agents d'arrière-plan, qui tournent sans surveillance. */
export function aiConfigured() {
  return process.env.AI_PROVIDER === "openai-compatible" ? !!process.env.OPENAI_COMPAT_BASE_URL : !!process.env.ANTHROPIC_API_KEY;
}
export type { LLMProvider } from "./types";
