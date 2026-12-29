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
    headline: "On construit la maison entière", intro: "Maçonnerie, charpente, toiture, réseaux et finitions autour de Rennes. Une seule équipe, du premier coup de pelle à la remise des clés.",
    jobs: ["murs", "toit", "fenetres", "eau", "electricite", "jardin"],
    steps: [
      { pose: "fondations", title: "Tout commence par un sol qui tient", text: "On étudie le terrain, on coule la dalle, on laisse sécher le temps qu'il faut. Personne ne la reverra, et toute la maison repose dessus." },
      { pose: "murs", title: "Des murs droits, rang après rang", text: "Chaque rang est contrôlé au laser. Les ouvertures sont à la bonne taille avant l'arrivée des fenêtres." },
      { pose: "charpente", title: "La charpente se monte en trois jours", text: "Les pièces sont taillées à l'atelier, puis levées et assemblées sur place." },
      { pose: "toit", title: "La maison passe hors d'eau", text: "Ardoises, fenêtres de toit, zinguerie et cheminée. À partir de là, la pluie ne nous arrête plus." },
      { pose: "eau", title: "L'eau et le chauffage, avant de fermer", text: "Les réseaux sont essayés sous pression et photographiés. Vous saurez toujours où passent les tuyaux." },
      { pose: "electricite", title: "Une prise là où vous en avez besoin", text: "On fait le tour des pièces avec vous avant de tirer les câbles, lampe par lampe." },
      { pose: "nuit", title: "Et un soir, vous rentrez chez vous", text: "On vous remet les clés, les notices et les garanties. Et le numéro du chef de chantier." },
    ],
  },
  couverture: {
    ...common, name: "Tavernel", trade: "Couverture et charpente", city: "Annecy", area: "Annecy et sa région", phone: "04 65 71 30 22", email: "contact@tavernel.example", brand: "#8c2f1c",
    headline: "Votre toit, refait pour longtemps", intro: "Charpente, ardoise, zinguerie et fenêtres de toit autour d'Annecy. Une fuite se répare le jour même, un toit se prépare avec soin.",
    jobs: ["toit", "charpente", "fenetres"],
    steps: [
      { pose: "eclate", title: "On regarde ce qu'il y a dessous", text: "Un toit, c'est des tuiles, des liteaux, une charpente et des murs. On inspecte chaque couche avant de parler de prix." },
      { pose: "charpente", title: "Les bois sont sains, ou remplacés", text: "Chevrons, pannes et fermes sont sondés un par un. On change ce qui doit l'être, on garde le reste." },
      { pose: "toit", title: "Chaque ardoise est posée à la main", text: "Du bas vers le haut, à joints croisés. C'est le recouvrement qui garde la maison au sec." },
      { pose: "nuit", title: "Il peut pleuvoir", text: "Le chantier est nettoyé, les photos du toit sont dans votre dossier. On repasse le contrôler au bout d'un an." },
    ],
  },
  plomberie: {
    ...common, name: "Oriane Lesage", trade: "Plomberie et chauffage", city: "Nantes", area: "Nantes et sa métropole", phone: "02 61 91 45 08", email: "contact@lesage.example", brand: "#0a6a70",
    headline: "L'eau chaude, sans y penser", intro: "Salle de bains, chauffage et dépannage à Nantes. On montre ce qui se passe derrière les murs avant d'y toucher.",
    jobs: ["eau"],
    steps: [
      { pose: "eau", title: "Voici ce que cache votre maison", text: "En bleu l'eau froide, en rouge le chauffage, en cuivre l'eau chaude. On remet le plan de vos réseaux après chaque chantier." },
      { pose: "exterieur", title: "Vous gardez votre maison pendant les travaux", text: "L'eau est coupée quelques heures, pas quelques jours. On protège les sols et on remballe chaque soir." },
      { pose: "nuit", title: "Une panne un soir d'hiver ?", text: "Appelez. Si on peut vous dépanner par téléphone, on le fait, et c'est gratuit." },
    ],
  },
  electricite: {
    ...common, name: "Watteau Élec", trade: "Électricité et solaire", city: "Lille", area: "Lille et sa métropole", phone: "03 53 01 62 19", email: "contact@watteau.example", brand: "#f4b81a",
    headline: "Le courant passe, partout", intro: "Tableau, éclairage, borne de recharge et panneaux solaires autour de Lille. Mise aux normes pièce par pièce.",
    jobs: ["electricite", "toit"],
    steps: [
      { pose: "electricite", title: "Un câble pour chaque usage", text: "Chaque ligne part du tableau, avec sa protection. On vous laisse le schéma, clair et à jour." },
      { pose: "solaire", title: "Votre toit produit la journée", text: "On calcule ce que vos panneaux donneront vraiment avec votre pente et votre orientation, avant de signer." },
      { pose: "nuit", title: "Et le soir, tout s'allume", text: "Éclairage intérieur, terrasse, volets. Vous commandez depuis un interrupteur, ou depuis votre téléphone." },
    ],
  },
};
