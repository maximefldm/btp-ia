/** Messages que l'application envoie seule. Rien ne part tant que le patron ou un administrateur ne l'a pas activé. */
export type AutoSendKind = "order" | "weekly" | "appointment" | "supplier" | "documents";

export interface AutoSend {
  order: { on: boolean; capCents: number; monthCents: number };
  weekly: { on: boolean; day: number; hour: number }; // 1 = lundi … 5 = vendredi, heure de Paris
  appointment: { on: boolean; hours: number; sms: boolean };
  supplier: { on: boolean };
  documents: { on: boolean };
}

export const AUTO_SEND_DEFAULTS: AutoSend = {
  order: { on: false, capCents: 50_000, monthCents: 200_000 },
  weekly: { on: false, day: 5, hour: 17 },
  appointment: { on: false, hours: 24, sms: false },
  supplier: { on: false },
  documents: { on: false },
};
export const autoSendOf = (s: { autoSend?: AutoSend }): AutoSend => ({ ...AUTO_SEND_DEFAULTS, ...s.autoSend });

export const AUTO_SEND_LABEL: Record<AutoSendKind, string> = {
  order: "Commande au fournisseur",
  weekly: "Point au client",
  appointment: "Rappel de rendez-vous",
  supplier: "Relance du fournisseur",
  documents: "Demande d'attestation",
};
export const WEEKDAYS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi"];

/** Pièces à demander à un sous-traitant. L'attestation de vigilance se redemande tous les six mois (Code du travail, D8222-5). */
export const SUBCONTRACTOR_DOCS: { name: string; match: RegExp }[] = [
  { name: "Assurance décennale", match: /d[ée]cennale/i },
  { name: "Assurance responsabilité civile professionnelle", match: /responsabilit[ée] civile|\brc\b/i },
  { name: "Attestation de vigilance URSSAF", match: /vigilance|urssaf/i },
  { name: "Extrait Kbis ou du registre national des entreprises", match: /k-?bis|registre|\brne\b/i },
];
export const missingDocs = (names: string[]) => SUBCONTRACTOR_DOCS.filter((d) => !names.some((n) => d.match.test(n))).map((d) => d.name);
