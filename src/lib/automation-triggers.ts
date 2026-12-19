/** Événements utilisables comme déclencheurs d'automatisation (noms réellement émis par l'application). */
export const AUTOMATION_TRIGGERS = [
  { key: "client.created", label: "Nouveau client" },
  { key: "site.created", label: "Nouveau chantier" },
  { key: "quote.sent", label: "Devis envoyé" },
  { key: "quote.accepted", label: "Devis accepté" },
  { key: "quote.refused", label: "Devis refusé" },
  { key: "invoice.created", label: "Facture créée" },
  { key: "invoice.issued", label: "Facture émise" },
  { key: "invoice.overdue", label: "Facture en retard (J+7, J+14)" },
  { key: "payment.received", label: "Paiement partiel reçu" },
  { key: "invoice.paid", label: "Facture soldée" },
  { key: "task.done", label: "Tâche terminée" },
  { key: "task.blocked", label: "Tâche bloquée" },
  { key: "site.late", label: "Retard de chantier détecté" },
  { key: "site.blocker_reported", label: "Blocage signalé sur un chantier" },
  { key: "site.incident_reported", label: "Incident signalé" },
  { key: "site.change_request_reported", label: "Demande de modification du client" },
  { key: "absence.created", label: "Absence enregistrée" },
  { key: "stock.low", label: "Stock insuffisant" },
  { key: "delivery.delayed", label: "Livraison en retard" },
  { key: "document.added", label: "Nouveau document" },
  { key: "photo.added", label: "Nouvelle photo" },
  { key: "message.posted", label: "Nouveau message" },
  { key: "appointment.created", label: "Rendez-vous créé" },
  { key: "site.rescheduled", label: "Modification de planning (chantier décalé)" },
] as const;

export const TRIGGER_KEYS = AUTOMATION_TRIGGERS.map((t) => t.key) as string[];
