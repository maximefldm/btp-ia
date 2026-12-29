/** Inscription guidée : métiers proposés, tailles d'équipe, et ce qui se comprend d'une réponse écrite ou dictée. */
export const SIGNUP_TRADES = ["Maçonnerie", "Électricité", "Plomberie", "Chauffage et climatisation", "Peinture", "Carrelage et sols", "Plâtrerie", "Menuiserie", "Charpente", "Couverture", "Isolation et façade", "Terrassement", "Rénovation générale"];
export const TEAM_SIZES = ["Juste moi", "2 à 5", "6 à 10", "11 à 50", "Plus de 50"] as const;

export interface FoundCompany { name: string; siret: string; address: string; city: string; naf: string }

/** Code d'activité de l'Insee vers le métier proposé d'office. La personne peut toujours corriger. */
const NAF: [string, string][] = [
  ["43.21", "Électricité"], ["43.22A", "Plomberie"], ["43.22B", "Chauffage et climatisation"], ["43.29A", "Isolation et façade"], ["43.31", "Plâtrerie"], ["43.32", "Menuiserie"], ["43.33", "Carrelage et sols"], ["43.34", "Peinture"],
  ["43.91A", "Charpente"], ["43.91B", "Couverture"], ["43.99C", "Maçonnerie"], ["43.12", "Terrassement"], ["41.20", "Rénovation générale"],
];
export const tradeOfNaf = (naf: string) => NAF.find(([k]) => naf.startsWith(k))?.[1] ?? null;

/** « je m'appelle paul martin. » donne « Paul Martin ». Un nom déjà en majuscules et minuscules n'est pas touché. */
export function cleanName(raw: string) {
  const s = raw.trim().replace(/\s+/g, " ").replace(/^(?:bonjour[ ,]*)?(?:moi[ ,]+)?(?:je m['’]appelle|je suis|mon nom est|c['’]est)\s+/i, "").replace(/[.!]+$/, "");
  return s === s.toLowerCase() || s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase()) : s;
}
export const cleanCompany = (raw: string) => raw.trim().replace(/\s+/g, " ").replace(/^(?:mon entreprise|elle|ma société|ma boîte)\s+(?:s['’]appelle|c['’]est)\s+/i, "").replace(/[.!]+$/, "");
export const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s.trim());
