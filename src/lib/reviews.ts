/** Avis Google : règles et textes communs au serveur et aux écrans. */

export const REVIEW_VIEWS = ["new", "answered", "dismissed"] as const;
export type ReviewView = (typeof REVIEW_VIEWS)[number];
export const REPLY_MAX = 1500;

export const starsText = (n: number) => `${n} étoile${n > 1 ? "s" : ""}`;

/** Point de départ sans IA : poli, sans rien affirmer, à compléter par une personne. */
export function starterReply(rating: number, signature: string) {
  const text = rating >= 4
    ? "Bonjour,\n\nMerci beaucoup pour votre avis et pour votre confiance. Toute l'équipe est ravie que vous soyez satisfait."
    : "Bonjour,\n\nMerci d'avoir pris le temps de nous écrire. Nous regrettons que votre expérience n'ait pas été à la hauteur de vos attentes et nous aimerions en parler avec vous. Contactez-nous directement, nous regarderons ensemble ce que nous pouvons faire.";
  return `${text}\n\n${signature}`;
}

/** Sujets où une réponse publique engage l'entreprise : une personne relit toujours, quel que soit le réglage. */
const DELICATE = /avocat|tribunal|justice|plainte|huissier|procès|proces\b|litige|assurance|décennale|decennale|arnaqu|escro|vol[ée]?\b|malfaçon|malfacon|danger|bless|accident|effondr|incendi|amiante|rembours|au noir|racis|insult|harcel|menac|dgccrf|signal ?conso|fraude|lawyer|scam|lawsuit/i;
export const delicateReview = (comment: string | null) => !!comment && DELICATE.test(comment);

/** Ce qu'une réponse publiée seule ne doit jamais contenir, sauf si l'entreprise l'a écrit dans ses consignes. */
export function riskyReply(text: string, allowed: string) {
  const found = [...text.matchAll(/https?:\/\/\S+|www\.\S+|\S+@\S+|(?:\+?\d[\s.-]?){9,}|\d+(?:[.,]\d+)?\s?(?:€|euros?|%)/gi)].map((m) => m[0].trim());
  const flat = (s: string) => s.replace(/[\s.-]/g, "").toLowerCase();
  if (found.some((f) => !flat(allowed).includes(flat(f)))) return "La réponse contient un lien, un numéro, une adresse ou un montant";
  if (/[[\]{}<>]/.test(text)) return "La réponse contient un passage à compléter";
  return null;
}
