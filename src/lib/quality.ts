/** Contrôle qualité par photos : vocabulaire partagé entre le serveur, l'IA et l'écran. */
export const DEFECT_KINDS = {
  defect: { label: "Défaut", tone: "amber" as const },
  anomaly: { label: "Anomalie visible", tone: "amber" as const },
  missing: { label: "Élément absent", tone: "amber" as const },
  finish: { label: "Finition", tone: "gray" as const },
  mismatch: { label: "Différent de la demande", tone: "amber" as const },
  check: { label: "À vérifier sur place", tone: "blue" as const },
};
export type DefectKind = keyof typeof DEFECT_KINDS;
export const DEFECT_KIND_KEYS = Object.keys(DEFECT_KINDS) as [DefectKind, ...DefectKind[]];

/** Trois niveaux seulement : un pourcentage ferait croire à une mesure que la photo ne permet pas. */
export const CONFIDENCE = {
  high: { label: "Bien visible", tone: "green" as const, hint: "L'élément se voit nettement sur la photo." },
  medium: { label: "Probable", tone: "amber" as const, hint: "Visible, mais une autre explication est possible." },
  low: { label: "Peu sûr", tone: "gray" as const, hint: "Photo floue, sombre ou partielle : à regarder sur place." },
};
export type Confidence = keyof typeof CONFIDENCE;
export const CONFIDENCE_KEYS = Object.keys(CONFIDENCE) as [Confidence, ...Confidence[]];

export const POINT_KINDS = {
  progress: { label: "A avancé", tone: "green" as const },
  fixed: { label: "Semble repris", tone: "green" as const },
  same: { label: "Sans changement", tone: "gray" as const },
  worse: { label: "S'est aggravé", tone: "red" as const },
  new: { label: "Nouveau", tone: "amber" as const },
  match: { label: "Semble correspondre", tone: "green" as const },
  missing: { label: "Absent sur la photo", tone: "amber" as const },
  different: { label: "Différent", tone: "red" as const },
  unclear: { label: "Impossible à dire", tone: "blue" as const },
};
export type PointKind = keyof typeof POINT_KINDS;
export const TIME_POINTS: PointKind[] = ["progress", "fixed", "same", "worse", "new", "unclear"];
export const REFERENCE_POINTS: PointKind[] = ["match", "missing", "different", "unclear"];

export interface ComparisonPoint {
  kind: PointKind;
  title: string;
  detail: string;
  confidence: Confidence;
  /** Endroit de l'ouvrage, si on peut le dire. */
  location?: string | null;
  /** Position sur la photo la plus récente, de 0 à 1. */
  x?: number | null;
  y?: number | null;
  /** Passage du document ou de la consigne comparé, vérifié mot pour mot quand le texte est lisible. */
  quote?: string | null;
  quoteFound?: boolean | null;
  /** Défaut créé par une personne à partir de ce point. */
  defectId?: string | null;
}

export const PHOTO_LIMIT = "Une photo ne prouve pas la conformité : elle montre ce qui se voit. Une personne vérifie sur place.";
