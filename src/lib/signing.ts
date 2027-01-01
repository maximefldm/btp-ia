import { addDays, nextWorkday } from "./workdays";

/** Dernier jour pour se rétracter : 14 jours après la signature, reporté au premier jour ouvré (C. conso. L221-18 et L221-19). */
export const withdrawalEnd = (signedOn: string) => nextWorkday(addDays(signedOn, 14));
/** Contrat signé hors des locaux de l'entreprise : aucun paiement avant la fin d'un délai de 7 jours, celui de la signature non compté (C. conso. L221-10). */
export const firstPayment = (signedOn: string) => addDays(signedOn, 8);

/** Où et comment un particulier signe : seul le premier cas interdit d'encaisser tout de suite. */
export const SIGNING_PLACES = [
  { value: "home", label: "Chez lui, ou le jour de ma visite" },
  { value: "remote", label: "Plus tard à distance, ou dans mes locaux" },
  { value: "urgent", label: "Dépannage urgent qu'il a demandé" },
] as const;
const parisDay = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
/** Premier jour où l'acompte peut être payé. Sans précision, on applique la règle la plus stricte. */
export const depositFrom = (q: { acceptedAt: Date | null; signingPlace: string | null }, clientKind: string) => {
  const signed = parisDay(q.acceptedAt ?? new Date());
  return clientKind === "individual" && (q.signingPlace ?? "home") === "home" ? firstPayment(signed) : signed;
};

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
