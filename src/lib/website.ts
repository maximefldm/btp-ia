import type { Part, StockKey } from "@/components/artisan-site/data";

/** Option « site web » : prix payé une seule fois (choix de FLORENCE, 29/12/2026). */
export const WEBSITE_PRICE_HT = 59_000;
export const WEBSITE_SALE = "website" as const;

/** `photo` : une photo fournie (clé de STOCK) ou une photo de l'entreprise (id du document). */
export interface WebsiteService { photo: string; title: string; text: string }
export interface WebsiteQuality { title: string; text: string }
export interface WebsitePhoto { id: string; beforeId?: string | null; title: string; note?: string | null }
export interface WebsiteContent {
  brand: string;
  headline: string;
  intro: string;
  city: string;
  area: string;
  phone: string;
  email: string;
  /** Grande photo d'accueil, même règle que les services. */
  hero: string;
  services: WebsiteService[];
  /** Première année dans le métier, donnée par l'artisan : le site compte les années tout seul. */
  since?: number | null;
  /** Façon de travailler, choisie ou écrite par l'artisan. Jamais remplie à sa place. */
  quality?: WebsiteQuality[];
  /** Réactivité et disponibilité : seulement ce que l'artisan déclare. */
  reply?: Reply | null;
  hours?: string | null;
  emergency?: Emergency | null;
  freeQuote?: boolean;
  jobs: Part[];
  photos: WebsitePhoto[];
  /** L'entreprise a l'accord des clients dont on montre le logement. */
  photosAllowed: boolean;
  /** Section « suivi du chantier » : seulement si l'entreprise ouvre vraiment l'espace client. */
  follow: boolean;
  /** Avis de la fiche Google reliée, les plus récents, bons ou mauvais. */
  reviews: boolean;
  /** Responsable de la publication et médiateur de la consommation, mentions obligatoires. */
  publisher: string;
  mediator?: string | null;
  wantedDomain?: string | null;
}

/** Engagements proposés dans l'éditeur : l'artisan ajoute ceux qui sont vrais chez lui. */
export const QUALITY: WebsiteQuality[] = [
  { title: "Chantier propre", text: "Sols et meubles protégés, nettoyage avant de partir." },
  { title: "Devis détaillé", text: "Fournitures et main-d'œuvre écrites avant de commencer." },
  { title: "Un seul interlocuteur", text: "La même personne vous suit du devis à la fin des travaux." },
  { title: "Finitions vérifiées avec vous", text: "Nous faisons le tour du chantier ensemble à la fin." },
  { title: "Photos à chaque étape", text: "Vous voyez aussi ce qui sera caché derrière un mur." },
  { title: "Dates annoncées", text: "Vous connaissez le jour du début et la durée des travaux." },
];
export const REPLIES = { heure: "dans l'heure", jour: "le jour même", "24h": "sous 24 h", "48h": "sous 48 h" } as const;
export const EMERGENCIES = { soir: "le soir et le week-end", semaine: "7 jours sur 7", toujours: "24 h sur 24, 7 jours sur 7" } as const;
export type Reply = keyof typeof REPLIES;
export type Emergency = keyof typeof EMERGENCIES;
export const REPLY_KEYS = Object.keys(REPLIES) as [Reply, ...Reply[]];
export const EMERGENCY_KEYS = Object.keys(EMERGENCIES) as [Emergency, ...Emergency[]];
export const QUALITY_MAX = 4;
export const yearsSince = (since?: number | null) => (since ? Math.max(0, new Date().getFullYear() - since) : 0);

export const PARTS = ["toit", "charpente", "murs", "fenetres", "eau", "electricite", "jardin"] as const satisfies readonly Part[];

type Starter = { match: RegExp; brand: string; headline: string; intro: string; hero: StockKey; services: (WebsiteService & { photo: StockKey })[]; jobs: Part[] };
/**
 * Point de départ par métier : le métier, la ville, les travaux. Ces textes ne promettent rien que l'entreprise
 * n'ait écrit elle-même : ni délai, ni prix, ni label, ni « le meilleur ». Elle les relit avant de publier.
 */
