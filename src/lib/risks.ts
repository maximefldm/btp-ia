import type { Permission } from "@/server/permissions/catalog";

/** Risques à venir : chaque alerte dit sur quelles données elle s'appuie, et si l'événement est probable ou déjà là. */
export type RiskCertainty = "probable" | "confirmed";
export interface RiskDatum { label: string; value: string; href?: string }
export const RISK_CERTAINTY = {
  probable: { label: "Probable", tone: "amber" as const, hint: "Projection à partir des données enregistrées. Rien n'est encore arrivé." },
  confirmed: { label: "Constaté", tone: "red" as const, hint: "L'événement a eu lieu : les données le montrent." },
};
export const RISK_LEVEL: Record<number, { label: string; tone: "red" | "amber" | "gray" }> = { 1: { label: "Élevé", tone: "red" }, 2: { label: "Moyen", tone: "amber" }, 3: { label: "Faible", tone: "gray" } };

export const RISK_RULES = {
  delay: { label: "Retard", need: null },
  budget: { label: "Dépassement de budget", need: "finance.read" },
  delivery: { label: "Livraison", need: "stock.read" },
  staff: { label: "Manque de personnel", need: "team.read" },
  equipment: { label: "Matériel indisponible", need: "stock.read" },
  margin: { label: "Rentabilité en baisse", need: "finance.read" },
  quote: { label: "Devis sans réponse", need: "quotes.read" },
  unpaid: { label: "Impayé", need: "invoices.read" },
  documents: { label: "Documents incohérents", need: null },
  conflict: { label: "Interventions en conflit", need: null },
} satisfies Record<string, { label: string; need: Permission | null }>;
export type RiskRule = keyof typeof RISK_RULES;

export interface RiskDraft {
  key: string;
  rule: RiskRule;
  siteId: string | null;
  certainty: RiskCertainty;
  level: 1 | 2 | 3;
  title: string;
  explanation: string;
  data: RiskDatum[];
  proposal: string;
  expectedOn?: string | null;
  /** Droit exigé quand il diffère de celui de la règle. */
  need?: Permission | null;
}
