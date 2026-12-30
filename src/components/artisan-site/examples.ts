import { stock, type SiteData, type StockKey } from "./data";

/** Entreprises fictives, pour montrer l'option. Numéros réservés par l'Arcep à la fiction. */
const work = (k: StockKey, title: string) => ({ title, note: "", image: stock(k).src });
const facts = (area: string) => [{ label: "Zone d'intervention", value: area }, { label: "Assurance décennale", value: "Assureur et numéro de contrat" }];
const common = {
  follow: true, pictureNote: "Photos d'illustration.",
  worksNote: "Ici, l'artisan montre les photos de ses propres chantiers.",
  legal: ["Site d'exemple, entreprise fictive. Mentions légales, SIRET et médiateur sont ajoutés avec ceux de l'artisan.", "Photos d'illustration : Pexels."],
  reviews: [
    { author: "Claire M.", date: "avis d'exemple", stars: 5, text: "Devis clair, travail soigné et prix respecté. Je recommande." },
    { author: "Karim B.", date: "avis d'exemple", stars: 5, text: "Venu rapidement, à l'heure et très propre. Le problème est réglé." },
    { author: "Jeanne et Paul", date: "avis d'exemple", stars: 4, text: "Un peu de retard sur la fin du chantier, mais le résultat est très beau." },
  ],
} satisfies Partial<SiteData>;

