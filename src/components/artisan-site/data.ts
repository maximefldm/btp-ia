import type { Part, PoseKey } from "./steps";

/** Contenu d'un site d'artisan. Rempli à partir de l'application, relu puis publié par l'artisan. */
export type SiteStep = { pose: PoseKey; title: string; text: string };
export type SiteData = {
  name: string; trade: string; city: string; area: string; phone: string; email: string; address?: string;
  /** Couleur de l'entreprise : fond du site, porte et volets de la maison. */
  brand: string;
  headline: string; intro: string;
  steps: SiteStep[];
  /** Travaux proposés dans la demande de devis. */
  jobs: Part[];
  works: { title: string; note: string; image: string; before?: string }[];
  reviews: { author: string; text: string; stars: number; date?: string }[];
  rating?: { value: number; count: number; url?: string };
  /** D'où viennent les avis et dans quel ordre (Code de la consommation, D111-17). */
  reviewNote?: string;
  /** L'entreprise ouvre l'espace client à ses clients. */
  follow?: boolean;
  /** Adresse où payer une facture, si l'entreprise encaisse en ligne. */
  payUrl?: string;
  /** Dossier des photos du décor, si ce n'est pas celui du site. */
  assets?: string;
  facts: { label: string; value: string }[];
  legal: string[];
};
export const JOBS: Record<Part, { label: string; pose: PoseKey }> = {
  toit: { label: "Toiture", pose: "devis" },
  charpente: { label: "Charpente", pose: "charpente" },
  murs: { label: "Murs et façade", pose: "devis" },
  fenetres: { label: "Fenêtres et portes", pose: "devis" },
  eau: { label: "Plomberie et chauffage", pose: "eau" },
  electricite: { label: "Électricité", pose: "electricite" },
  jardin: { label: "Jardin et terrasse", pose: "exterieur" },
};
/** Texte noir ou blanc selon la couleur choisie, pour rester lisible (WCAG). */
export function inkOn(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return 1.05 / (l + 0.05) >= (l + 0.05) / 0.0562 ? "#ffffff" : "#14130f";
}
