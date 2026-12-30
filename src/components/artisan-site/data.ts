/** Contenu d'un site d'artisan. Rempli à partir de l'application, relu puis publié par l'artisan. */
export type Part = "toit" | "charpente" | "murs" | "fenetres" | "eau" | "electricite" | "jardin";
/** `small` : version légère de la même photo, pour les téléphones. */
export type Picture = { src: string; small?: string; alt: string };
export type SiteData = {
  name: string; trade: string; city: string; area: string; phone: string; email: string; address?: string;
  /** Couleur de l'entreprise : boutons et repères. */
  brand: string;
  headline: string; intro: string; hero: Picture;
  /** Années d'expérience et façon de travailler, déclarées par l'artisan. */
  years?: number;
  quality: { title: string; text: string }[];
  /** Réactivité et disponibilité, déclarées par l'artisan. */
  reply?: string; hours?: string; emergency?: string; freeQuote?: boolean;
  services: { title: string; text: string; picture: Picture }[];
  /** Dit d'où viennent les photos quand ce ne sont pas celles de l'entreprise. */
  pictureNote?: string;
  /** Travaux proposés dans la demande de devis. */
  jobs: Part[];
  works: { title: string; note: string; image: string; before?: string }[];
  worksNote?: string;
  reviews: { author: string; text: string; stars: number; date?: string }[];
  /** D'où viennent les avis et dans quel ordre (Code de la consommation, D111-17). */
  reviewNote?: string;
  /** L'entreprise ouvre l'espace client à ses clients. */
  follow?: boolean;
  /** Adresse où payer une facture, si l'entreprise encaisse en ligne. */
  payUrl?: string;
  facts: { label: string; value: string }[];
  legal: string[];
};
export const JOBS: Record<Part, string> = { toit: "Toiture", charpente: "Charpente", murs: "Murs et façade", fenetres: "Fenêtres et portes", eau: "Plomberie et chauffage", electricite: "Électricité", jardin: "Jardin et terrasse" };

/** Photos d'illustration fournies (Pexels, voir public/3d/LICENCES.md). L'artisan peut les remplacer par les siennes. */
export const STOCK = {
  plomberie: "Raccord de plomberie serré à la main", fuite: "Réparation sous un évier", "salle-de-bains": "Salle de bains avec douche et meuble en bois", chauffage: "Salle de bains avec radiateur", robinetterie: "Évier et robinet de cuisine", douche: "Douche avec paroi en verre",
  toit: "Toit en tuiles avec fenêtres de toit", tuiles: "Tuiles en terre cuite", "reparation-toit": "Couvreur au travail sur un toit", charpente: "Charpentier assis sur une charpente", charpentiers: "Pose d'une charpente", cheminee: "Cheminée en brique sur un toit", gouttiere: "Couvreur au bord d'un toit",
  electricien: "Contrôle d'une installation électrique", tableau: "Travail sur un tableau électrique", prises: "Pose de prises", borne: "Voiture en charge devant une maison", solaire: "Pose de panneaux solaires",
  "chantier-bois": "Construction d'une maison en bois", briques: "Pose de briques à la main", extension: "Extension avec terrasse en bois", cuisine: "Cuisine en bois clair", "cuisine-chene": "Cuisine en chêne", maison: "Maison avec véranda et jardin",
  fenetre: "Pose d'une fenêtre", menuisier: "Artisan qui pose une fenêtre", portes: "Fenêtre et portes en cours de pose", peintre: "Peintre qui prépare un mur", peinture: "Peinture d'un mur au rouleau", facade: "Enduit à la truelle", terrasse: "Terrasse en bois dans un jardin", jardin: "Pelouse et haie le long d'une maison",
} as const;
export type StockKey = keyof typeof STOCK;
export const isStock = (k: string): k is StockKey => Object.hasOwn(STOCK, k);
export const stock = (k: StockKey, base = "/site-artisan/"): Picture => ({ src: `${base}${k}.webp`, small: `${base}${k}-p.webp`, alt: STOCK[k] });

/** Texte noir ou blanc selon la couleur choisie, pour rester lisible (WCAG). */
export function inkOn(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return 1.05 / (l + 0.05) >= (l + 0.05) / 0.0562 ? "#ffffff" : "#14130f";
}
