/**
 * RGPD : durées de conservation réglables et registre des traitements.
 * Bornes tirées des recommandations de la CNIL (géolocalisation : 2 mois, 1 an si elle sert de preuve d'intervention ;
 * enregistrements d'appels : 6 mois au plus ; journaux : 6 mois à 1 an, 3 ans au plus).
 */
export const RETENTION = {
  geo: { label: "Position GPS des appareils connectés", days: 60, min: 1, max: 365, note: "Les heures restent, seule la position est effacée. 2 mois en général, 1 an si elle sert à prouver une intervention." },
  calls: { label: "Transcriptions d'appels", days: 180, min: 1, max: 180, note: "Appels des clients et appels entre collègues écrits avec leur accord. 6 mois au maximum. Le brief reste un an." },
  inbox: { label: "Emails, SMS et WhatsApp reçus ou envoyés", days: 1095, min: 90, max: 1825, note: "La copie dans BTP IA seulement, pas celle de votre boîte mail." },
  ai: { label: "Conversations avec l'assistant IA", days: 365, min: 7, max: 1095, note: "Comptées depuis le dernier message." },
  captures: { label: "Paroles transcrites sur le chantier et en réunion", days: 365, min: 30, max: 1095, note: "Le résumé et les actions restent, pas les phrases dites. Le son n'est jamais gardé." },
} as const;
export type RetentionKey = keyof typeof RETENTION;
export const RETENTION_KEYS = Object.keys(RETENTION) as RetentionKey[];
export const retentionDays = (s: { retention?: Partial<Record<RetentionKey, number>> }, k: RetentionKey) => Math.min(RETENTION[k].max, Math.max(RETENTION[k].min, s.retention?.[k] ?? RETENTION[k].days));

/** Durées fixes, en jours. */
export const LOG_IP_DAYS = 365;
export const LOG_DAYS = 3 * 365;
export const HISTORY_DAYS = 365; // notifications, briefs, exécutions d'agents et d'automatisations
export const CLOSURE_DAYS = 30;

export const duration = (days: number) => (days % 365 === 0 ? `${days / 365} an${days > 365 ? "s" : ""}` : days >= 60 && days % 30 === 0 ? `${days / 30} mois` : `${days} jour${days > 1 ? "s" : ""}`);

/**
 * Registre des traitements de l'entreprise (article 30), prérempli avec ce que fait l'application.
 * L'entreprise reste responsable de le relire et d'y ajouter ses traitements hors BTP IA.
 */
