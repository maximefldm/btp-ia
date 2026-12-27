import { addDays, nextWorkday } from "./workdays";

/** Dernier jour pour se rétracter : 14 jours après la signature, reporté au premier jour ouvré (C. conso. L221-18 et L221-19). */
export const withdrawalEnd = (signedOn: string) => nextWorkday(addDays(signedOn, 14));
/** Contrat signé hors des locaux de l'entreprise : aucun paiement avant 7 jours (C. conso. L221-10). */
export const firstPayment = (signedOn: string) => addDays(signedOn, 7);

export const SIGN_CHANNEL: Record<string, string> = { email: "Code reçu par email", sms: "Code reçu par SMS", account: "Connexion à l'espace client, sans code" };

export const SIGN_EVENT: Record<string, string> = {
  opened: "Devis ouvert",
  code_sent: "Code envoyé",
  code_failed: "Code refusé",
  code_ok: "Code vérifié",
  signed: "Devis signé",
  copy_sent: "Copie signée envoyée",
  withdrawn: "Rétractation du client",
  ack_sent: "Accusé de réception envoyé",
};

/** « marie.dupont@exemple.fr » devient « ma•••@exemple.fr », « 0612345678 » devient « •••• 78 ». */
export const maskContact = (c: string) => (c.includes("@") ? c.replace(/^(.{1,2}).*(@.*)$/, "$1•••$2") : `•••• ${c.replace(/\D/g, "").slice(-2)}`);
