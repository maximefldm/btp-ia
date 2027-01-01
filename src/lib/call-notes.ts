import type { CaptureAction, CapturePoint } from "./capture";

/** Appel écrit : le texte de la conversation, avec l'accord des deux personnes, puis le brief et les actions qui en sortent. */

/** asked : l'autre n'a pas encore répondu. stopped : l'un des deux a coupé. briefing : l'appel est fini, l'IA relit. kept : texte gardé, sans brief. */
export type NoteStatus = "asked" | "refused" | "on" | "stopped" | "briefing" | "done" | "kept" | "failed";
export const NOTE_OVER: NoteStatus[] = ["briefing", "done", "kept", "failed"];

export interface NoteLine {
  /** Membre de l'entreprise qui parle ; « agent » ou « caller » pour un appel pris par l'agent vocal. */
  by: string;
  at: number;
  text: string;
}
export interface NotePoint extends Omit<CapturePoint, "documentId"> {
  /** Qui s'en charge et pour quand, seulement si c'est dit. */
  who?: string | null;
  when?: string | null;
}
/** Action préparée pour une seule des personnes de l'appel : elle seule la voit et la valide. */
export interface NoteAction extends CaptureAction { userId: string }

/** Ce que chaque appareil relit pendant l'appel. */
export interface LiveNotes { status: NoteStatus; mine: boolean; refusedByMe: boolean; total: number; lines: { mine: boolean; at: number; text: string }[] }

export const NOTE_ACTIONS = ["ask", "accept", "refuse", "stop"] as const;
export type NoteMove = (typeof NOTE_ACTIONS)[number];

/** Une phrase part au plus tard après ce délai, même si la personne parle sans s'arrêter. */
export const PHRASE_MAX_SECONDS = 25;
