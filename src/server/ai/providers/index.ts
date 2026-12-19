import "server-only";
import { anthropicProvider } from "./anthropic";
import { openAICompatibleProvider } from "./openai-compatible";
import type { LLMProvider } from "./types";

/** Sélection du fournisseur IA, interchangeable sans toucher au reste de l'application. */
export function getProvider(): LLMProvider | null {
  const p = process.env.AI_PROVIDER ?? "anthropic";
  if (p === "openai-compatible") return process.env.OPENAI_COMPAT_BASE_URL ? openAICompatibleProvider() : null;
  // Sans clé explicite, le SDK peut aussi utiliser un profil `ant auth login` ; en production une clé est requise.
  if (!process.env.ANTHROPIC_API_KEY && process.env.NODE_ENV === "production") return null;
  return anthropicProvider();
}
/** Configuration explicite (clé ou passerelle) : requise pour les agents d'arrière-plan, qui tournent sans surveillance. */
export function aiConfigured() {
  return process.env.AI_PROVIDER === "openai-compatible" ? !!process.env.OPENAI_COMPAT_BASE_URL : !!process.env.ANTHROPIC_API_KEY;
}
export type { LLMProvider } from "./types";
