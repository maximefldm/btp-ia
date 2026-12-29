import type { Part, PoseKey } from "@/components/artisan-site/steps";
import type { SiteStep } from "@/components/artisan-site/data";

/** Option « site web » : prix payé une seule fois (choix de FLORENCE, 29/12/2026). */
export const WEBSITE_PRICE_HT = 59_000;
export const WEBSITE_SALE = "website" as const;

export interface WebsitePhoto { id: string; beforeId?: string | null; title: string; note?: string | null }
export interface WebsiteContent {
  brand: string;
  headline: string;
  intro: string;
  city: string;
  area: string;
  phone: string;
  email: string;
  steps: SiteStep[];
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

/** Vues de la maison proposées dans l'éditeur. */
export const VIEWS: { value: PoseKey; label: string }[] = [
  { value: "eclate", label: "Maison ouverte, couche par couche" },
  { value: "fuite", label: "Pluie et toit abîmé, avant travaux" },
  { value: "fondations", label: "Dalle et premiers rangs" },
  { value: "murs", label: "Murs en parpaings" },
  { value: "charpente", label: "Charpente" },
  { value: "toit", label: "Pose de la couverture" },
  { value: "pluie", label: "Toit fini sous la pluie, maison au sec" },
  { value: "degat", label: "Fuite d'eau dans la salle de bains" },
  { value: "eau", label: "Plomberie et chauffage" },
  { value: "chauffage", label: "Radiateurs chauds, soir d'hiver" },
  { value: "panne", label: "Panne de courant, maison dans le noir" },
  { value: "electricite", label: "Câbles, pièces qui s'allument" },
  { value: "solaire", label: "Panneaux solaires" },
  { value: "exterieur", label: "Façade, fenêtres et terrasse" },
  { value: "nuit", label: "Maison finie, le soir" },
];
export const VIEW_KEYS = VIEWS.map((v) => v.value) as [PoseKey, ...PoseKey[]];
export const PARTS = ["toit", "charpente", "murs", "fenetres", "eau", "electricite", "jardin"] as const satisfies readonly Part[];

const NIGHT: SiteStep = { pose: "nuit", title: "Vous rentrez chez vous", text: "On fait le tour avec vous, on règle ce qui reste, et on vous remet les documents du chantier." };
type Starter = { match: RegExp; brand: string; headline: string; intro: string; steps: SiteStep[]; jobs: Part[] };
/**
 * Point de départ par métier. Ces textes ne promettent rien que l'entreprise n'ait écrit elle-même :
 * ni délai, ni prix, ni label, ni garantie. Elle les relit avant de publier.
 */
const STARTERS: Starter[] = [
  { match: /couvr|toit|charp|zing|ardois/i, brand: "#8c2f1c", headline: "Votre couvreur", intro: "Couverture, charpente et zinguerie", jobs: ["toit", "charpente", "fenetres"], steps: [
    { pose: "fuite", title: "Votre toit laisse passer l'eau ?", text: "Quelques ardoises ou tuiles abîmées suffisent. On regarde d'où vient l'eau avant de vous proposer un devis." },
    { pose: "charpente", title: "La charpente porte tout le reste", text: "On garde les bois sains et on remplace ceux qui ne le sont plus." },
    { pose: "toit", title: "La couverture se pose rang après rang", text: "Du bas vers le haut, pour que chaque rang recouvre le précédent." },
    { pose: "pluie", title: "Il pleut, et vous êtes au sec", text: "L'eau glisse jusqu'à la gouttière, et la maison reste à l'abri." }] },
  { match: /plomb|chauff|clim|sanit/i, brand: "#0a6a70", headline: "Votre plombier chauffagiste", intro: "Plomberie, chauffage et salle de bains", jobs: ["eau"], steps: [
    { pose: "degat", title: "De l'eau par terre ?", text: "Une fuite est souvent cachée, sous une baignoire ou dans un mur. On la cherche d'abord, on répare ensuite." },
    { pose: "eau", title: "Ce que cachent vos murs", text: "En bleu l'eau froide, en rouge le chauffage, en cuivre l'eau chaude. On vous explique ce qu'on touche, et pourquoi." },
    { pose: "chauffage", title: "La maison se réchauffe", text: "On essaie le chauffage avec vous, pièce par pièce." }, NIGHT] },
  { match: /[ée]lec|solaire|photovolt|domot/i, brand: "#f4b81a", headline: "Votre électricien", intro: "Électricité, éclairage et dépannage", jobs: ["electricite"], steps: [
    { pose: "panne", title: "Plus de lumière à la maison ?", text: "On part du tableau électrique pour trouver la ligne en cause." },
    { pose: "electricite", title: "Chaque ligne part du tableau", text: "On fait le tour des pièces avec vous, puis on place les prises et les lampes là où vous en avez l'usage." },
    { pose: "nuit", title: "Le soir, tout s'allume", text: "On essaie l'installation avec vous avant de partir." }] },
  { match: /menuis|fen[êe]tre|vitr|serrur/i, brand: "#3c4a2f", headline: "Vos fenêtres et vos portes", intro: "Fenêtres, portes et menuiserie", jobs: ["fenetres"], steps: [
    { pose: "murs", title: "Tout commence par une bonne mesure", text: "On prend les cotes sur place, ouverture par ouverture, avant de commander." },
    { pose: "exterieur", title: "La pose fait la différence", text: "Une fenêtre bien posée ferme bien, isole bien et dure longtemps." }, NIGHT] },
  { match: /paysag|jardin|terrass|piscine|cl[ôo]ture/i, brand: "#1f5a3a", headline: "Votre jardin et votre terrasse", intro: "Jardins, terrasses et allées", jobs: ["jardin"], steps: [
    { pose: "exterieur", title: "On part de votre terrain", text: "La pente, le soleil et la façon dont vous vivez dehors décident du reste." }, { ...NIGHT, title: "Et vous en profitez le soir" }] },
  { match: /pein|fa[çc]ad|ravale|isol|pl[âa]tr|enduit/i, brand: "#5a3d8a", headline: "Vos façades et vos murs", intro: "Façade, isolation et peinture", jobs: ["murs"], steps: [
    { pose: "murs", title: "On prépare le support", text: "Un enduit ou une peinture tient si le mur dessous est sain. C'est là qu'on passe le plus de temps." },
    { pose: "exterieur", title: "Puis la maison change de visage", text: "On choisit la teinte avec vous, sur un essai, à la lumière du jour." }, NIGHT] },
];
const GENERAL: Omit<Starter, "match"> = { brand: "#2447c9", headline: "Construction et rénovation", intro: "Construction et rénovation", jobs: ["murs", "charpente", "toit", "fenetres", "eau", "electricite", "jardin"], steps: [
  { pose: "fondations", title: "Tout commence par le sol", text: "On étudie le terrain et la maison avant de parler de travaux." },
  { pose: "murs", title: "Les murs montent", text: "Rang après rang, avec les ouvertures à leur place." },
  { pose: "charpente", title: "Puis la charpente", text: "Les bois sont levés, assemblés et contrôlés avant la couverture." },
  { pose: "toit", title: "La maison est à l'abri", text: "Une fois la couverture posée, le travail continue à l'intérieur." },
  { pose: "eau", title: "L'eau et le chauffage", text: "Les réseaux passent avant de fermer les murs et les sols." },
  { pose: "electricite", title: "Puis l'électricité", text: "On décide avec vous de la place des prises et des lampes." }, NIGHT] };

/** Un métier principal, sinon la maison entière. */
export function starterFor(trades: string[]): Omit<Starter, "match"> {
  const found = STARTERS.filter((s) => trades.some((t) => s.match.test(t)));
  return found.length === 1 ? found[0] : GENERAL;
}

/** Ville lue dans l'adresse (« 12 rue des Lilas, 35000 Rennes »). */
export const cityOf = (address: string | null | undefined) => address?.match(/\b\d{5}\s+([^,\n]+)/)?.[1]?.trim() ?? "";
/** « Dupont & Fils SARL » → « dupont-fils-sarl » */
export const slugify = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "mon-site";
