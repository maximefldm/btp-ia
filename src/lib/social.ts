/** Publications sur les réseaux de l'entreprise : règles communes au serveur et aux écrans. */

export const NETWORKS = ["facebook", "instagram", "linkedin"] as const;
export type Network = (typeof NETWORKS)[number];
export const NETWORK_LABEL: Record<Network, string> = { facebook: "Facebook", instagram: "Instagram", linkedin: "LinkedIn" };
export const NETWORK_SITE: Record<Network, string> = { facebook: "https://www.facebook.com/", instagram: "https://www.instagram.com/", linkedin: "https://www.linkedin.com/feed/" };
export const TEXT_MAX: Record<Network, number> = { facebook: 5000, instagram: 2200, linkedin: 3000 };
/** Dix : la limite d'Instagram, la plus basse des trois. */
export const PHOTOS_MAX = 10;

export type TargetStatus = "waiting" | "sending" | "posting" | "published" | "todo" | "failed" | "check" | "skipped";
/** Il reste un geste à faire par une personne. */
export const NEEDS_PERSON: TargetStatus[] = ["todo", "failed", "check"];

export const SOCIAL_VIEWS = ["upcoming", "draft", "done"] as const;
export type SocialView = (typeof SOCIAL_VIEWS)[number];

/** Passage laissé à compléter dans un modèle de texte. */
const BLANK = /\[[^\]\n]{2,60}\]/;

/** Ce qui empêche de publier ce texte et ces photos sur ce réseau. */
export function socialProblems(n: Network, text: string, photos: number): string[] {
  const t = text.trim(), out: string[] = [];
  if (!t && !photos) out.push("Écrivez un texte ou ajoutez une photo");
  if (t.length > TEXT_MAX[n]) out.push(`${NETWORK_LABEL[n]} : ${TEXT_MAX[n].toLocaleString("fr-FR")} caractères au plus`);
  if (n === "instagram" && !photos) out.push("Instagram demande au moins une photo");
  if (n === "instagram" && (t.match(/#[\p{L}\p{N}_]+/gu)?.length ?? 0) > 30) out.push("Instagram : 30 mots-dièse au plus");
  const blank = t.match(BLANK);
  if (blank) out.push(`Complétez le passage ${blank[0]}`);
  return out;
}

/** Points de départ sans IA : rien d'affirmé, les faits sont à compléter. */
export const STARTERS: { label: string; text: string }[] = [
  { label: "Chantier terminé", text: "Chantier terminé à [ville] : [les travaux réalisés].\n\nMerci à nos clients pour leur confiance, et à toute l'équipe pour son travail.\n\nVous avez un projet ? Écrivez-nous, on en parle." },
  { label: "Avant et après", text: "Avant, après.\n\nÀ [ville], on a repris [la pièce ou l'ouvrage] de A à Z. Faites défiler les photos pour voir la différence." },
  { label: "En cours", text: "Sur le chantier cette semaine : [ce que fait l'équipe], à [ville].\n\nOn vous montre le résultat bientôt." },
  { label: "On recrute", text: "On recrute !\n\nNous cherchons [le poste] à [ville]. [Type de contrat et date de début].\n\nEnvoyez-nous un message, ou parlez-en à quelqu'un que ça peut intéresser." },
];
