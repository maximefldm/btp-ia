import type { DeviceCategory } from "./connect";

/**
 * Catalogue BTP IA Connect. Règle : ne jamais écrire « compatible » sans l'avoir essayé avec un vrai exemplaire.
 * - ready : la liaison est codée d'après le format publié par le fabricant ou relevé sur l'appareil ;
 * - phone : s'utilise avec le téléphone, sans liaison à installer ;
 * - soon : rien à brancher aujourd'hui.
 * Vendeur, prix, lien et disponibilité se corrigent dans Administration > Connect, sans toucher au code.
 */
export type LinkLevel = "ready" | "phone" | "soon";
export type Availability = "available" | "low" | "out" | "preorder";
export interface Offer { seller: string; url: string; priceCents: number | null; vat: "ttc" | "ht" | null; availability: Availability; checkedOn: string; partner: boolean }
/** Photo du produit, ou illustration annoncée comme telle. scene : l'image remplit le cadre ; sinon produit détouré. */
export interface Photo { src: string; credit: string | null; source: string | null; scene?: boolean; illustration?: boolean }
export interface Product {
  photo?: Photo;
  key: string;
  name: string;
  category: DeviceCategory;
  tagline: string;
  /** Ce que ça change sur un chantier. */
  uses: string[];
  link: LinkLevel;
  /** Comment il se relie, et ce qui n'est pas possible. */
  linkText: string;
  limits: string[];
  offer: Offer;
}

export const LINK_LEVEL: Record<LinkLevel, { label: string; tone: "green" | "blue" | "gray" }> = {
  ready: { label: "Liaison prête", tone: "green" },
  phone: { label: "Avec le téléphone", tone: "blue" },
  soon: { label: "Bientôt", tone: "gray" },
};
export const AVAILABILITY: Record<Availability, { label: string; tone: "green" | "amber" | "gray" | "blue" }> = {
  available: { label: "Disponible", tone: "green" },
  low: { label: "Derniers exemplaires", tone: "amber" },
  out: { label: "En rupture", tone: "gray" },
  preorder: { label: "Pas encore livré en France", tone: "blue" },
};

const checkedOn = "2026-12-27";
const LORA = "Il lui faut une passerelle LoRaWAN à portée.";

