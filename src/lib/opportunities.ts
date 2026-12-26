import type { Tone } from "./format";

/** Étapes d'une opportunité, avec la probabilité proposée à chaque étape. */
export const STAGES = {
  qualify: { label: "À qualifier", probability: 10, tone: "gray" },
  visit: { label: "Visite", probability: 25, tone: "blue" },
  quote: { label: "Devis en préparation", probability: 40, tone: "blue" },
  negotiation: { label: "Devis envoyé", probability: 60, tone: "amber" },
  won: { label: "Gagnée", probability: 100, tone: "green" },
  lost: { label: "Perdue", probability: 0, tone: "red" },
} as const satisfies Record<string, { label: string; probability: number; tone: Tone }>;
export type Stage = keyof typeof STAGES;
export const STAGE_KEYS = Object.keys(STAGES) as [Stage, ...Stage[]];
export const OPEN_STAGES: Stage[] = ["qualify", "visit", "quote", "negotiation"];

export const NOTE_KINDS: Record<string, string> = { note: "Note", call: "Appel", visit: "Visite", meeting: "Rendez-vous", email: "Email" };
