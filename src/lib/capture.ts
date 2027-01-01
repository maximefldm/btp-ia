import type { Confidence } from "./quality";

/** « Montrer et dire » : ce qu'une personne montre, dit ou enregistre sur un chantier, et ce que l'IA en comprend. */
export const POINT_TYPES = {
  problem: { label: "Problème", tone: "red" as const },
  progress: { label: "Avancement", tone: "green" as const },
  decision: { label: "Décision", tone: "blue" as const },
  todo: { label: "À faire", tone: "amber" as const },
  question: { label: "Question", tone: "amber" as const },
  observation: { label: "Constat", tone: "gray" as const },
};
export type PointType = keyof typeof POINT_TYPES;
export const POINT_TYPE_KEYS = Object.keys(POINT_TYPES) as [PointType, ...PointType[]];

export interface CapturePoint {
  type: PointType;
  text: string;
  /** Bien visible ou entendu, probable, peu sûr. */
  confidence: Confidence;
  /** Fichier où cela se voit. */
  documentId?: string | null;
  /** Phrase dite ou écrite, retrouvée mot pour mot dans le texte. Absente : rien ne la confirme. */
  quote?: string | null;
}
/** Action préparée par l'IA. Rien n'est modifié tant qu'une personne ne l'a pas acceptée. */
export interface CaptureAction { tool: string; status: string; summary?: string; error?: string; pendingActionId?: string; why?: string }

export const CAPTURE_STATUS = {
  saved: { label: "Gardé", tone: "gray" as const },
  running: { label: "Analyse en cours", tone: "blue" as const },
  done: { label: "Analysé", tone: "green" as const },
  failed: { label: "Pas analysé", tone: "amber" as const },
};

export const CAPTURE_LIMITS = {
  /** Photos et images de vidéo par envoi. */
  files: 20,
  /** Ce que l'IA regarde en une fois. */
  images: 14,
  /** Limite d'envoi de l'hébergeur. */
  bytes: 4_000_000,
  /** Un enregistrement est découpé en morceaux de cette durée, lisibles par la transcription. */
  chunkSeconds: 110,
  meetingMinutes: 90,
  videoSeconds: 300,
  frames: 10,
};
