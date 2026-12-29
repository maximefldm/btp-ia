/** Éditeur de BTP IA, affiché sur les pages publiques. À renseigner sur l'hébergement dès que la société existe. */
export const publisher = () => ({
  name: process.env.LEGAL_NAME || null,
  address: process.env.LEGAL_ADDRESS || null,
  siret: process.env.LEGAL_SIRET || null,
  email: process.env.LEGAL_EMAIL || null,
});
