/** Les sept modules du menu. Chaque page de l'application appartient à l'un d'eux, avec sa couleur (globals.css, data-module) et sa photo. */
export const MODULES = [
  { key: "assistant", label: "Assistant", icon: "sparkles", photo: "/site-artisan/chantier-bois-p.webp", ask: "Demandez, ou dictez ce qu'il faut faire" },
  { key: "messages", label: "Messages", icon: "message", photo: "/site-artisan/fenetre-p.webp", ask: "Demandez une réponse, un résumé, un envoi" },
  { key: "chantiers", label: "Chantiers", icon: "hardhat", photo: "/site-artisan/charpente-p.webp", ask: "Demandez quelque chose sur vos chantiers" },
  { key: "equipe", label: "Équipe", icon: "team", photo: "/site-artisan/charpentiers-p.webp", ask: "« Qui est disponible demain ? »" },
  { key: "clients", label: "Clients", icon: "users", photo: "/site-artisan/maison-p.webp", ask: "« Prépare un devis pour M. Bernard »" },
  { key: "argent", label: "Argent", icon: "chart", photo: "/site-artisan/cuisine-p.webp", ask: "« Combien ai-je gagné ce mois-ci ? »" },
  { key: "materiel", label: "Matériel", icon: "connect", photo: "/site-artisan/electricien-p.webp", ask: "« Que faut-il commander en priorité ? »" },
] as const;
export type ModuleKey = (typeof MODULES)[number]["key"] | "reglages";

/** Module de chaque adresse, la plus précise d'abord. */
const PATHS: [string, ModuleKey][] = [
  ["/messages", "messages"], ["/inbox", "messages"],
  ["/sites", "chantiers"], ["/capture", "chantiers"], ["/scanner", "chantiers"], ["/documents", "chantiers"], ["/controle", "chantiers"], ["/risques", "chantiers"], ["/a-surveiller", "chantiers"], ["/passeports", "chantiers"], ["/litiges", "chantiers"],
  ["/planning", "equipe"], ["/team", "equipe"], ["/time", "equipe"], ["/field", "equipe"],
  ["/clients", "clients"], ["/quotes", "clients"], ["/invoices", "clients"], ["/prospects", "clients"], ["/avis", "clients"], ["/publications", "clients"], ["/site-web", "clients"],
  ["/finance", "argent"], ["/simulations", "argent"],
  ["/connect", "materiel"], ["/stock", "materiel"], ["/purchases", "materiel"], ["/materiaux", "materiel"],
  ["/settings", "reglages"], ["/setup", "assistant"], ["/automations", "reglages"], ["/agents", "reglages"], ["/memoire", "reglages"], ["/vigie", "reglages"], ["/aide", "reglages"], ["/notifications", "reglages"],
];
const under = (path: string, base: string) => path === base || path.startsWith(`${base}/`);
export const moduleOf = (path: string): ModuleKey => PATHS.find(([p]) => under(path, p))?.[1] ?? "assistant";

/** Pages qui occupent toute la hauteur : la barre de l'assistant y cacherait la zone de saisie ou le plan. */
export const FULL_HEIGHT = /^\/(messages(?!\/appels)|inbox|sites\/map|sites\/drawings\/[0-9a-f-]{36}|capture|field)/;

/** Photo d'illustration d'un ouvrage, d'après ses mots. Sert seulement quand le chantier n'a pas encore sa propre photo. */
const PHOTOS: [RegExp, string][] = [
  [/salle de bain|douche|sanitaire/i, "salle-de-bains"], [/cuisine/i, "cuisine-chene"], [/solaire|photovolt/i, "solaire"], [/borne|recharge/i, "borne"],
  [/charpente|ossature|extension|surélév|agrandissement/i, "charpente"], [/toit|couverture|tuile|ardoise|zing/i, "tuiles"], [/goutti/i, "gouttiere"], [/cheminée|ramonage/i, "cheminee"],
  [/carrelage|faïence|sol\b|parquet/i, "douche"], [/chauff|chaudi|pompe à chaleur|radiateur|clim|ventil/i, "chauffage"], [/fuite|robinet|mitigeur|évier/i, "robinetterie"], [/plomb|eau|cuve/i, "plomberie"],
  [/tableau|consuel/i, "tableau"], [/électri|prise|luminaire|éclairage/i, "prises"], [/fenêtre|vitr|baie|volet/i, "fenetre"], [/porte|menuis|bois|placard/i, "portes"],
  [/façade|enduit|ravalement|isolation/i, "facade"], [/peint|papier|plâtr|placo|cloison|bureaux/i, "peintre"], [/terrasse/i, "terrasse"], [/jardin|paysag|clôture|piscine/i, "jardin"],
  [/ma[çc]on|mur|brique|parpaing|béton|dalle|fondation|gros œuvre/i, "briques"], [/appartement|rénov|hall|immeuble/i, "peintre"], [/maison|villa|pavillon|construction/i, "maison"],
];
export function photoFor(...texts: (string | null | undefined)[]) {
  for (const t of texts) {
    const hit = t && PHOTOS.find(([r]) => r.test(t));
    if (hit) return `/site-artisan/${hit[1]}-p.webp`;
  }
  return "/site-artisan/chantier-bois-p.webp";
}
