/** Inscription guidée : métiers proposés, tailles d'équipe, et ce qui se comprend d'une réponse écrite ou dictée. */
export const SIGNUP_TRADES = ["Maçonnerie", "Électricité", "Plomberie", "Chauffage et climatisation", "Peinture", "Carrelage et sols", "Plâtrerie", "Menuiserie", "Charpente", "Couverture", "Isolation et façade", "Terrassement", "Rénovation générale"];
export const TEAM_SIZES = ["Juste moi", "2 à 5 personnes", "6 à 10 personnes", "11 à 50 personnes", "Plus de 50 personnes"] as const;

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

/** Compte créé, l'assistant cerne l'entreprise : un appui par question, chaque réponse enregistrée tout de suite. */
export const PROFILE = [
  { key: "clients", title: "Pour qui travaillez-vous\u00a0?", short: "clients", many: true, options: ["Particuliers", "Entreprises", "Architectes et promoteurs", "Syndics et bailleurs", "Mairies et public"] },
  { key: "sites", title: "Combien de chantiers menez-vous en même temps\u00a0?", short: "chantiers en même temps", options: ["1 ou 2", "3 à 5", "6 à 10", "Plus de 10"] },
  { key: "zone", title: "Jusqu'où vous déplacez-vous\u00a0?", short: "zone", options: ["Ma ville et autour", "Mon département", "Ma région", "Toute la France"] },
  { key: "subs", title: "Travaillez-vous avec des sous-traitants\u00a0?", short: "sous-traitants", options: ["Jamais", "De temps en temps", "Souvent"] },
  { key: "quoting", title: "Comment faites-vous vos devis aujourd'hui\u00a0?", short: "devis faits aujourd'hui", options: ["Sur papier", "Avec Excel ou Word", "Avec un logiciel", "Quelqu'un les fait pour moi"] },
  { key: "pain", title: "Qu'est-ce qui vous prend le plus de temps\u00a0?", short: "ce qui prend le plus de temps", many: true, options: ["Les devis", "Me faire payer", "Le planning", "Le téléphone et les messages", "Les commandes", "Les papiers", "Trouver des clients"] },
] as const;
export type ProfileKey = (typeof PROFILE)[number]["key"];
/** Liste vide : question passée. Absente : pas encore posée. */
export type Profile = Partial<Record<ProfileKey, string[]>>;
/** Ne garde que les réponses proposées : ces textes sont relus par l'assistant. */
export function readProfile(raw: unknown): Profile {
  const r = (raw ?? {}) as Record<string, unknown>;
  return Object.fromEntries(PROFILE.flatMap((q) => (Array.isArray(r[q.key]) ? [[q.key, (r[q.key] as unknown[]).filter((v): v is string => (q.options as readonly unknown[]).includes(v)).slice(0, "many" in q ? 10 : 1)]] : [])));
}
export const profileLines = (p: Profile) => PROFILE.flatMap((q) => (p[q.key]?.length ? [`${q.short} : ${p[q.key]!.join(", ").toLowerCase()}`] : []));
