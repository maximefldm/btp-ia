import type { LineKind } from "./quote-lines";

type Line = [section: string, label: string, unit: string, quantity: number, kind: LineKind | null];
/** Trames de devis par métier : postes et unités, quantités à ajuster, aucun prix. */
export const STARTER_TEMPLATES: { name: string; title: string; lines: Line[] }[] = [
  {
    name: "Rénovation de salle de bain",
    title: "Rénovation d'une salle de bain",
    lines: [
      ["Dépose", "Dépose des équipements sanitaires et du carrelage existants", "forfait", 1, "labor"],
      ["Dépose", "Évacuation des gravats en déchetterie professionnelle", "forfait", 1, null],
      ["Plomberie", "Reprise des alimentations et évacuations", "forfait", 1, null],
      ["Plomberie", "Receveur de douche extra-plat", "u", 1, "material"],
      ["Plomberie", "Paroi de douche en verre", "u", 1, "material"],
      ["Plomberie", "Meuble vasque avec robinetterie", "u", 1, "material"],
      ["Plomberie", "Pose et raccordement des équipements", "h", 14, "labor"],
      ["Électricité", "Mise en conformité électrique de la pièce", "forfait", 1, null],
      ["Revêtements", "Système d'étanchéité sous carrelage", "m²", 10, null],
      ["Revêtements", "Carrelage mural", "m²", 22, "material"],
      ["Revêtements", "Carrelage de sol", "m²", 6, "material"],
      ["Revêtements", "Pose du carrelage, joints compris", "m²", 28, "labor"],
      ["Finitions", "Peinture du plafond, deux couches", "m²", 6, null],
    ],
  },
  {
    name: "Peinture intérieure",
    title: "Travaux de peinture intérieure",
    lines: [
      ["Préparation", "Protection des sols et des meubles", "forfait", 1, null],
      ["Préparation", "Rebouchage, enduit et ponçage", "m²", 80, "labor"],
      ["Peinture", "Sous-couche", "m²", 80, null],
      ["Peinture", "Peinture des murs, deux couches", "m²", 60, null],
      ["Peinture", "Peinture des plafonds, deux couches", "m²", 20, null],
      ["Peinture", "Peinture des portes et plinthes", "forfait", 1, null],
      ["Fin de chantier", "Nettoyage", "forfait", 1, "labor"],
    ],
  },
  {
    name: "Rénovation électrique",
    title: "Mise aux normes de l'installation électrique",
    lines: [
      ["Dépose", "Dépose de l'installation existante", "h", 8, "labor"],
      ["Tableau", "Tableau électrique équipé", "u", 1, "material"],
      ["Tableau", "Pose et câblage du tableau", "h", 6, "labor"],
      ["Distribution", "Prise de courant 16 A, fourniture et pose", "u", 20, null],
      ["Distribution", "Point lumineux avec commande", "u", 10, null],
      ["Distribution", "Circuit spécialisé (plaque, four, lave-linge)", "u", 4, null],
      ["Contrôle", "Essais et attestation de conformité", "forfait", 1, null],
    ],
  },
  {
    name: "Réfection de toiture",
    title: "Réfection de la couverture",
    lines: [
      ["Installation", "Échafaudage et protections", "forfait", 1, "equipment"],
      ["Dépose", "Dépose de la couverture existante", "m²", 100, "labor"],
      ["Dépose", "Évacuation des déchets", "forfait", 1, null],
      ["Couverture", "Écran sous toiture et contre-lattage", "m²", 100, null],
      ["Couverture", "Tuiles", "m²", 100, "material"],
      ["Couverture", "Pose des tuiles", "m²", 100, "labor"],
      ["Zinguerie", "Gouttières et descentes", "ml", 24, null],
      ["Zinguerie", "Faîtage et rives", "ml", 30, null],
    ],
  },
  {
    name: "Maçonnerie et extension",
    title: "Construction d'une extension",
    lines: [
      ["Terrassement", "Terrassement et évacuation des terres", "m³", 18, null],
      ["Terrassement", "Location de mini-pelle", "jour", 2, "equipment"],
      ["Fondations", "Fondations en béton armé", "m³", 6, null],
      ["Gros œuvre", "Dalle béton isolée", "m²", 25, null],
      ["Gros œuvre", "Murs en blocs, élévation", "m²", 48, null],
      ["Gros œuvre", "Ouverture dans mur existant avec linteau", "u", 1, null],
      ["Études", "Étude de structure", "forfait", 1, "subcontracting"],
      ["Finitions", "Enduit de façade", "m²", 48, null],
    ],
  },
];
