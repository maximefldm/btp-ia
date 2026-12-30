import "server-only";
import { and, eq, gte, sql } from "drizzle-orm";
import { withSystem } from "../db";
import { aiUsage, companies, plans } from "../db/schema";
import type { Ctx } from "../permissions";
import { AppError } from "../lib/errors";
import { envLimit, voiceDefault } from "../lib/limits";
import { assertAiBudget } from "./budget";

/**
 * Voix naturelle de l'assistant (ElevenLabs). Claude réfléchit et répond, ce service ne fait que lire sa réponse.
 * Sans ELEVENLABS_API_KEY, ou une fois les minutes de la formule passées, le téléphone lit avec sa propre voix.
 */
export const voiceConfigured = () => !!process.env.ELEVENLABS_API_KEY;
export const elevenUrl = () => process.env.ELEVENLABS_API_URL || "https://api.elevenlabs.io/v1";
/** « Lucie », voix française de la bibliothèque ElevenLabs. */
const VOICE = () => process.env.ELEVENLABS_VOICE_ID || "YxrwjAKoUKULGd0g8K9Y";
const MODEL = () => process.env.ELEVENLABS_TTS_MODEL || "eleven_v4_turbo";
/** Modèle de secours : toutes les voix de la bibliothèque ne sont pas prêtes pour le plus récent. */
const FALLBACK = "eleven_flash_v2_5";
/** Débit moyen d'une voix française, pour compter les minutes sans décoder le son. */
const CHARS_PER_SECOND = 15;
export const SPEAK_MAX = 1200;

export async function voiceUsage(companyId: string) {
  const now = new Date();
  const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  return withSystem(async (tx) => {
    const [c] = await tx.select({ max: plans.maxVoiceMinutes }).from(companies).leftJoin(plans, eq(plans.id, companies.planId)).where(eq(companies.id, companyId));
    const [u] = await tx.select({ s: sql<number>`coalesce(sum(${aiUsage.voiceSeconds}), 0)::int` }).from(aiUsage).where(and(eq(aiUsage.companyId, companyId), gte(aiUsage.createdAt, month)));
    return { usedMinutes: Math.floor(u.s / 60), left: (c?.max ?? voiceDefault()) * 60 - u.s, maxMinutes: c?.max ?? voiceDefault() };
  });
}

/** Son MP3 d'une phrase, au fil de l'eau. Une erreur ici n'arrête jamais la conversation : l'appareil lit lui-même la phrase. */
export async function speak(ctx: Ctx, text: string): Promise<ReadableStream<Uint8Array>> {
  if (ctx.aiConsent === "no") throw new AppError("Vous avez refusé l'envoi de vos données à l'IA", "forbidden");
  if (!voiceConfigured()) throw new AppError("La voix naturelle n'est pas activée", "invalid");
  if ((await voiceUsage(ctx.companyId)).left <= 0) throw new AppError("Les minutes de voix naturelle du mois sont passées", "limit");
  await assertAiBudget(ctx.companyId);
  const call = (model: string) =>
    fetch(`${elevenUrl()}/text-to-speech/${encodeURIComponent(VOICE())}/stream?output_format=mp3_44100_64`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "xi-api-key": process.env.ELEVENLABS_API_KEY! },
      body: JSON.stringify({ text, model_id: model, language_code: "fr" }),
      signal: AbortSignal.timeout(20_000),
    }).catch(() => null);
  let model = MODEL(), res = await call(model);
  if (res && (res.status === 400 || res.status === 422) && model !== FALLBACK) res = await call((model = FALLBACK));
  if (!res?.ok || !res.body) {
    console.error("[voix]", res ? `${res.status} ${(await res.text()).slice(0, 300)}` : "pas de réponse");
    throw new AppError("La voix naturelle ne répond pas", "invalid");
  }
  // Facturé dès que la réponse part, même si la personne coupe la parole.
  await withSystem((tx) => tx.insert(aiUsage).values({ companyId: ctx.companyId, userId: ctx.userId, provider: "elevenlabs", model, voiceSeconds: Math.max(1, Math.round(text.length / CHARS_PER_SECOND)), costMicros: Math.ceil(text.length * envLimit("VOICE_PRICE_USD_PER_1K", 0.04) * 1000) }));
  return res.body;
}
