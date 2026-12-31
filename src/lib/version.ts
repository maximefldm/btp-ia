/**
 * Version du logiciel, écrite dans le Journal des paiements, l'aide et l'attestation fiscale.
 * Le premier chiffre change quand la façon d'enregistrer, protéger, garder ou archiver les paiements change : chaque client reçoit alors une nouvelle attestation.
 */
export const APP_VERSION = "1.0.0";

/** Numéro de licence d'une entreprise : tiré de son identifiant, il ne change jamais. */
export const licenseOf = (companyId: string) => `BTPIA-${companyId.replace(/-/g, "").slice(0, 12).toUpperCase().match(/.{4}/g)!.join("-")}`;
