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
export const OFFICIAL_HOSTS = ["legifrance.gouv.fr", "service-public.fr", "gouv.fr", "europa.eu", "inrs.fr", "ademe.fr", "anah.gouv.fr", "urssaf.fr", "preventionbtp.fr", "ameli.fr", "economie.gouv.fr", "afnor.org", "cstb.fr", "ineris.fr", "conseil-etat.fr", "courdecassation.fr", "assemblee-nationale.fr", "senat.fr", "francecompetences.fr"];
export function officialUrl(raw: string) {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && OFFICIAL_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`)) ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Mots qui rattachent une actualité officielle à un sujet du bâtiment. Aucun mot trouvé : l'actualité n'est pas montrée. */
const TOPIC_WORDS: Record<Topic, string[]> = {
  waste: ["dechet", "recyclage", "gravats"], safety: ["securite au travail", "sante au travail", "accident du travail", "canicule", "fortes chaleurs", "prevention", "penibilite", "risques professionnels"],
  energy: ["renovation energetique", "maprimerenov", "rge", "pompe a chaleur", "economies d energie", "isolation", "chaudiere", "photovolta"], invoicing: ["facturation", "facture", "recouvrement", "delais de paiement", "impaye"],
  tax: ["tva", "credit d impot", "aide aux entreprises", "eco ptz"], labor: ["bulletin de paie", "bulletins de paie", "smic", "embauche", "apprenti", "salarie", "carte btp", "conges payes", "travail detache", "travail dissimule", "code ape"],
  contracts: ["devis", "sous traitance", "demarchage", "marches publics", "commande publique", "retractation", "garantie decennale"], asbestos: ["amiante", "plomb"],
  standards: ["construction", "batiment", "travaux", "artisan", "urbanisme", "permis de construire", "chantier", "re2020"], accessibility: ["accessibilite", "handicap"],
};
export function topicsIn(text: string): Topic[] {
  const t = ` ${plain(text).replace(/[^a-z0-9]+/g, " ")} `;
  return TOPIC_KEYS.filter((k) => TOPIC_WORDS[k].some((w) => t.includes(w.length <= 4 ? ` ${w} ` : ` ${w}`)));
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", eacute: "é", egrave: "è", agrave: "à" };
const decode = (s: string) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e: string) => {
  if (e[0] !== "#") return ENTITIES[e.toLowerCase()] ?? m;
  const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "";
});
/** Lit un fil RSS. Texte seul : aucune balise n'est gardée. */
export function readFeed(xml: string) {
  const tag = (item: string, name: string) => {
    const m = item.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"));
    // Décodé deux fois : la description contient souvent du HTML échappé.
    return m ? decode(decode(m[1].replace(/^\s*<!\[CDATA\[|\]\]>\s*$/g, "")).replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim() : "";
  };
  return (xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? []).slice(0, 100).flatMap((item) => {
    const url = officialUrl(tag(item, "link"));
    const at = new Date(tag(item, "dc:date") || tag(item, "pubDate"));
    const title = tag(item, "title").slice(0, 300);
    return url && title && !Number.isNaN(at.getTime()) ? [{ url, title, summary: tag(item, "description").slice(0, 700), publishedOn: at.toISOString().slice(0, 10) }] : [];
  });
}
