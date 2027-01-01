/** Météo de chantier : ce qui se fait dehors, et les jours où il vaut mieux ne pas le faire. */
export interface DayWeather {
  day: string;
  rainMm: number; // de 7 h à 18 h
  windKmh: number; // vent moyen le plus fort de la journée de travail
  minC: number;
  maxC: number;
}

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const HEIGHT = /toit|couvertur|charpent|zingu|gouttier|echafaud|bardage|cheminee|grue|levage/;
const FRESH = /facade|enduit|ravalement|crepi|beton|dalle|coulage|coffrage|fondation|macon|parpaing|chape ext|joint.*(terrasse|facade)|peinture ext|etancheit/;
const GROUND = /terrass|tranchee|vrd|enrob|goudron|cloture|portail|piscine|jardin|paysag|demoli|assainiss|bitum|pavage|exterieur/;
const INSIDE = /interieur|plafond|cloison|chape|carrel|placo/;

/** Deviné d'après l'intitulé, tant que personne n'a répondu sur la fiche. */
export const looksOutdoor = (title: string) => {
  const t = fold(title);
  return (HEIGHT.test(t) || FRESH.test(t) || GROUND.test(t)) && !(INSIDE.test(t) && !HEIGHT.test(t));
};

/**
 * Repères de prudence, pas une règle de sécurité : la décision d'arrêter reste au chef de chantier.
 * Vent moyen de 36 km/h : rafales de 55 à 70 km/h probables, au-delà de ce qu'admettent le levage et le travail en toiture.
 */
export const LIMITS = { rainMm: 4, windKmh: 36, frostC: 0, freshC: 5, heatC: 36 };

/** Raison de ne pas travailler dehors ce jour-là (null = possible). `titles` précise les travaux prévus. */
export function badDay(w: DayWeather, titles: string[] = []): string | null {
  const t = titles.map(fold).join(" ");
  const n = (v: number) => Math.round(v).toLocaleString("fr-FR");
  if (w.rainMm >= LIMITS.rainMm) return `pluie, ${n(w.rainMm)} mm`;
  if (w.windKmh >= LIMITS.windKmh && (!t || HEIGHT.test(t) || /facade|ravalement/.test(t))) return `vent fort, ${n(w.windKmh)} km/h`;
  if (w.windKmh >= 50) return `vent violent, ${n(w.windKmh)} km/h`;
  if (w.minC < LIMITS.freshC && w.maxC < 8 && FRESH.test(t)) return `trop froid pour prendre, ${n(w.minC)} °C`;
  if (w.maxC <= LIMITS.frostC) return `gel toute la journée, ${n(w.maxC)} °C`;
  if (w.maxC >= LIMITS.heatC) return `forte chaleur, ${n(w.maxC)} °C`;
  return null;
}