const STARTERS: Starter[] = [
  { match: /couvr|toit|charp|zing|ardois/i, brand: "#a63a1e", headline: "Votre couvreur", intro: "Toiture, charpente et zinguerie", hero: "toit", jobs: ["toit", "charpente"], services: [
    { photo: "tuiles", title: "Toiture neuve", text: "Dépose de l'ancien toit et pose de tuiles ou d'ardoises." },
    { photo: "reparation-toit", title: "Réparation de fuites", text: "Recherche de la fuite et remplacement des tuiles ou ardoises cassées." },
    { photo: "charpente", title: "Charpente", text: "Pose, réparation et renforcement de charpente." },
    { photo: "cheminee", title: "Cheminée et zinguerie", text: "Gouttières, raccords de cheminée et étanchéité." }] },
  { match: /plomb|chauff|clim|sanit/i, brand: "#0b5cad", headline: "Votre plombier", intro: "Dépannage, salle de bains et chauffage", hero: "plomberie", jobs: ["eau"], services: [
    { photo: "fuite", title: "Dépannage et fuites", text: "Fuite d'eau, évier bouché, chasse d'eau, chauffe-eau en panne." },
    { photo: "salle-de-bains", title: "Salle de bains", text: "Douche, baignoire, lavabo et meubles, de la dépose à la pose." },
    { photo: "chauffage", title: "Chauffage", text: "Pose et remplacement de radiateurs et de chaudières." },
    { photo: "robinetterie", title: "Cuisine et robinetterie", text: "Raccordement d'évier, de lave-vaisselle et de robinets." }] },
  { match: /[ée]lec|solaire|photovolt|domot/i, brand: "#f2b01e", headline: "Votre électricien", intro: "Dépannage, installation et mise aux normes", hero: "electricien", jobs: ["electricite"], services: [
    { photo: "tableau", title: "Tableau électrique", text: "Remplacement et mise aux normes du tableau." },
    { photo: "prises", title: "Prises et éclairage", text: "Ajout de prises, d'interrupteurs et de points lumineux." }] },
  { match: /menuis|fen[êe]tre|vitr|serrur/i, brand: "#3c4a2f", headline: "Votre menuisier", intro: "Fenêtres, portes et menuiserie", hero: "menuisier", jobs: ["fenetres"], services: [
    { photo: "fenetre", title: "Fenêtres", text: "Prise de mesures, dépose des anciennes fenêtres et pose des neuves." },
    { photo: "portes", title: "Portes", text: "Portes d'entrée et portes intérieures." }] },
  { match: /paysag|jardin|terrass|piscine|cl[ôo]ture/i, brand: "#1f6b3f", headline: "Votre paysagiste", intro: "Jardins, terrasses et allées", hero: "jardin", jobs: ["jardin"], services: [
    { photo: "terrasse", title: "Terrasses", text: "Préparation du sol et pose de terrasses en bois ou en dalles." },
    { photo: "maison", title: "Jardins", text: "Pelouse, haies, massifs et plantations." }] },
  { match: /pein|fa[çc]ad|ravale|isol|pl[âa]tr|enduit/i, brand: "#5a3d8a", headline: "Votre peintre", intro: "Peinture, enduits et façades", hero: "peintre", jobs: ["murs"], services: [
    { photo: "peinture", title: "Peinture intérieure", text: "Préparation des murs, enduits et peinture." },
    { photo: "facade", title: "Façades", text: "Nettoyage, réparation des fissures et enduit." }] },
];
const GENERAL: Omit<Starter, "match"> = { brand: "#1d4ed8", headline: "Construction et rénovation", intro: "Maçonnerie, charpente et rénovation", hero: "chantier-bois", jobs: ["murs", "charpente", "toit", "fenetres", "eau", "electricite", "jardin"], services: [
  { photo: "briques", title: "Maçonnerie", text: "Fondations, murs et ouvertures." },
  { photo: "charpentiers", title: "Charpente et toiture", text: "Pose de la charpente et de la couverture." },
  { photo: "extension", title: "Extension", text: "Agrandissement de maison, en maçonnerie ou en bois." },
  { photo: "cuisine", title: "Rénovation intérieure", text: "Cloisons, sols, cuisine et salle de bains." }] };

/** Un métier principal, sinon la maison entière. */
export function starterFor(trades: string[]): Omit<Starter, "match"> {
  const found = STARTERS.filter((s) => trades.some((t) => s.match.test(t)));
  return found.length === 1 ? found[0] : GENERAL;
}
/** Sites créés avant les photos (première version, avec la maison en 3D) : ils repartent des textes de leur métier. */
export function upToDate(c: WebsiteContent, trades: string[]): WebsiteContent {
  if (c.hero) return c;
  const s = starterFor(trades);
  return { ...c, headline: c.city ? `${s.headline} à ${c.city}` : s.headline, intro: introFor(s.intro, c.city), hero: s.hero, services: s.services };
}
export const introFor = (intro: string, city: string) => (city ? `${intro} à ${city} et dans les environs.` : `${intro}.`);

/** Ville lue dans l'adresse (« 12 rue des Lilas, 35000 Rennes »). */
export const cityOf = (address: string | null | undefined) => address?.match(/\b\d{5}\s+([^,\n]+)/)?.[1]?.trim() ?? "";
/** « Dupont & Fils SARL » → « dupont-fils-sarl » */
export const slugify = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "mon-site";
