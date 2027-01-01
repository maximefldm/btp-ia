/** Compte ouvert dans la page (`utilisateur:entreprise`), posé par le bandeau de synchronisation. Vide sur les pages publiques. */
let owner: string | null = null;
export const currentOwner = () => owner;
export const setOwner = (v: string | null) => void (owner = v);

/** Heure du serveur à laquelle les données affichées ont été lues : sert à repérer un changement fait depuis par un collègue. */
let seen: string | null = null;
export const seenAt = () => seen;
export const setSeen = (v: string | null) => void (seen = v);
