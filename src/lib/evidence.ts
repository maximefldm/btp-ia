/** Litiges et preuves : vocabulaire partagé. */
export const EVIDENCE_KINDS = {
  quote: "Devis", invoice: "Facture", payment: "Paiement", reminder: "Relance", contract: "Contrat", document: "Document", photo: "Photo", report: "Compte rendu", message: "Message", mail: "Message reçu",
  delivery: "Livraison", time: "Présence", task: "Travaux", event: "Fait signalé", defect: "Réserve", validation: "Validation", change: "Modification", comment: "Remarque",
} as const;
export type EvidenceKind = keyof typeof EVIDENCE_KINDS;
export const EVIDENCE_KEYS = Object.keys(EVIDENCE_KINDS) as [EvidenceKind, ...EvidenceKind[]];

export const NATURES = {
  fact: { label: "Enregistré", tone: "green" as const, hint: "Écrit dans BTP IA à cette date, avec son auteur." },
  interpretation: { label: "Interprétation", tone: "amber" as const, hint: "Lecture d'une personne ou de l'IA : à démontrer." },
};
export type EvidenceNature = keyof typeof NATURES;

export const EVIDENCE_LIMIT = "Ce dossier rassemble ce qui est enregistré. Il ne garantit pas l'issue d'un litige : faites-le relire par un avocat ou votre protection juridique.";
