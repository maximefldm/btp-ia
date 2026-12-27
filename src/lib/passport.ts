import { monthsAfter } from "./handover";

/** Passeport numérique du bâtiment : vocabulaire et règles partagés par le serveur, l'écran et le PDF. */
export const BUILDING_KINDS = {
  house: "Maison", flat: "Appartement", block: "Immeuble d'habitation", shop: "Commerce", office: "Bureaux", public: "Bâtiment public", industrial: "Atelier ou entrepôt", other: "Autre",
};
export type BuildingKind = keyof typeof BUILDING_KINDS;
export const BUILDING_KIND_KEYS = Object.keys(BUILDING_KINDS) as [BuildingKind, ...BuildingKind[]];
export const isHome = (k: string) => k === "house" || k === "flat" || k === "block";

export const EVENT_KINDS = { intervention: "Intervention", care: "Entretien", breakdown: "Panne", diagnostic: "Diagnostic", change: "Modification", other: "Autre" };
export type EventKind = keyof typeof EVENT_KINDS;
export const EVENT_KIND_KEYS = Object.keys(EVENT_KINDS) as [EventKind, ...EventKind[]];

/** Prochain entretien, compté depuis le dernier entretien, sinon depuis la pose. null : pas de date de départ ou pas de périodicité. */
export const nextCare = (e: { careMonths: number | null; lastCareOn: string | null; installedOn: string | null }) => {
  const from = e.lastCareOn ?? e.installedOn;
  return e.careMonths && from ? monthsAfter(from, e.careMonths) : null;
};
export const SOON_DAYS = 30;

const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
/**
 * Repères tirés du carnet d'information du logement (CCH, L126-35-2 à L126-35-11 ; arrêté du 27 décembre 2022), lus sur anil.org le 27/12/2026.
 * Le carnet est établi par le propriétaire : ici on aide à réunir les pièces, sans dire qu'il est complet ni obligatoire.
 */
export const HOME_LOG_SOURCE = { label: "Anil, le carnet d'information du logement", url: "https://www.anil.org/aj-carnet-dinformation-du-logement/" };
export function homeLog(d: { materials: string[]; equipment: { name: string; notice: boolean }[]; documents: string[]; events: { kind: string; title: string }[] }) {
  const docs = d.documents.map(plain);
  const heat = d.equipment.filter((e) => /chaud|pompe a chaleur|\bpac\b|clim|radiateur|poele|solaire|vmc|ventil/.test(plain(e.name)));
  return [
    { label: "Isolants posés : nature, référence, surface", ok: d.materials.some((m) => /isol|laine|ouate|polystyr|polyur|fibre de bois|liege/.test(plain(m))) },
    { label: "Chauffage, eau chaude, ventilation : marque et modèle", ok: heat.length > 0 },
    { label: "Notices de ces équipements", ok: heat.length > 0 && heat.every((e) => e.notice) },
    { label: "Diagnostic de performance énergétique", ok: docs.some((x) => /\bdpe\b|performance energetique/.test(x)) || d.events.some((e) => e.kind === "diagnostic" && /\bdpe\b|performance energetique/.test(plain(e.title))) },
    { label: "Attestations d'entretien ou de ramonage", ok: d.events.some((e) => e.kind === "care") || docs.some((x) => /ramonage|entretien/.test(x)) },
    { label: "Plans et réseaux", ok: docs.some((x) => /plan|coupe|schema|reseau/.test(x)) },
  ];
}