export const EXAMPLES: Record<string, SiteData> = {
  plomberie: {
    ...common, name: "Lesage Plomberie", freeQuote: true, reply: "dans l'heure", hours: "Du lundi au samedi, 7 h 30 à 19 h", emergency: "24 h sur 24, 7 jours sur 7", years: 24, quality: [{ title: "Chantier propre", text: "Sols et meubles protégés, nettoyage avant de partir." }, { title: "Devis détaillé", text: "Fournitures et main-d'œuvre écrites avant de commencer." }, { title: "Un seul interlocuteur", text: "La même personne vous suit du devis à la fin des travaux." }, { title: "Finitions vérifiées avec vous", text: "Nous faisons le tour du chantier ensemble à la fin." }], trade: "Plombier chauffagiste", city: "Annecy", area: "Annecy et 30 km autour", phone: "04 65 71 45 08", email: "contact@lesage.example", brand: "#0b5cad",
    headline: "Votre plombier à Annecy", intro: "Dépannage, salle de bains et chauffage à Annecy et dans les environs.", hero: stock("plomberie"), jobs: ["eau"],
    facts: facts("Annecy et 30 km autour"),
    services: [
      { title: "Dépannage et fuites", text: "Fuite d'eau, évier bouché, chasse d'eau, chauffe-eau en panne.", picture: stock("fuite") },
      { title: "Salle de bains", text: "Douche, baignoire, lavabo et meubles, de la dépose à la pose.", picture: stock("salle-de-bains") },
      { title: "Chauffage", text: "Pose et remplacement de radiateurs et de chaudières.", picture: stock("chauffage") },
      { title: "Cuisine et robinetterie", text: "Raccordement d'évier, de lave-vaisselle et de robinets.", picture: stock("robinetterie") },
    ],
    works: [work("douche", "Douche à l'italienne, Seynod"), work("salle-de-bains", "Salle de bains, Annecy-le-Vieux"), work("chauffage", "Salle d'eau, Cran-Gevrier")],
  },
  couverture: {
    ...common, name: "Tavernel Couverture", freeQuote: true, reply: "le jour même", hours: "Du lundi au vendredi, 8 h à 18 h 30", emergency: "le soir et le week-end", years: 31, quality: [{ title: "Photos du toit", text: "Vous voyez l'état du toit avant et après, sans monter." }, { title: "Devis détaillé", text: "Fournitures et main-d'œuvre écrites avant de commencer." }, { title: "Chantier protégé", text: "Bâche chaque soir tant que le toit est ouvert." }, { title: "Finitions vérifiées avec vous", text: "Nous faisons le tour du chantier ensemble à la fin." }], trade: "Couvreur zingueur", city: "Rennes", area: "Rennes et 40 km autour", phone: "02 61 91 30 22", email: "contact@tavernel.example", brand: "#a63a1e",
    headline: "Votre couvreur à Rennes", intro: "Toiture, charpente et zinguerie à Rennes et dans les environs.", hero: stock("toit"), jobs: ["toit", "charpente", "fenetres"],
    facts: facts("Rennes et 40 km autour"),
    services: [
      { title: "Toiture neuve", text: "Dépose de l'ancien toit et pose de tuiles ou d'ardoises.", picture: stock("tuiles") },
      { title: "Réparation de fuites", text: "Recherche de la fuite et remplacement des tuiles ou ardoises cassées.", picture: stock("reparation-toit") },
      { title: "Charpente", text: "Pose, réparation et renforcement de charpente.", picture: stock("charpente") },
      { title: "Cheminée et zinguerie", text: "Gouttières, raccords de cheminée et étanchéité.", picture: stock("cheminee") },
    ],
    works: [work("toit", "Toiture en tuiles, Cesson-Sévigné"), work("charpentiers", "Charpente neuve, Bruz"), work("cheminee", "Cheminée, Saint-Grégoire")],
  },
  electricite: {
    ...common, name: "Watteau Électricité", freeQuote: true, reply: "dans l'heure", hours: "Du lundi au samedi, 8 h à 19 h", emergency: "24 h sur 24, 7 jours sur 7", years: 17, quality: [{ title: "Installation testée", text: "Chaque circuit est contrôlé devant vous avant de partir." }, { title: "Chantier propre", text: "Sols et meubles protégés, nettoyage avant de partir." }, { title: "Devis détaillé", text: "Fournitures et main-d'œuvre écrites avant de commencer." }, { title: "Photos à chaque étape", text: "Vous voyez aussi ce qui sera caché derrière un mur." }], trade: "Électricien", city: "Lille", area: "Lille et sa métropole", phone: "03 53 01 62 19", email: "contact@watteau.example", brand: "#f2b01e",
    headline: "Votre électricien à Lille", intro: "Dépannage, installation et mise aux normes à Lille et dans les environs.", hero: stock("electricien"), jobs: ["electricite", "toit"],
    facts: facts("Lille et sa métropole"),
    services: [
      { title: "Tableau électrique", text: "Remplacement et mise aux normes du tableau.", picture: stock("tableau") },
      { title: "Prises et éclairage", text: "Ajout de prises, d'interrupteurs et de points lumineux.", picture: stock("prises") },
      { title: "Borne de recharge", text: "Pose de borne pour voiture électrique, à la maison ou en entreprise.", picture: stock("borne") },
      { title: "Panneaux solaires", text: "Étude, pose et raccordement de panneaux sur votre toit.", picture: stock("solaire") },
    ],
    works: [work("borne", "Borne de recharge, Marcq-en-Barœul"), work("solaire", "Panneaux solaires, Lambersart"), work("cuisine", "Éclairage de cuisine, Lille")],
  },
  construction: {
    ...common, name: "Brévane Construction", freeQuote: true, reply: "sous 24 h", hours: "Du lundi au samedi, 8 h à 18 h", years: 38, quality: [{ title: "Un seul interlocuteur", text: "La même personne vous suit du devis à la fin des travaux." }, { title: "Photos à chaque étape", text: "Vous voyez aussi ce qui sera caché derrière un mur." }, { title: "Devis détaillé", text: "Fournitures et main-d'œuvre écrites avant de commencer." }, { title: "Finitions vérifiées avec vous", text: "Nous faisons le tour du chantier ensemble à la fin." }], trade: "Construction et rénovation", city: "Nantes", area: "Nantes et 50 km autour", phone: "02 61 91 20 14", email: "contact@brevane.example", brand: "#1d4ed8",
    headline: "Construction et rénovation à Nantes", intro: "Maison neuve, extension et rénovation à Nantes et dans les environs.", hero: stock("chantier-bois"), jobs: ["murs", "charpente", "toit", "fenetres", "eau", "electricite", "jardin"],
    facts: facts("Nantes et 50 km autour"),
    services: [
      { title: "Maçonnerie", text: "Fondations, murs et ouvertures.", picture: stock("briques") },
      { title: "Charpente et toiture", text: "Pose de la charpente et de la couverture.", picture: stock("charpentiers") },
      { title: "Extension", text: "Agrandissement de maison, en maçonnerie ou en bois.", picture: stock("extension") },
      { title: "Rénovation intérieure", text: "Cloisons, sols, cuisine et salle de bains.", picture: stock("cuisine") },
    ],
    works: [work("extension", "Extension, Orvault"), work("cuisine-chene", "Cuisine en chêne, Rezé"), work("maison", "Véranda, Saint-Herblain")],
  },
};
