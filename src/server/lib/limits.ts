import "server-only";
import { NextResponse } from "next/server";
import { rateLimit } from "./rate-limit";
import { isTestCompany } from "./testers";

const DAY = 24 * 60 * 60_000;

/** Adresse du visiteur. Sur Vercel, x-forwarded-for est réécrit par la plateforme et ne peut pas être falsifié. */
export const clientIp = (h: Headers) => h.get("x-forwarded-for")?.split(",")[0].trim() || "local";

/** Réponse 429 si la limite est dépassée, sinon null. */
export async function tooMany(key: string, max: number, windowMs = 60_000) {
  if (await rateLimit(key, max, windowMs)) return null;
  return NextResponse.json({ error: "Trop de demandes, patientez un peu" }, { status: 429, headers: { "Retry-After": String(Math.ceil(windowMs / 1000)) } });
}

/** Plafonds d'envoi et d'appels par entreprise sur 24 h : arrêt net, même si une automatisation s'emballe. */
const DAILY = { sms: ["SMS_DAILY_LIMIT", 100], whatsapp: ["WHATSAPP_DAILY_LIMIT", 300], email: ["EMAIL_DAILY_LIMIT", 300], call: ["CALL_DAILY_LIMIT", 60], image: ["IMAGE_DAILY_LIMIT", 30] } as const;
export type DailyKind = keyof typeof DAILY;

export function envLimit(name: string, fallback: number) {
  const n = Number(process.env[name]);
  return process.env[name] && Number.isFinite(n) && n >= 0 ? n : fallback;
}

/** Messages WhatsApp compris par entreprise et par mois (reçus et envoyés) quand la formule ne dit rien : BTP IA paie la facture. */
export const whatsappDefault = () => envLimit("WHATSAPP_MONTHLY_LIMIT", 3000);

/** Minutes de voix naturelle comprises par entreprise et par mois quand la formule ne dit rien. Au-delà, l'assistant prend la voix du téléphone. */
export const voiceDefault = () => envLimit("VOICE_MONTHLY_MINUTES", 200);

/** Consomme une unité du plafond du jour. false = plafond atteint, ne pas envoyer. */
export async function takeDaily(kind: DailyKind, companyId: string) {
  // Compte de testeur : rien ne sort de l'application, sauf les images demandées à l'IA.
  if (kind !== "image" && (await isTestCompany(companyId))) return false;
  const [env, fallback] = DAILY[kind];
  return rateLimit(`daily:${kind}:${companyId}`, envLimit(env, fallback), DAY);
}

/** Adresse et appareil du visiteur, gardés comme preuve d'une signature. */
export const visitorOf = (h: Headers) => ({ ip: h.get("x-forwarded-for")?.split(",")[0].trim() || h.get("x-real-ip"), userAgent: h.get("user-agent") });
