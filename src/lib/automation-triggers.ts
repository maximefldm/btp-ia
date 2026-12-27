/** Événements utilisables comme déclencheurs d'automatisation (noms réellement émis par l'application). */
export const AUTOMATION_TRIGGERS = [
  { key: "client.created", label: "Nouveau client" },
  { key: "prospect.lead_received", label: "Nouvelle demande reçue (publicité, Leboncoin, page de demande)" },
  { key: "site.created", label: "Nouveau chantier" },
  { key: "quote.sent", label: "Devis envoyé" },
  { key: "quote.accepted", label: "Devis accepté" },
  { key: "quote.refused", label: "Devis refusé" },
  { key: "quote.renewal_requested", label: "Mise à jour d'un devis expiré demandée par le client" },
  { key: "invoice.created", label: "Facture créée" },
  { key: "invoice.issued", label: "Facture émise" },
  { key: "invoice.overdue", label: "Facture en retard (J+7, J+14)" },
  { key: "payment.received", label: "Paiement partiel reçu" },
  { key: "invoice.paid", label: "Facture soldée" },
  { key: "task.done", label: "Tâche terminée" },
  { key: "task.blocked", label: "Tâche bloquée" },
  { key: "site.late", label: "Retard de chantier détecté" },
  { key: "site.late_risk", label: "Retard prévisible (au rythme actuel)" },
  { key: "defect.reported", label: "Défaut signalé" },
  { key: "defect.suggested", label: "Défauts repérés par l'IA sur une photo" },
  { key: "site.blocker_reported", label: "Blocage signalé sur un chantier" },
  { key: "site.incident_reported", label: "Incident signalé" },
  { key: "site.change_request_reported", label: "Demande de modification du client" },
  { key: "absence.requested", label: "Absence demandée par un salarié" },
  { key: "absence.created", label: "Absence enregistrée ou acceptée" },
  { key: "stock.low", label: "Stock insuffisant" },
  { key: "delivery.delayed", label: "Livraison en retard" },
  { key: "expense.unusual", label: "Dépense inhabituelle" },
  { key: "document.added", label: "Nouveau document" },
  { key: "document.version_added", label: "Nouvelle version d'un document ou d'un plan" },
  { key: "photo.added", label: "Nouvelle photo" },
  { key: "message.posted", label: "Nouveau message" },
  { key: "appointment.created", label: "Rendez-vous créé" },
  { key: "site.rescheduled", label: "Modification de planning (chantier décalé)" },
  { key: "site.status_changed", label: "Statut de chantier modifié (démarré, terminé…)" },
  { key: "inbox.received", label: "Message client reçu (email, WhatsApp, SMS, appel)" },
  { key: "finding.detected", label: "Incohérence repérée sur un chantier" },
  { key: "extra_work.detected", label: "Travail en plus repéré, peut-être hors devis" },
] as const;

export const TRIGGER_KEYS = AUTOMATION_TRIGGERS.map((t) => t.key) as string[];

/** Lectures utilisables comme étape : leur résultat ({{result.…}}) sert à l'étape suivante. */
export const AUTOMATION_READS = ["delivery_impact", "absence_replacements", "plan_change_impact", "restock_need", "document_match"];