export function registry(s: { retention?: Partial<Record<RetentionKey, number>> }) {
  const d = (k: RetentionKey) => duration(retentionDays(s, k));
  return [
    { name: "Clients et chantiers", purpose: "Suivre les clients et réaliser les travaux", basis: "Contrat", people: "Clients", data: "Nom, coordonnées, adresse du chantier, échanges, photos", keep: "Durée de la relation, puis selon vos obligations (garantie décennale : 10 ans)" },
    { name: "Devis, factures et comptabilité", purpose: "Facturer et tenir la comptabilité", basis: "Obligation légale", people: "Clients, fournisseurs", data: "Identité, adresse, prestations, montants, paiements", keep: "10 ans" },
    { name: "Équipes, planning et absences", purpose: "Organiser le travail et préparer la paie", basis: "Contrat de travail et obligation légale", people: "Salariés, sous-traitants", data: "Nom, coordonnées, métier, affectations, dates et nature des absences (jamais le motif d'un arrêt maladie)", keep: "Durée du contrat, puis selon vos obligations sociales" },
    { name: "Pointage des heures", purpose: "Compter le temps de travail et les coûts", basis: "Obligation légale", people: "Salariés", data: "Heures, chantier", keep: `Heures : selon vos obligations sociales.` },
    { name: "Boîte de réception et téléphone", purpose: "Répondre aux demandes des clients", basis: "Intérêt légitime ou mesures avant contrat", people: "Clients, prospects, appelants", data: "Emails, SMS, WhatsApp, numéro, transcription et résumé des appels", keep: `Messages : ${d("inbox")}. Appels : ${d("calls")}` },
    { name: "Prospection", purpose: "Trouver de nouveaux chantiers", basis: "Consentement ou réponse à une demande", people: "Prospects", data: "Nom, coordonnées, accord daté, échanges, refus", keep: "3 ans après le dernier contact ; l'empreinte d'un refus est gardée pour le respecter" },
    { name: "Avis Google", purpose: "Lire les avis de la fiche Google et y répondre", basis: "Intérêt légitime", people: "Auteurs des avis", data: "Nom affiché, note et texte de l'avis, réponse", keep: "30 jours au plus sans relecture chez Google ; effacés dès que la fiche est débranchée" },
    { name: "Réseaux sociaux de l'entreprise", purpose: "Publier sur les pages de l'entreprise (Facebook, Instagram, LinkedIn)", basis: "Intérêt légitime, accord des personnes visibles et des clients pour les photos", people: "Clients dont le chantier est photographié, personnes visibles", data: "Texte et photos choisis par l'entreprise, sans position ni données de l'appareil", keep: "Dans l'application : selon votre choix. Sur le réseau : jusqu'à ce que vous supprimiez la publication" },
    { name: "Site web de l'entreprise", purpose: "Présenter l'entreprise et recevoir des demandes de devis", basis: "Mesures avant contrat, à la demande de la personne", people: "Visiteurs qui écrivent, clients dont le chantier est photographié avec leur accord", data: "Nom, téléphone, email, code postal, projet. Aucun cookie de suivi", keep: "3 ans après le dernier contact" },
    { name: "Messagerie interne et documents", purpose: "Partager les informations de chantier", basis: "Intérêt légitime", people: "Salariés, sous-traitants, clients", data: "Messages, photos, plans, documents", keep: "Durée du chantier, puis selon votre choix. Corbeille : 30 jours" },
    { name: "Appels entre collègues", purpose: "Se joindre pendant le travail", basis: "Intérêt légitime", people: "Salariés, sous-traitants", data: "Qui a appelé qui, date et durée, visibles des deux personnes seulement. Ni la voix ni l'image ne sont enregistrées", keep: "1 an" },
    { name: "Appels entre collègues mis par écrit", purpose: "Garder une trace de ce qui a été décidé et préparer les actions", basis: "Intérêt légitime, avec l'accord des deux personnes avant chaque appel écrit et le droit de refuser ou d'arrêter", people: "Salariés, sous-traitants", data: "Texte de la conversation, résumé, décisions et tâches, lus par les deux personnes seulement. Le son est transcrit puis oublié. Jamais utilisé pour évaluer quelqu'un", keep: `Texte : ${d("calls")}. Résumé : 1 an. Effacés plus tôt si l'une des deux le demande` },
    { name: "Dossiers transmis aux bureaux d'études", purpose: "Obtenir une étude technique pour un chantier", basis: "Intérêt légitime", people: "Bureaux d'études, géomètres", data: "Nom, email, demande et documents transmis", keep: `Lien : 30 jours. Trace : ${duration(LOG_DAYS)}` },
    { name: "Assistant IA", purpose: "Aider à gérer l'entreprise", basis: "Intérêt légitime", people: "Utilisateurs et personnes citées", data: "Questions, réponses et données utiles à la demande. La voix est transcrite puis oubliée par l'application", keep: `Conversations : ${d("ai")}` },
    { name: "Relevés de terrain et réunions", purpose: "Rendre compte d'un chantier et préparer la suite", basis: "Intérêt légitime, participants prévenus avant une réunion", people: "Salariés, sous-traitants, clients présents", data: "Texte dit ou écrit, photos, documents, résumé. Le son est transcrit puis oublié par l'application", keep: `Paroles : ${d("captures")}. Résumé et photos : comme les documents du chantier` },
    { name: "Passeports des bâtiments", purpose: "Transmettre au propriétaire ce qui a été fait et l'entretien à prévoir", basis: "Contrat", people: "Clients et propriétaires", data: "Adresse, travaux, matériaux, équipements, interventions", keep: "Durée des garanties (10 ans après réception), puis selon votre choix. Lien : 1 an" },
    { name: "Appareils connectés", purpose: "Suivre le matériel, l'ambiance et la sécurité des chantiers", basis: "Intérêt légitime, après information des personnes", people: "Salariés qui portent un appareil ou utilisent un matériel suivi, personnes passant devant une caméra", data: "Mesures, position du matériel, alertes, photos à intervalle réglé. Position d'une personne : seulement si elle déclenche une alerte", keep: `Position : ${d("geo")}. Relevés : ${duration(HISTORY_DAYS)}. Photos : comme les documents du chantier` },
    { name: "Sécurité et journal d'activité", purpose: "Protéger les comptes et retracer les actions", basis: "Intérêt légitime et obligation de sécurité", people: "Utilisateurs", data: "Identifiant, action, date, adresse IP, appareil", keep: `Adresse IP : ${duration(LOG_IP_DAYS)}. Journal : ${duration(LOG_DAYS)}` },
  ];
}
