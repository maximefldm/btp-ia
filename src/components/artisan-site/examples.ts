import type { SiteData } from "./data";

/** Entreprises fictives, pour montrer l'option. Numéros réservés par l'Arcep à la fiction. */
const common = {
  follow: true,
  facts: [{ label: "Assurance décennale", value: "Assureur et numéro de contrat affichés ici" }, { label: "Zone d'intervention", value: "30 km autour de l'atelier" }],
  legal: ["Site d'exemple, entreprise fictive. Mentions légales, SIRET et médiateur sont ajoutés avec ceux de l'artisan.", "Images calculées en 3D. Meubles : Amazon Berkeley Objects, Amazon.com, CC BY 4.0, modifiés."],
  works: [
    { title: "Longère, toit et façade", note: "Quatre mois de travaux, d'une ruine à une maison habitée", image: "apres.webp", before: "avant.webp" },
    { title: "Séjour ouvert sur le jardin", note: "Mur porteur ouvert, baies de trois mètres", image: "sejour.webp" },
    { title: "Cuisine en chêne", note: "Plan en pierre, façades sur mesure", image: "cuisine.webp" },
    { title: "Pièce de vie", note: "Extension de 28 m²", image: "repas.webp" },
    { title: "Chambre sous les arbres", note: "Isolation, sols et menuiseries", image: "chambre.webp" },
  ],
  reviews: [
    { author: "Claire M.", date: "avis d'exemple", stars: 5, text: "Devis reçu deux jours après la visite, et le prix n'a pas bougé. On voyait les photos chaque soir." },
    { author: "Karim B.", date: "avis d'exemple", stars: 5, text: "Chantier propre, équipe à l'heure. Ils ont trouvé une fuite que personne n'avait vue." },
    { author: "Jeanne et Paul", date: "avis d'exemple", stars: 4, text: "Une semaine de retard à cause de la pluie, mais on a été prévenus tout de suite. Très beau travail." },
  ],
} satisfies Partial<SiteData>;

export const EXAMPLES: Record<string, SiteData> = {
  construction: {
    ...common, name: "Brévane", trade: "Construction et rénovation", city: "Rennes", area: "Rennes et 30 km autour", phone: "02 61 91 20 14", email: "contact@brevane.example", brand: "#2447c9",
    headline: "Constructeur de maisons à Rennes", intro: "Maçonnerie, charpente, toiture, réseaux et finitions. Une seule équipe construit tout, du terrain vide à la remise des clés. Descendez, on vous montre comment.",
    jobs: ["murs", "toit", "fenetres", "eau", "electricite", "jardin"],
    steps: [
      { pose: "fondations", title: "D'abord, la dalle", text: "On étudie le terrain, puis on coule le béton qui portera toute la maison. Personne ne le reverra, et tout repose dessus." },
      { pose: "murs", title: "On monte les murs", text: "Les parpaings se posent rang après rang, contrôlés au laser. Les trous des fenêtres sont prévus à la bonne taille." },
      { pose: "charpente", title: "On pose la charpente", text: "C'est le squelette en bois du toit. Il est taillé à l'atelier, puis levé et assemblé sur place." },
      { pose: "toit", title: "On couvre la maison", text: "Ardoises, fenêtres de toit et gouttières. À partir de là, il peut pleuvoir, le travail continue à l'intérieur." },
      { pose: "eau", title: "On passe l'eau et le chauffage", text: "En bleu l'eau froide, en rouge le chauffage, en cuivre l'eau chaude. Tout est essayé avant de fermer les murs." },
      { pose: "electricite", title: "On tire les câbles", text: "Chaque pièce a sa ligne, qui part du tableau. On choisit avec vous la place des prises et des lampes." },
      { pose: "nuit", title: "Et un soir, vous rentrez chez vous", text: "On vous remet les clés, les notices et les garanties. Et le numéro du chef de chantier." },
    ],
  },
  couverture: {
    ...common, name: "Tavernel", trade: "Couverture et charpente", city: "Annecy", area: "Annecy et sa région", phone: "04 65 71 30 22", email: "contact@tavernel.example", brand: "#8c2f1c",
    headline: "Couvreur à Annecy", intro: "Réparation de fuites, charpente et toits en ardoise. Descendez, on vous montre comment un toit abîmé redevient neuf.",
    jobs: ["toit", "charpente", "fenetres"],
    steps: [
      { pose: "fuite", title: "Votre toit laisse passer l'eau ?", text: "Quelques ardoises cassées suffisent. L'eau tombe sur le bois, puis dans la maison. On monte voir et on vous montre les photos." },
      { pose: "charpente", title: "On retire l'ancien toit", text: "L'échafaudage est en place et les vieilles ardoises sont descendues. On contrôle chaque bois, et on change ceux qui sont abîmés." },
      { pose: "toit", title: "On pose les ardoises neuves", text: "Une par une, du bas vers le haut. Chaque rang recouvre le précédent, et c'est ce qui arrête la pluie." },
      { pose: "pluie", title: "Il pleut, et vous êtes au sec", text: "L'eau glisse jusqu'à la gouttière. Le chantier est nettoyé, et les photos du toit sont dans votre dossier." },
    ],
  },
  plomberie: {
    ...common, name: "Oriane Lesage", trade: "Plomberie et chauffage", city: "Nantes", area: "Nantes et sa métropole", phone: "02 61 91 45 08", email: "contact@lesage.example", brand: "#0a6a70",
    headline: "Plombier chauffagiste à Nantes", intro: "Fuites, salle de bains et chauffage. Descendez, on ouvre la maison pour vous montrer ce qu'on répare.",
    jobs: ["eau"],
    steps: [
      { pose: "degat", title: "De l'eau par terre ?", text: "La fuite est souvent cachée, sous une baignoire ou dans un mur. On la cherche avant de casser quoi que ce soit." },
      { pose: "eau", title: "On suit les tuyaux", text: "En bleu l'eau froide, en rouge le chauffage, en cuivre l'eau chaude. On répare au bon endroit, et vous gardez le plan." },
      { pose: "chauffage", title: "La maison se réchauffe", text: "On règle chaque radiateur, pièce par pièce, et on essaie l'installation avec vous." },
      { pose: "nuit", title: "Il fait froid dehors, pas chez vous", text: "Une panne un soir d'hiver ? Appelez. On commence par essayer de vous dépanner au téléphone." },
    ],
  },
  electricite: {
    ...common, name: "Watteau Élec", trade: "Électricité et solaire", city: "Lille", area: "Lille et sa métropole", phone: "03 53 01 62 19", email: "contact@watteau.example", brand: "#f4b81a",
    headline: "Électricien à Lille", intro: "Pannes, mise aux normes, éclairage et panneaux solaires. Descendez, on rallume la maison devant vous.",
    jobs: ["electricite", "toit"],
    steps: [
      { pose: "panne", title: "Plus de lumière à la maison ?", text: "Une panne vient souvent d'une seule ligne abîmée. On la trouve depuis le tableau électrique, sans ouvrir tous les murs." },
      { pose: "electricite", title: "On rallume pièce par pièce", text: "Chaque pièce a son câble, avec sa protection au tableau. On vous laisse le schéma, clair et à jour." },
      { pose: "solaire", title: "La journée, votre toit travaille", text: "On calcule ce que les panneaux donneront vraiment avec votre pente et votre orientation, avant de signer." },
      { pose: "nuit", title: "Et le soir, tout s'allume", text: "Le salon, la terrasse, les chambres. On essaie tout avec vous avant de partir." },
    ],
  },
};
