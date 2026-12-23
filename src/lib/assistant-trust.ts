/** Confiance donnée à l'assistant, choisie par chacun à la première ouverture puis modifiable dans les paramètres. */
export const TRUST_KEYS = ["messages", "field", "company", "money"] as const;
export type TrustKey = (typeof TRUST_KEYS)[number];
export type AssistantTrust = Partial<Record<TrustKey, "auto" | "ask">>;

export const TRUST_LABELS: Record<TrustKey, { label: string; hint: string; preset: "auto" | "ask" }> = {
  messages: { label: "Messages à l'équipe", hint: "« Dis au patron que le chantier est terminé »", preset: "auto" },
  field: { label: "Travail du jour", hint: "Tâches, heures, problèmes, matériel", preset: "auto" },
  company: { label: "Chantiers, clients et équipes", hint: "Créer un chantier, changer des dates, affecter quelqu'un", preset: "ask" },
  money: { label: "Devis, factures et dépenses", hint: "Préparer seulement, rien ne part chez le client", preset: "ask" },
};