export const PRODUCTS: Product[] = [
  {
    key: "moa-patch", name: "Patch MOA", category: "voice", tagline: "Un patch derrière l'oreille : vous chuchotez, il écrit.",
    uses: ["Dicter une note ou une consigne sans sortir le téléphone", "Parler à voix basse, même entouré"],
    link: "soon", linkText: "Le fabricant n'a publié aucun moyen de brancher un logiciel. L'entrée vocale de BTP IA est prête pour le jour où il le fera.",
    limits: ["Livraison annoncée en mars 2027 aux États-Unis, l'Europe ensuite, sans date", "Annoncé pour Mac et iPhone seulement", "La voix est traitée aux États-Unis"],
    offer: { seller: "MOA", url: "https://moainterfaces.com/", priceCents: null, vat: null, availability: "preorder", checkedOn, partner: false },
  },
  {
    key: "peltor-ws-alert-xpv", name: "Casque 3M Peltor WS Alert XPV", category: "voice", tagline: "Protège du bruit et sert de micro mains libres.",
    uses: ["Parler à l'assistant avec le bouton vocal, le téléphone dans la poche", "Téléphoner et entendre les alertes dans le bruit"],
    link: "phone", linkText: "Il se relie au téléphone en Bluetooth, comme un kit mains libres. Le bouton vocal de BTP IA utilise alors son micro.",
    limits: ["Le téléphone doit rester allumé, BTP IA ouvert", "Vérifiez avec votre responsable sécurité que sa protection convient au poste"],
    offer: { seller: "OfficeEasy", url: "https://www.officeeasy.fr/3m-peltor-ws-alert-xpv.html", priceCents: 47990, vat: null, availability: "low", checkedOn, partner: false },
  },
  {
    key: "meta-quest-3s", name: "Meta Quest 3S", category: "glasses", tagline: "Un casque pour visiter la maison en 3D avec le client.",
    uses: ["Montrer un projet en grand, au bureau ou chez le client", "Voir les meubles et les volumes avant les travaux"],
    link: "phone", linkText: "Ouvrez BTP IA dans le navigateur du casque, puis le plan 3D du chantier.",
    limits: ["Pas encore essayé dans le casque", "Pas fait pour être porté sur un chantier : la vue est couverte"],
    offer: { seller: "Fnac", url: "https://www.fnac.com/SearchResult/ResultList.aspx?Search=meta+quest+3s", priceCents: 35999, vat: "ttc", availability: "available", checkedOn: "2026-12-22", partner: false },
  },
  {
    key: "realwear-navigator-520", name: "RealWear Navigator 520", category: "glasses", tagline: "Un petit écran devant l'œil, commandé à la voix, qui se porte avec le casque.",
    uses: ["Lire un plan ou une consigne les mains prises", "Prendre une photo de chantier à la voix"],
    link: "phone", linkText: "L'appareil fonctionne sous Android : BTP IA s'ouvre dans son navigateur.",
    limits: ["Pas encore essayé avec BTP IA", "Prix élevé : à tester sur un seul exemplaire d'abord"],
    offer: { seller: "Galaxus", url: "https://www.galaxus.fr/en/s1/product/realwear-navigator-520-ar-glasses-24935232", priceCents: 430900, vat: "ttc", availability: "low", checkedOn, partner: false },
  },
  {
    key: "meta-ray-ban-display", name: "Meta Ray-Ban Display", category: "glasses", tagline: "Des lunettes normales, avec un écran discret dans le verre.",
    uses: ["Téléphoner et écouter les messages lus à voix haute", "Prendre une photo sans les mains"],
    link: "soon", linkText: "Afficher BTP IA dans le verre demande une application mobile reliée à l'outil de Meta. Elle n'existe pas encore.",
    limits: ["Ce ne sont pas des lunettes de protection", "La caméra filme les personnes autour : prévenez-les"],
    offer: { seller: "Meta", url: "https://www.meta.com/fr/ai-glasses/", priceCents: 89900, vat: "ttc", availability: "available", checkedOn, partner: false },
  },
  {
    key: "leica-disto-x3", name: "Télémètre Leica DISTO X3", category: "measure", tagline: "Visez, mesurez : la cote arrive dans l'application.",
    uses: ["Remplir un métré sans rien taper", "Garder les cotes d'une pièce, rangées dans le chantier"],
    link: "ready", linkText: "Liaison Bluetooth depuis Chrome sur Android ou ordinateur, dans « Prendre des mesures ».",
    limits: ["Pas encore essayé avec un vrai exemplaire", "Sur iPhone, Safari ne permet pas cette liaison : tapez la cote"],
    offer: { seller: "Leica Geosystems", url: "https://shop.leica-geosystems.com/", priceCents: null, vat: null, availability: "available", checkedOn, partner: false },
  },
  {
    key: "bosch-glm-50-27-cg", name: "Télémètre Bosch GLM 50-27 CG", category: "measure", tagline: "Laser vert, bien visible, et cotes envoyées en Bluetooth.",
    uses: ["Remplir un métré sans rien taper", "Mesurer jusqu'à 50 m"],
    link: "ready", linkText: "Liaison Bluetooth depuis Chrome sur Android ou ordinateur, dans « Prendre des mesures ».",
    limits: ["Pas encore essayé avec un vrai exemplaire", "Sur iPhone, Safari ne permet pas cette liaison : tapez la cote"],
    offer: { seller: "Hoffmann Group", url: "https://www.hoffmann-group.com/FR/fr/hof/p/0601072U01-", priceCents: null, vat: null, availability: "out", checkedOn, partner: false },
  },
  {
    key: "milesight-at101", name: "Traceur GPS Milesight AT101", category: "tracker", tagline: "Se fixe sur un engin et dit sur quel chantier il est.",
    uses: ["Retrouver une remorque, une bétonnière, un groupe électrogène", "Mettre à jour l'emplacement du matériel sans saisie"],
    link: "ready", linkText: "Relié par une passerelle LoRaWAN, puis The Things Stack ou ChirpStack vers BTP IA.",
    limits: [LORA, "Pas encore essayé avec un vrai exemplaire", "Pour du matériel, jamais pour suivre une personne"],
    offer: { seller: "Domadoo", url: "https://www.domadoo.fr/fr/tracker-gps-lorawan/8596-milesight-tracker-gps-exterieur-at101-lorawan.html", priceCents: 15000, vat: "ttc", availability: "low", checkedOn, partner: false },
  },
  {
    key: "milesight-em300-th", name: "Capteur Milesight EM300-TH", category: "sensor", tagline: "Température et humidité, étanche, plusieurs années sur pile.",
    uses: ["Savoir s'il fait trop froid pour couler ou coller", "Suivre le séchage d'une pièce"],
    link: "ready", linkText: "Relié par une passerelle LoRaWAN, puis The Things Stack ou ChirpStack vers BTP IA.",
    limits: [LORA, "Pas encore essayé avec un vrai exemplaire"],
    offer: { seller: "Domadoo", url: "https://www.domadoo.fr/fr/chauffage-connecte/7275-milesight-capteur-de-temperature-et-d-humidite-lorawan-em300-th-6974225035595.html", priceCents: 7800, vat: "ttc", availability: "available", checkedOn, partner: false },
  },
  {
    key: "milesight-ws302", name: "Capteur de bruit Milesight WS302", category: "sensor", tagline: "Mesure le niveau sonore et prévient quand il monte.",
    uses: ["Savoir quand rappeler le port des protections", "Garder une trace en cas de plainte d'un voisin"],
    link: "ready", linkText: "Relié par une passerelle LoRaWAN, puis The Things Stack ou ChirpStack vers BTP IA.",
    limits: [LORA, "Pour l'intérieur : il n'est pas étanche", "Indicatif : ne remplace pas une mesure réglementaire du bruit"],
    offer: { seller: "Domadoo", url: "https://www.domadoo.fr/fr/produits-de-domotique/8694-milesight-capteur-de-niveau-sonore-lorawan.html", priceCents: 7680, vat: "ttc", availability: "out", checkedOn, partner: false },
  },
  {
    key: "milesight-am319", name: "Capteur d'air Milesight AM319", category: "sensor", tagline: "Poussières, CO₂, température et humidité dans un seul boîtier.",
    uses: ["Surveiller les poussières pendant un ponçage ou une démolition", "Vérifier l'aération d'un local occupé"],
    link: "ready", linkText: "Relié par une passerelle LoRaWAN, puis The Things Stack ou ChirpStack vers BTP IA.",
    limits: [LORA, "Pour l'intérieur", "Ne détecte ni l'amiante ni la silice"],
    offer: { seller: "Domadoo", url: "https://www.domadoo.fr/fr/eclairage-connecte/7238-milesight-capteur-lorawan-de-qualite-de-l-air-tvoc-co2-hcho-pm25-pm10-am319.html", priceCents: 42600, vat: "ttc", availability: "out", checkedOn, partner: false },
  },
  {
    key: "milesight-ug65", name: "Passerelle 4G Milesight UG65", category: "hub", tagline: "Relie tous les capteurs et traceurs d'un chantier à BTP IA.",
    uses: ["Une seule passerelle pour plusieurs dizaines d'appareils", "Fonctionne sans box, avec une carte SIM"],
    link: "ready", linkText: "Elle envoie à The Things Stack ou ChirpStack, qui transmet à BTP IA.",
    limits: ["Carte SIM et abonnement en plus", "À installer à l'abri", "Pas encore essayée avec un vrai exemplaire"],
    offer: { seller: "Domadoo", url: "https://www.domadoo.fr/fr/gateways-lorawan/8595-milesight-passerelle-lora-4g-lte-avec-antenne-externe.html", priceCents: 47040, vat: "ttc", availability: "available", checkedOn, partner: false },
  },
  {
    key: "insta360-x5", name: "Caméra 360° Insta360 X5", category: "camera", tagline: "Une seule prise, toute la pièce.",
    uses: ["Garder l'état des lieux complet avant de refermer une cloison", "Montrer l'avancement au client"],
    link: "phone", linkText: "Exportez la photo depuis son application, puis ajoutez-la au chantier.",
    limits: ["La photo s'affiche à plat, pas encore en visite 360°"],
    offer: { seller: "Insta360", url: "https://store.insta360.com/fr/product/x5", priceCents: 43900, vat: "ttc", availability: "available", checkedOn, partner: false },
  },
  {
    key: "flir-one-edge-pro", name: "Caméra thermique FLIR ONE Edge Pro", category: "camera", tagline: "Montre les fuites, les ponts thermiques et les échauffements.",
    uses: ["Chercher une fuite ou un défaut d'isolation", "Joindre une image thermique au dossier du chantier"],
    link: "phone", linkText: "Elle se fixe au téléphone. Enregistrez l'image, puis ajoutez-la au chantier.",
    limits: ["Une image thermique se lit avec prudence : elle ne prouve pas un défaut à elle seule"],
    offer: { seller: "Galaxus", url: "https://www.galaxus.fr/en/s4/product/flir-one-edge-pro-mobile-phone-thermal-imaging-camera-thermal-imaging-cameras-23949961", priceCents: 41748, vat: "ttc", availability: "available", checkedOn, partner: false },
  },
];
export const PRODUCT_MAP = new Map(PRODUCTS.map((p) => [p.key, p]));

