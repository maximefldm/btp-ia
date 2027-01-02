/** Catégories de notifications proposées dans les préférences (un type technique → une catégorie). */
export const NOTIFICATION_CATEGORIES = [
  { key: "sites", label: "Chantiers, incidents et planning", types: ["incident", "site_blocker", "risks", "surplus", "planning", "assignment"] },
  { key: "messages", label: "Messages qui vous sont adressés", types: ["message"] },
  { key: "calls", label: "Appels de vos collègues", types: ["call"] },
  { key: "tasks", label: "Tâches", types: ["task", "task_blocked"] },
  { key: "hr", label: "Absences et pointages", types: ["absence", "time"] },
  { key: "prospecting", label: "Prospection : annonces de travaux, demandes et publicités", types: ["lead", "ad"] },
  { key: "reviews", label: "Avis Google : nouveaux avis et réponses", types: ["review"] },
  { key: "social", label: "Réseaux sociaux : publications en ligne, à faire ou refusées", types: ["social"] },
  { key: "billing", label: "Devis, factures et paiements", types: ["quote_accepted", "quote_refused", "invoice_paid", "quote_renewal", "invoice_difficulty", "reminder_draft"] },
  { key: "ai", label: "IA : brief du jour, conseils de l'assistant, agents et automatisations", types: ["daily_brief", "agents.report", "automation", "assistant_tip"] },
  { key: "support", label: "Support BTP IA et accès à vos données", types: ["support_reply", "support_access", "support_access_request", "support_ticket"] },
  { key: "devices", label: "Appareils connectés : mesures, alertes et commandes", types: ["device", "device_order"] },
  { key: "other", label: "Autres", types: [] },
] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number]["key"];

export function categoryOf(type: string): NotificationCategory {
  return NOTIFICATION_CATEGORIES.find((c) => (c.types as readonly string[]).includes(type))?.key ?? "other";
}
