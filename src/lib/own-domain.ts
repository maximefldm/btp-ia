/** Nom de domaine de BTP IA : app.btpia.eu pour l'application, btpia.eu pour le site vitrine, hébergé ailleurs. */
const OWN = "btpia.eu";

/** Adresse à nous, même si APP_URL en indique encore une autre : jamais celle d'un artisan. */
export const isOwnDomain = (host: string) => host === OWN || host.endsWith(`.${OWN}`);
