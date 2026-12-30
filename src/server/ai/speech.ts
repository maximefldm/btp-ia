import "server-only";
import { and, eq, inArray, notInArray } from "drizzle-orm";
import { withSystem } from "../db";
import { aiUsage, memberships, sites, users } from "../db/schema";
import { can, accessibleSiteIds, siteFilter, type Ctx } from "../permissions";
import { AppError } from "../lib/errors";
import { envLimit } from "../lib/limits";
import { read } from "../services/_base";
import { assertAiBudget } from "./budget";
import { elevenUrl, voiceConfigured } from "./voice";

/**
 * Transcription de la voix. Mistral Voxtral si sa clé est là : entreprise française, serveur européen, la voix ne sort pas
 * de l'UE et de l'AELE. Sinon ElevenLabs (États-Unis), avec la même clé que la voix naturelle. Sans aucune clé, rien n'est
 * envoyé : le navigateur fait la dictée lui-même. L'enregistrement n'est jamais conservé ici.
 */
const mistral = () => !!process.env.MISTRAL_API_KEY;
const MODEL = () => (mistral() ? process.env.SPEECH_MODEL || "voxtral-small-transcribe-latest" : process.env.ELEVENLABS_STT_MODEL || "scribe_v3");
export const speechConfigured = () => mistral() || voiceConfigured();
/** 2 minutes en WAV 16 kHz mono, sous la limite d'envoi de l'hébergeur (4,5 Mo). */
export const MAX_AUDIO_BYTES = 4_000_000;

/** Panne passagère : réessayer plus tard a un sens. */
export class SpeechDown extends AppError {}
export class SpeechSilent extends AppError {}

/** Noms propres de l'entreprise, que la transcription écorche le plus : équipe et chantiers visibles par la personne. */
async function vocabulary(ctx: Ctx) {
  const names = await read(ctx, async (tx) => {
    const people = await tx.select({ n: users.name }).from(memberships).innerJoin(users, eq(users.id, memberships.userId)).where(and(eq(memberships.companyId, ctx.companyId), eq(memberships.status, "active"), inArray(memberships.role, ["owner", "admin", "office", "site_manager", "worker"]))).limit(40);
    const places = can(ctx, "sites.read") ? await tx.select({ n: sites.name }).from(sites).where(and(siteFilter(sites.id, await accessibleSiteIds(tx, ctx, "sites.read")), notInArray(sites.status, ["completed", "archived"]))).limit(40) : [];
    return [...people, ...places].map((r) => r.n);
  });
  return [...new Set(names.flatMap((n) => n.split(/[^\p{L}\d'’-]+/u)).filter((w) => w.length > 2 && /^\p{Lu}/u.test(w)))].slice(0, 100);
}

async function send(audio: File, words: string[]) {
  const fd = new FormData();
  const signal = AbortSignal.timeout(30_000);
  if (mistral()) {
    fd.set("model", MODEL());
    fd.set("language", "fr");
    for (const w of words) fd.append("context_bias", w);
    fd.set("file", audio, audio.name || "voix.wav");
    return fetch(`${process.env.SPEECH_API_URL || "https://api.eu.mistral.ai/v1"}/audio/transcriptions`, { method: "POST", headers: { Authorization: `Bearer ${process.env.MISTRAL_API_KEY}` }, body: fd, signal });
  }
  fd.set("model_id", MODEL());
  fd.set("language_code", "fr");
  fd.set("tag_audio_events", "false");
  for (const w of words) fd.append("keyterms", w);
  fd.set("file", audio, audio.name || "voix.wav");
  return fetch(`${elevenUrl()}/speech-to-text`, { method: "POST", headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY! }, body: fd, signal });
}

export async function transcribe(ctx: Ctx, audio: File): Promise<string> {
  if (ctx.aiConsent === "no") throw new AppError("Vous avez refusé l'envoi de vos données à l'IA : la voix n'est pas transcrite.", "forbidden");
  if (!speechConfigured()) throw new AppError("La transcription n'est pas encore activée", "invalid");
  return transcribeFor(ctx.companyId, ctx.userId, audio, await vocabulary(ctx));
}

/** Même chose hors session : message vocal d'un client. `seconds` : durée connue, quand le son est compressé. */
export async function transcribeFor(companyId: string, userId: string | null, audio: File, words: string[] = [], seconds?: number): Promise<string> {
  if (!audio.size) throw new AppError("Enregistrement vide", "invalid");
  if (audio.size > MAX_AUDIO_BYTES) throw new AppError("Enregistrement trop long : deux minutes au maximum", "limit");
  await assertAiBudget(companyId);
  const res = await send(audio, words).catch(() => null);
  if (!res) throw new SpeechDown("La transcription ne répond pas : réessayez");
  if (!res.ok) {
    console.error("[speech]", res.status, (await res.text()).slice(0, 300));
    // Service saturé ou en panne : l'enregistrement en attente sur le téléphone repartira. Autre refus : il ne passera jamais.
    if (res.status === 429 || res.status >= 500) throw new SpeechDown("La transcription a échoué : réessayez");
    throw new AppError("La transcription a échoué : réessayez", "invalid");
  }
  const out = (await res.json()) as { text?: string; usage?: { prompt_audio_seconds?: number }; audio_duration_secs?: number };
  const length = out.usage?.prompt_audio_seconds ?? out.audio_duration_secs ?? seconds ?? audio.size / 32_000;
  await withSystem((tx) => tx.insert(aiUsage).values({ companyId, userId, provider: mistral() ? "mistral" : "elevenlabs", model: MODEL(), costMicros: Math.ceil((length / 60) * envLimit("SPEECH_PRICE_USD", 0.0044) * 1e6) }));
  const text = out.text?.trim();
  if (!text) throw new SpeechSilent("Je n'ai rien entendu : rapprochez le téléphone et réessayez");
  return text.slice(0, 4000);
}
