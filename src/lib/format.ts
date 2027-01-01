/** Sans centimes, pour les indicateurs et les graphiques. */
export const euros0 = (cents: number) => (cents / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
/** Arrondi au centime, symétrique : un avoir vaut exactement l'opposé de la facture (Math.round arrondit -0,5 vers 0). */
export const roundCents = (n: number) => Math.sign(n) * Math.round(Math.abs(n)) || 0;
export const euros = (cents: number | null | undefined) =>
  cents == null ? "—" : (cents / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR" });

export const dateFr = (d: string | Date | null | undefined, opts: Intl.DateTimeFormatOptions = { day: "2-digit", month: "2-digit", year: "numeric" }) => {
  if (!d) return "—";
  const date = typeof d === "string" ? new Date(d.length === 10 ? d + "T12:00:00" : d) : d;
  return date.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", ...opts });
};
/** « le 24/12/2026 » ou « du 24/12/2026 au 28/12/2026 ». */
export const periodFr = (from: string | null | undefined, to: string | null | undefined) => (!to || from === to ? `le ${dateFr(from)}` : `du ${dateFr(from)} au ${dateFr(to)}`);
/** Période d'un chantier ou d'une tâche, sans « — → — » quand rien n'est fixé. */
export const datesFr = (from: string | null | undefined, to: string | null | undefined) => (from || to ? `${dateFr(from)} → ${dateFr(to)}` : "dates à fixer");
export const qtyFr = (n: number) => n.toLocaleString("fr-FR", { maximumFractionDigits: 3 });
export const dateTimeFr = (d: string | Date | null | undefined) =>
  d ? new Date(d).toLocaleString("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—";

export const SITE_STATUS: Record<string, { label: string; tone: Tone }> = {
  draft: { label: "Brouillon", tone: "gray" },
  planned: { label: "Planifié", tone: "blue" },
  in_progress: { label: "En cours", tone: "green" },
  paused: { label: "En pause", tone: "gray" },
  delayed: { label: "En retard", tone: "red" },
  completed: { label: "Terminé", tone: "gray" },
  archived: { label: "Archivé", tone: "gray" },
};
export const TASK_STATUS: Record<string, { label: string; tone: Tone }> = {
  todo: { label: "À faire", tone: "gray" },
  in_progress: { label: "En cours", tone: "blue" },
  blocked: { label: "Bloquée", tone: "red" },
  done: { label: "Terminée", tone: "green" },
  validated: { label: "Validée", tone: "green" },
  cancelled: { label: "Annulée", tone: "gray" },
};
export const QUOTE_STATUS: Record<string, { label: string; tone: Tone }> = {
  draft: { label: "Brouillon", tone: "gray" },
  sent: { label: "Envoyé", tone: "amber" },
  accepted: { label: "Accepté", tone: "green" },
  refused: { label: "Refusé", tone: "red" },
  expired: { label: "Expiré", tone: "gray" },
};
export const DEFECT_STATUS: Record<string, { label: string; tone: Tone }> = {
  suggested: { label: "À confirmer", tone: "blue" },
  open: { label: "À reprendre", tone: "red" },
  fixed: { label: "Repris, à vérifier", tone: "amber" },
  verified: { label: "Vérifié", tone: "green" },
  dismissed: { label: "Écarté", tone: "gray" },
};
export const DEFECT_SEVERITY: Record<number, string> = { 1: "Grave", 2: "À reprendre", 3: "Mineur" };
export const INVOICE_STATUS: Record<string, { label: string; tone: Tone }> = {
  draft: { label: "Brouillon", tone: "gray" },
  issued: { label: "Émise", tone: "amber" },
  partially_paid: { label: "Partiellement payée", tone: "amber" },
  paid: { label: "Payée", tone: "green" },
  cancelled: { label: "Annulée", tone: "gray" },
};
/** Un avoir n'est pas « payé » : il est déduit de la facture d'origine ou rendu au client. */
export const invoiceStatus = (i: { kind: string; status: string }): { label: string; tone: Tone } =>
  i.kind === "credit_note" && i.status !== "draft" ? (i.status === "paid" ? { label: "Soldé", tone: "green" } : { label: "À rembourser", tone: "amber" }) : INVOICE_STATUS[i.status] ?? { label: i.status, tone: "gray" };
/** Devis envoyé dont la date de validité est passée (le jour indiqué compte encore). */
export const quoteExpired = (q: { status: string; validUntil: string | null }) =>
  ["draft", "sent", "refused", "expired"].includes(q.status) && !!q.validUntil && q.validUntil < new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
export const quoteStatus = (q: { status: string; validUntil: string | null }): { label: string; tone: Tone } =>
  q.status === "sent" && quoteExpired(q) ? { label: "Validité dépassée", tone: "amber" } : QUOTE_STATUS[q.status] ?? { label: q.status, tone: "gray" };
export const ABSENCE_STATUS: Record<string, { label: string; tone: Tone }> = {
  requested: { label: "En attente", tone: "amber" },
  approved: { label: "Acceptée", tone: "green" },
  rejected: { label: "Refusée", tone: "red" },
};
export const INVOICE_KIND: Record<string, string> = { invoice: "Facture", deposit: "Acompte", progress: "Situation", final: "Facture finale", credit_note: "Avoir" };
/** Contrat d'un salarié. */
export const CONTRACT: Record<string, string> = { cdi: "CDI", cdd: "CDD", apprentice: "Alternant ou apprenti", temp: "Intérimaire", intern: "Stagiaire" };
export const ABSENCE_TYPE: Record<string, string> = { absence: "Absence", leave: "Congé", sick: "Maladie", training: "Formation" };
export type Tone = "gray" | "blue" | "green" | "red" | "amber";

export const PO_STATUS_LABEL: Record<string, { label: string; tone: Tone }> = {
  draft: { label: "Brouillon", tone: "gray" },
  requested: { label: "Demandée", tone: "amber" },
  approved: { label: "Validée", tone: "blue" },
  ordered: { label: "Commandée", tone: "blue" },
  partially_delivered: { label: "Livrée en partie", tone: "amber" },
  delivered: { label: "Livrée", tone: "green" },
  closed: { label: "Clôturée, reste annulé", tone: "gray" },
  cancelled: { label: "Annulée", tone: "gray" },
};

export const bytesFr = (n: number) =>
  n < 1024 * 1024 ? `${Math.round(n / 1024)} Ko` : n < 1024 ** 3 ? `${(n / 1024 / 1024).toFixed(1).replace(".", ",")} Mo` : `${(n / 1024 ** 3).toFixed(2).replace(".", ",")} Go`;
export const intFr = (n: number) => new Intl.NumberFormat("fr-FR").format(n);
export const SUB_STATUS: Record<string, { label: string; tone: Tone }> = {
  trialing: { label: "Essai", tone: "blue" },
  active: { label: "Active", tone: "green" },
  past_due: { label: "Impayé", tone: "amber" },
  cancelled: { label: "Résiliée", tone: "gray" },
};
export const TICKET_KINDS = { problem: "Problème", question: "Question", idea: "Idée" } as const;
export type TicketKind = keyof typeof TICKET_KINDS;
export const TICKET_STATUS: Record<string, { label: string; tone: Tone }> = {
  open: { label: "Ouvert", tone: "amber" },
  answered: { label: "Répondu", tone: "blue" },
  closed: { label: "Fermé", tone: "gray" },
};
/** État d'une demande d'accès support. */
export function grantState(g: { approvedAt: Date | null; refusedAt: Date | null; revokedAt: Date | null; expiresAt: Date | null }): { label: string; tone: Tone; active: boolean; pending: boolean } {
  if (g.refusedAt) return { label: "Refusé", tone: "gray", active: false, pending: false };
  if (g.revokedAt) return { label: "Révoqué", tone: "gray", active: false, pending: false };
  if (!g.approvedAt) return { label: "En attente", tone: "amber", active: false, pending: true };
  if (g.expiresAt && g.expiresAt > new Date()) return { label: "En cours", tone: "green", active: true, pending: false };
  return { label: "Expiré", tone: "gray", active: false, pending: false };
}
export const PROSPECT_STATUS: Record<string, { label: string; tone: Tone }> = {
  new: { label: "Nouveau", tone: "gray" },
  contacted: { label: "Contacté", tone: "blue" },
  replied: { label: "A répondu", tone: "amber" },
  meeting: { label: "Rendez-vous", tone: "amber" },
  converted: { label: "Client", tone: "green" },
  refused: { label: "Refus", tone: "gray" },
  unsubscribed: { label: "Opposition", tone: "red" },
};
export const TOUCH_CHANNEL: Record<string, string> = { email: "Email", phone: "Appel", linkedin: "LinkedIn", whatsapp: "WhatsApp", meeting: "Rendez-vous", note: "Note", form: "Demande" };
export const PROSPECT_SOURCE: Record<string, string> = { manual: "Ajouté à la main", import: "Import", referral: "Recommandation", website: "Page de demande", ai: "Assistant", meta: "Facebook / Instagram", google: "Google", leboncoin: "Leboncoin", platform: "Plateforme", facebook_group: "Groupe Facebook", tender: "Appel d'offres public" };
export const JOB_AD_SOURCE: Record<string, string> = { boamp: "Appel d'offres public", leboncoin: "Leboncoin", platform: "Plateforme" };
export const AD_CHANNEL: Record<string, string> = { meta: "Facebook et Instagram", google: "Recherche Google", leboncoin: "Leboncoin", facebook_group: "Groupes Facebook" };
export const AD_STATUS: Record<string, { label: string; tone: Tone }> = {
  draft: { label: "Brouillon", tone: "gray" },
  launching: { label: "Lancement en cours", tone: "amber" },
  active: { label: "En ligne", tone: "green" },
  paused: { label: "En pause", tone: "amber" },
  ended: { label: "Terminée", tone: "gray" },
  error: { label: "À vérifier", tone: "red" },
};

/** Valeur d'une simulation selon son unité. */
export const fmtMetric = (m: { value: number; unit: string }) =>
  m.unit === "cents"
    ? new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(m.value / 100)
    : m.unit === "percent"
      ? `${String(m.value).replace(".", ",")} %`
      : m.unit === "months"
        ? m.value ? `${m.value} mois` : "—"
        : m.unit === "hours"
          ? `${m.value} h`
          : String(m.value);

/** Qualité, fournisseurs, matériaux, fin de chantier, litiges, risques et vigie : mêmes mots dans le journal et sur la fiche chantier. */
const FOLLOWUP_LABEL: Record<string, string> = {
  "photos.compared": "Photos comparées par l'IA",
  "photos.comparison_reviewed": "Comparaison de photos relue",
  "zone.saved": "Endroit à suivre enregistré",
  "zone.deleted": "Endroit à suivre supprimé",
  "zone.created": "Zone créée",
  "zone.updated": "Zone modifiée",
  "zone.progress_declared": "Avancement d'une zone déclaré",
  "zone.items_linked": "Éléments rangés dans une zone",
  "zone.items_unlinked": "Éléments retirés d'une zone",
  "twin.zones_linked": "Pièces du plan reliées au jumeau",
  "material.placed": "Matériau posé noté",
  "material.removed": "Matériau posé retiré",
  "equipment.recorded": "Équipement posé noté",
  "equipment.updated": "Équipement posé modifié",
  "building.created": "Passeport du bâtiment créé",
  "building.updated": "Passeport du bâtiment modifié",
  "building.deleted": "Passeport du bâtiment supprimé",
  "building.site_linked": "Chantier rattaché à un passeport",
  "building.site_unlinked": "Chantier détaché d'un passeport",
  "building.shared": "Lien vers le passeport créé",
  "building.link_revoked": "Lien du passeport coupé",
  "building.event_removed": "Ligne retirée du passeport",
  "building.intervention_added": "Intervention notée dans le passeport",
  "building.care_added": "Entretien noté dans le passeport",
  "building.breakdown_added": "Panne notée dans le passeport",
  "building.diagnostic_added": "Diagnostic noté dans le passeport",
  "building.change_added": "Modification notée dans le passeport",
  "building.other_added": "Ligne ajoutée au passeport",
  "company.call_notes_updated": "Écriture des appels entre collègues réglée",
  "capture.created": "Fiche « Montrer et dire » gardée",
  "capture.updated": "Texte d'une fiche corrigé",
  "capture.deleted": "Fiche « Montrer et dire » supprimée",
  "capture.understood": "Fiche analysée par l'IA",
  "capture.failed": "Analyse d'une fiche non aboutie",
  "capture.reported": "Compte rendu rangé dans les documents",
  "zone.photos_set": "Photos rangées par endroit",
  "suppliers.compared": "Fournisseurs comparés",
  "supplier.chosen": "Fournisseur choisi",
  "supplier.reviewed": "Livraison notée",
  "supplier_prices.added": "Prix fournisseur ajouté",
  "surplus.declared": "Surplus de matériaux noté",
  "surplus.transfer_proposed": "Transfert de matériaux proposé",
  "surplus.transfer_refused": "Transfert de matériaux refusé",
  "surplus.returned_to_depot": "Surplus rendu au dépôt",
  "surplus.returned_to_supplier": "Surplus repris par le fournisseur",
  "surplus.given": "Surplus donné",
  "surplus.thrown": "Surplus jeté",
  "surplus.transferred": "Surplus transféré à un chantier",
  "waste.recorded": "Évacuation de déchets notée",
  "waste.proof_added": "Justificatif de déchets ajouté",
  "equipment.removed": "Équipement posé retiré",
  "handover.updated": "Dossier de fin de chantier modifié",
  "handover.delivered": "Dossier de fin de chantier remis",
  "handover.link_renewed": "Nouveau lien vers le dossier de fin de chantier",
  "handover.link_revoked": "Lien du dossier de fin de chantier coupé",
  "handover.reopened": "Dossier de fin de chantier rouvert",
  "dispute.opened": "Litige ouvert",
  "dispute.viewed": "Dossier consulté",
  "dispute.items_added": "Éléments versés au dossier",
  "dispute.item_removed": "Élément retiré du dossier",
  "dispute.note_added": "Version de l'entreprise ajoutée",
  "dispute.summarized": "Résumé enregistré",
  "dispute.exported": "Dossier exporté en PDF",
  "dispute.closed": "Litige clos",
  "dispute.reopened": "Litige rouvert",
  "risk.detected": "Risque à venir repéré",
  "risk.planned": "Tâche créée pour un risque",
  "risk.accepted": "Risque pris en charge",
  "risk.dismissed": "Risque écarté",
  "risk.reopened": "Risque rouvert",
  "regulation.added": "Texte officiel ajouté",
  "regulation.followed": "Suite donnée à un texte officiel",
  "regulation.removed": "Texte officiel retiré",
};
const ACTION_EXACT: Record<string, string> = {
  "connect.order_requested": "Appareil demandé", "connect.order_approved": "Demande d'appareil acceptée", "connect.order_refused": "Demande d'appareil refusée", "connect.order_waiting": "Intérêt noté pour un appareil", "connect.order_cancelled": "Commande d'appareil annulée", "connect.order_received": "Appareil reçu",
  "connect.payment_opened": "Paiement d'un appareil ouvert", "platform.connect_bought": "Appareil envoyé par BTP IA", "platform.connect_refunded": "Appareil remboursé par BTP IA",
  ...FOLLOWUP_LABEL,
  "absence.requested": "Absence demandée",
  "absence.updated": "Absence modifiée",
  "absence.approved": "Absence acceptée",
  "absence.rejected": "Absence refusée",
  "absence.sick_declared": "Arrêt maladie déclaré",
  "absence.acknowledged": "Arrêt maladie vu par un responsable",
  "absence.proof_added": "Justificatif d'arrêt reçu",
  "time.auto_closed": "Pointage oublié, arrêté automatiquement",
  "time.confirmed": "Heure de fin confirmée",
  "quote.extended": "Devis prolongé",
  "quote.withdrawn": "Rétractation du client sur un devis signé",
  "quote.renewal_requested": "Mise à jour du devis demandée par le client",
  "purchase_order.closed": "Commande clôturée, reste annulé",
  "purchase_order.rescheduled": "Date de livraison modifiée",
  "company.auto_send_updated": "Envois automatiques modifiés",
  "site.client_updates_changed": "Point au client : réglage modifié",
  "subcontractor.document_expiring": "Attestation de sous-traitant à renouveler",
  "purchase_order.reopened": "Commande rouverte",
  "ai.action_proposed": "Action proposée par l'IA, en attente de validation",
  "ai.action_executed": "Action exécutée par l'IA",
  "ai.action_rejected": "Action de l'IA refusée",
  "billing.subscription_synced": "Abonnement synchronisé",
  "platform.trial_changed": "Fin de l'essai modifiée par BTP IA",
  "billing.link_sent": "Lien d'abonnement envoyé au patron",
  "billing.payment_opened": "Paiement de l'abonnement ouvert",
  "payments.settings_updated": "Réglages du paiement en ligne modifiés",
  "payments.account_created": "Compte de paiement créé chez Stripe",
  "payment.excess_refunded": "Trop-perçu rendu au client",
  "invoice.reminder_sent": "Relance de facture envoyée",
  "invoice.notice_sent": "Mise en demeure envoyée",
  "site.replanned": "Planning recalculé",
  "site.tasks_chained": "Tâches reliées entre elles",
  "invoice.reminders_paused": "Relances suspendues (le client a répondu)",
  "invoice.reminders_resumed": "Relances réactivées",
  "site.prepared_from_quote": "Chantier préparé depuis le devis",
  "automation.run": "Automatisation exécutée",
  "inbox.received": "Message client reçu",
  "prospect.lead_received": "Nouvelle demande reçue",
  "quote.variant_closed": "Devis : autre variante retenue",
  "defect.suggested": "Défauts repérés par l'IA, à confirmer",
  "photo.inspected": "Photo contrôlée par l'IA, aucun défaut repéré",
  "progress.suggested": "Avancement estimé d'après les photos, à confirmer",
  "progress.applied": "Avancement confirmé d'après les photos",
  "progress.dismissed": "Estimation d'avancement écartée",
  "defect.placed": "Défaut placé sur le plan",
  "land.studied": "Étude préliminaire de terrain",
  "land.deleted": "Étude de terrain supprimée",
  "render.created": "Projection du projet créée par l'IA",
  "site.auto_planned": "Tâches datées automatiquement",
  "job_ad.answered": "Réponse à une annonce de travaux",
  "job_ad.dismissed": "Annonce de travaux écartée",
  "google_review.answered": "Réponse à un avis Google",
  "google_review.reply_deleted": "Réponse à un avis Google supprimée",
  "google_review.settings_updated": "Réglages des avis Google modifiés",
  "social_post.saved": "Publication réseaux sociaux enregistrée",
  "social_post.scheduled": "Publication réseaux sociaux programmée",
  "social_post.unscheduled": "Publication réseaux sociaux déprogrammée",
  "social_post.published": "Publication en ligne sur un réseau social",
  "social_post.retried": "Publication réseaux sociaux renvoyée",
  "social_post.skipped": "Publication laissée de côté sur un réseau",
  "social_post.deleted": "Publication réseaux sociaux supprimée",
  "social_post.page_selected": "Page des réseaux sociaux choisie",
  "ad.launched": "Publicité mise en ligne",
  "ad.paused": "Publicité mise en pause",
  "ad.resumed": "Publicité relancée",
  "ad.published": "Annonce déposée",
};
const ACTION_ENTITY: Record<string, string> = {
  ai: "IA", agent: "Agent", automation: "Automatisation", billing: "Abonnement", client: "Client", quote: "Devis", invoice: "Facture",
  site: "Chantier", task: "Tâche", worker: "Salarié", absence: "Absence", alert: "Alerte", document: "Document", photo: "Photo",
  expense: "Dépense", payment: "Paiement", purchase: "Commande", order: "Commande", stock: "Stock", equipment: "Matériel",
  message: "Message", inbox: "Boîte de réception", appointment: "Rendez-vous", timesheet: "Pointage", brief: "Brief", report: "Rapport",
  connection: "Connexion", einvoice: "Facture électronique", user: "Utilisateur", company: "Entreprise", supplier: "Fournisseur", prospect: "Prospect", takeoff: "Métré", defect: "Défaut", ad: "Publicité",
};
const ACTION_VERB: Record<string, string> = {
  created: "créé", updated: "modifié", deleted: "supprimé", sent: "envoyé", issued: "émise", paid: "payée", accepted: "accepté",
  refused: "refusé", rejected: "refusé", approved: "validé", completed: "terminé", blocked: "bloqué", status_changed: "changement de statut",
  resolved: "résolue", raised: "levée", generated: "généré", synced: "synchronisé", received: "reçu", classified: "classé",
  proposed: "proposé", executed: "exécuté", shifted: "décalé", assigned: "affecté", reminder_sent: "relance envoyée", analyzed: "analysé",
  reported: "signalé", confirmed: "confirmé", dismissed: "écarté", fixed: "repris", verified: "vérifié", reopened: "rouvert",
};
/** Traduit un code d'événement technique (« invoice.sent ») en libellé lisible. */
export function actionLabel(code: string): string {
  if (ACTION_EXACT[code]) return ACTION_EXACT[code];
  const [entity, ...rest] = code.split(".");
  const verb = rest.join("_");
  const e = ACTION_ENTITY[entity] ?? entity;
  const v = ACTION_VERB[verb] ?? verb.replace(/_/g, " ");
  return v ? `${e} : ${v}` : e;
}

export const EXPERT_KINDS: Record<string, string> = {
  structure: "Étude de structure",
  soil: "Étude de sol",
  thermal: "Étude thermique",
  fluids: "Étude fluides et réseaux",
  survey: "Relevé de géomètre",
  other: "Demande d'étude",
};
export const EXPERT_STATUS: Record<string, { label: string; tone: "gray" | "blue" | "green" | "amber" | "red" }> = {
  prepared: { label: "À transmettre", tone: "amber" },
  sent: { label: "Envoyé", tone: "blue" },
  answered: { label: "Réponse reçue", tone: "green" },
  revoked: { label: "Lien coupé", tone: "gray" },
};

export const VISIBILITY_LABEL: Record<string, string> = { internal: "Interne", shared: "Partagé sous-traitants", client: "Visible client" };

/** Historique d'un chantier : le journal garde des codes, l'écran affiche une phrase. */
/** Catégories de documents que l'on choisit soi-même. */
export const DOC_CATEGORY: Record<string, string> = { photo: "Photo", video: "Vidéo", plan: "Plan", contract: "Contrat", report: "Rapport", file: "Autre" };
export const HISTORY_LABEL: Record<string, string> = {
  ...FOLLOWUP_LABEL,
  "document.original_received": "Original reçu",
  "site.created": "Chantier créé",
  "site.client_updates_changed": "Point au client : réglage modifié",
  "purchase_order.rescheduled": "Date de livraison modifiée",
  "site.measures_added": "Cotes ajoutées",
  "site.measure_removed": "Cote retirée",
  "site.updated": "Fiche modifiée",
  "site.status_changed": "Statut modifié",
  "site.prepared_from_quote": "Chantier préparé depuis le devis",
  "site.rescheduled": "Dates modifiées",
  "site.auto_planned": "Tâches datées automatiquement",
  "site.replanned": "Planning recalculé",
  "site.tasks_chained": "Tâches reliées entre elles",
  "site.workers_assigned": "Équipe affectée",
  "site.worker_unassigned": "Personne retirée de l'équipe",
  "site.setup_updated": "Fiche de démarrage complétée",
  "site.incident_reported": "Incident signalé",
  "site.blocker_reported": "Blocage signalé",
  "site.change_request_reported": "Demande du client notée",
  "site.report_reported": "Compte rendu ajouté",
  "site.note_reported": "Note ajoutée",
  "site.event_resolved": "Point du journal résolu",
  "site.archived": "Chantier archivé",
  "site.deleted": "Chantier supprimé",
  "site.restored": "Chantier rétabli",
  "progress.suggested": "Avancement proposé d'après les photos",
  "progress.applied": "Avancement confirmé",
  "progress.dismissed": "Avancement proposé écarté",
  "defect.suggested": "Défaut possible repéré sur une photo",
  "photo.inspected": "Photo contrôlée",
  "expert.prepared": "Dossier préparé pour un bureau d'études",
  "expert.sent": "Dossier envoyé au bureau d'études",
  "expert.answered": "Réponse du bureau d'études reçue",
  "expert.revoked": "Lien du bureau d'études coupé",
  "task.created": "Tâche créée",
  "task.updated": "Tâche modifiée",
  "task.rescheduled": "Dates modifiées",
  "task.todo": "Remise à faire",
  "task.in_progress": "Démarrée",
  "task.blocked": "Bloquée",
  "task.done": "Terminée",
  "task.validated": "Validée",
  "task.cancelled": "Annulée",
  "task.commented": "Commentaire ajouté",
  "task.proof_added": "Preuve de réalisation ajoutée",
  "task.file_added": "Fichier ajouté",
  "document.added": "Fichier ajouté",
  "document.updated": "Fiche modifiée",
  "document.version_added": "Nouvelle version",
  "document.commented": "Commentaire ajouté",
  "document.annotated": "Photo annotée",
  "document.deleted": "Supprimé",
  "document.filed": "Classé dans un chantier",
  "site.checked": "Contrôle lancé",
  "site.compare_started": "Lecture des documents par l'IA",
  "site.documents_compared": "Documents comparés",
  "finding.confirmed": "Point du contrôle confirmé",
  "finding.dismissed": "Point du contrôle écarté",
  "finding.resolved": "Point du contrôle réglé",
  "finding.reopened": "Point du contrôle rouvert",
  "finding.planned": "Tâche créée pour un point du contrôle",
  "extra_work.reported": "Travail en plus noté",
  "extra_work.quoted": "Avenant préparé",
};
