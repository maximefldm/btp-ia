import { addDays } from "./workdays";

/** Dossier de fin de chantier : rubriques et garanties. */
export const HANDOVER_SECTIONS = {
  plans: { title: "Plans", missing: "Aucun plan à jour. Ajoutez les plans de ce qui a été fait." },
  technical: { title: "Documents techniques", missing: "Aucune fiche technique ni note." },
  conformity: { title: "Attestations et contrôles", missing: "Aucune attestation (assurance, Consuel, essais, mise en service…)." },
  equipment: { title: "Équipements posés", missing: "Aucun équipement noté : marque, modèle et garantie." },
  notices: { title: "Notices et entretien", missing: "Aucune notice." },
  materials: { title: "Matériaux employés", missing: "Aucun matériau connu." },
  suppliers: { title: "Fournisseurs", missing: "Aucun fournisseur connu." },
  works: { title: "Travaux réalisés", missing: "Aucune tâche terminée." },
  changes: { title: "Modifications en cours de chantier", missing: "Aucune modification enregistrée." },
  reserves: { title: "Réserves", missing: "Aucune réserve." },
  warranties: { title: "Garanties", missing: "Indiquez la date de réception pour calculer les garanties." },
  photos: { title: "Photos", missing: "Aucune photo." },
} as const;
export type HandoverSection = keyof typeof HANDOVER_SECTIONS;
export const SECTION_KEYS = Object.keys(HANDOVER_SECTIONS) as [HandoverSection, ...HandoverSection[]];
/** Rubriques normales quand elles sont vides : pas de modification ni de réserve, c'est une bonne nouvelle. */
export const MAY_BE_EMPTY: HandoverSection[] = ["changes", "reserves"];

const plusYears = (d: string, n: number) => {
  const y = `${Number(d.slice(0, 4)) + n}${d.slice(4)}`;
  return y.endsWith("02-29") && new Date(`${y}T12:00:00Z`).toISOString().slice(0, 10) !== y ? `${y.slice(0, 4)}-02-28` : y;
};
/** Garanties légales du constructeur, à partir de la réception. Elles s'appliquent selon la nature des travaux. */
export const legalWarranties = (reception: string) => [
  { label: "Parfait achèvement", until: plusYears(reception, 1), covers: "Désordres signalés à la réception ou dans l'année", source: "Code civil, article 1792-6" },
  { label: "Bon fonctionnement", until: plusYears(reception, 2), covers: "Équipements séparables du bâtiment", source: "Code civil, article 1792-3" },
  { label: "Décennale", until: plusYears(reception, 10), covers: "Solidité de l'ouvrage, ou défaut qui le rend impropre à son usage", source: "Code civil, articles 1792 et 1792-4-1" },
];
export function monthsAfter(d: string, months: number) {
  const [y, m, day] = d.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(day, last))).toISOString().slice(0, 10);
}
export const soon = (until: string, now: string) => until >= now && until <= addDays(now, 60);