/** Toutes les familles étudiées, y compris celles sans produit au catalogue. */
export const FAMILIES: { name: string; state: LinkLevel; how: string }[] = [
  { name: "Casques, micros, assistants vocaux", state: "phone", how: "En Bluetooth avec le bouton vocal, ou par l'entrée vocale directe pour un appareil qui sait envoyer du texte ou du son." },
  { name: "Télémètres laser Bluetooth", state: "ready", how: "Leica DISTO et Bosch GLM, dans « Prendre des mesures » et dans les métrés." },
  { name: "Capteurs d'ambiance, balances", state: "ready", how: "Par une passerelle, The Things Stack, ChirpStack, ou tout appareil qui envoie du JSON." },
  { name: "GPS et télématique d'engins", state: "ready", how: "Par Traccar, qui lit la plupart des boîtiers GPS du marché, ou par une passerelle LoRaWAN." },
  { name: "Balises Bluetooth et badges RFID", state: "ready", how: "Une passerelle fixe signale ce qu'elle voit : le matériel est alors sur son chantier." },
  { name: "Caméras fixes", state: "ready", how: "Une caméra qui sait envoyer une image par internet dépose une photo dans le chantier. Pas de vidéo en direct." },
  { name: "Boutons SOS et détecteurs", state: "ready", how: "L'alerte prévient les responsables. Ne remplace pas une télésurveillance pour travailleur isolé." },
  { name: "Caméras 360°, thermiques, drones, scanners 3D", state: "phone", how: "Par import : photos, orthophotos, nuages de points et maquettes s'ouvrent déjà dans l'application." },
  { name: "Contrôle d'accès", state: "soon", how: "Chaque marque a son système fermé : à étudier avec celle que vous utilisez." },
  { name: "Commande à distance des machines", state: "soon", how: "BTP IA reçoit les informations et ne pilote aucune machine. Ce serait toujours avec l'accord d'une personne." },
];

