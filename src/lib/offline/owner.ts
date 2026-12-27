/** Compte ouvert dans la page (`utilisateur:entreprise`), posé par le bandeau de synchronisation. Vide sur les pages publiques. */
let owner: string | null = null;
export const currentOwner = () => owner;
export const setOwner = (v: string | null) => void (owner = v);
