/** Vigie réglementaire : sujets, activités et rapprochement avec l'entreprise. */
export const TOPICS = {
  waste: "Déchets", safety: "Sécurité", energy: "Énergie", invoicing: "Facturation", tax: "TVA et aides", labor: "Salariés", contracts: "Contrats et clients", asbestos: "Amiante et plomb", standards: "Construction", accessibility: "Accessibilité",
} as const;
export type Topic = keyof typeof TOPICS;
export const TOPIC_KEYS = Object.keys(TOPICS) as [Topic, ...Topic[]];

/** Activités reconnues dans les fiches des salariés et les types de chantier. */
export const TRADES = {
  masonry: { label: "Maçonnerie", words: ["macon", "gros oeuvre", "beton", "fondation", "demolition"] },
  roofing: { label: "Couverture", words: ["couvr", "couvert", "toiture", "zingu", "charpent"] },
  insulation: { label: "Isolation", words: ["isol", "facad", "ravalement", "ite"] },
  electricity: { label: "Électricité", words: ["electr"] },
  plumbing: { label: "Plomberie et chauffage", words: ["plomb", "chauff", "sanitaire", "pac", "pompe a chaleur", "clim", "frigor"] },
  carpentry: { label: "Menuiserie", words: ["menuis", "fenetre", "ebenis"] },
  finishing: { label: "Finitions", words: ["peint", "plaqu", "platr", "carrel", "sol", "revetement"] },
  earthworks: { label: "Terrassement", words: ["terrass", "vrd", "reseau", "assainiss"] },
  renovation: { label: "Rénovation", words: ["renov", "extension", "amenag", "salle de bain", "cuisine"] },
} as const;
export type Trade = keyof typeof TRADES;
export const TRADE_KEYS = Object.keys(TRADES) as [Trade, ...Trade[]];
const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/œ/g, "oe");
export function tradesIn(text: string | null | undefined): Trade[] {
  if (!text) return [];
  const t = ` ${plain(text).replace(/[^a-z0-9]+/g, " ")} `;
  // Début de mot : « ite » ne doit pas être trouvé dans « site ».
  return TRADE_KEYS.filter((k) => TRADES[k].words.some((w) => t.includes(w.length <= 3 ? ` ${w} ` : ` ${w}`)));
}

export const REGULATION_KINDS = {
  obligation: { label: "Obligation", tone: "red" as const },
  change: { label: "Changement", tone: "amber" as const },
  aid: { label: "Aide", tone: "green" as const },
  news: { label: "Information", tone: "gray" as const },
};
export const FOLLOW_STATUS = {
  new: { label: "À lire", tone: "blue" as const },
  todo: { label: "À traiter", tone: "amber" as const },
  done: { label: "Traité", tone: "green" as const },
  not_concerned: { label: "Pas concerné", tone: "gray" as const },
};
export const WATCH_LIMIT = "Résumé pour vous alerter. Seul le texte officiel fait foi : faites confirmer ce qui vous engage par votre conseil.";

/** Sources officielles acceptées, y compris pour un texte ajouté à la main. */
export const OFFICIAL_HOSTS = ["legifrance.gouv.fr", "service-public.fr", "service-public.gouv.fr", "gouv.fr", "europa.eu", "inrs.fr", "ademe.fr", "anah.gouv.fr", "urssaf.fr", "preventionbtp.fr", "ameli.fr", "economie.gouv.fr", "afnor.org", "cstb.fr", "conseil-etat.fr", "courdecassation.fr", "assemblee-nationale.fr", "senat.fr", "francecompetences.fr"];
export function officialUrl(raw: string) {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && OFFICIAL_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`)) ? u.toString() : null;
  } catch {
    return null;
  }
}