/**
 * Photos du modèle exact que nous avons le droit de montrer, avec l'auteur et la licence à afficher.
 * Jamais la photo d'un modèle voisin. En attendant l'accord d'une marque, une illustration faite par nous (scripts/visuels/appareils.py).
 */
const TTN = "https://github.com/TheThingsNetwork/lorawan-devices/tree/master/vendor/milesight-iot", TTI = "https://github.com/TheThingsIndustries/lorawan-stack-docs/tree/master/doc/content/hardware";
const PHOTOS: Record<string, Omit<Photo, "src">> = {
  "meta-quest-3s": { credit: "WiiBoi, Wikimedia Commons, CC BY 4.0, recadrée", source: "https://commons.wikimedia.org/wiki/File:Meta_Quest_3S_Display_Unit.jpg", scene: true },
  "insta360-x5": { credit: "VlaDexa, Wikimedia Commons, CC BY 4.0, recadrée, bords prolongés", source: "https://commons.wikimedia.org/wiki/File:Insta360_X5.webp", scene: true },
  "moa-patch": { credit: "MOA, image de concept : le produit final sera un peu différent", source: "https://moainterfaces.com/", scene: true },
  "realwear-navigator-520": { credit: "RealWear", source: null, scene: true },
  "meta-ray-ban-display": { credit: "Meta", source: null, scene: true },
  "leica-disto-x3": { credit: "Leica Geosystems", source: null, scene: true },
  "bosch-glm-50-27-cg": { credit: "Bosch Professional", source: null },
  "milesight-at101": { credit: "Milesight", source: TTN },
  "milesight-ws302": { credit: "Milesight", source: TTN },
  "milesight-am319": { credit: "Milesight", source: TTN },
  "milesight-em300-th": { credit: "Milesight, documentation The Things Stack, licence Apache 2.0", source: TTI },
  "milesight-ug65": { credit: "Milesight, documentation The Things Stack, licence Apache 2.0", source: TTI },
};
const DRAWN = new Set(["peltor-ws-alert-xpv", "flir-one-edge-pro"]);
export const photoOf = (key: string): Photo | undefined => {
  const src = `/connect/${key}.webp`;
  if (PHOTOS[key]) return { src, ...PHOTOS[key] };
  return DRAWN.has(key) ? { src, credit: null, source: null, illustration: true, scene: true } : undefined;
};
