import type { DeviceCategory } from "./connect";

/**
 * Catalogue BTP IA Connect. Règle : ne jamais écrire « compatible » sans l'avoir essayé avec un vrai exemplaire.
 * - ready : la liaison est codée d'après le format publié par le fabricant ou relevé sur l'appareil ;
 * - phone : s'utilise avec le téléphone, sans liaison à installer ;
 * - soon : rien à brancher aujourd'hui.
 * Ce fichier peut partir dans le navigateur : ni fournisseur, ni prix d'achat, ni marge ici (voir server/connect-supplies.ts).
 */
export type LinkLevel = "ready" | "phone" | "soon";
export type Availability = "available" | "low" | "out" | "preorder";
/** Prix de vente de BTP IA, hors taxes et taxes comprises, à l'unité. Vide : prix d'achat à vérifier. */
export interface SalePrice { htCents: number; ttcCents: number }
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
  /** Clé du produit plus cher auquel celui-ci sert d'alternative. */
  insteadOf?: string;
}
/** Ce que voit un client : jamais d'où vient le produit ni ce qu'il nous coûte. */
export interface ShopProduct extends Product { price: SalePrice | null; availability: Availability; hidden: boolean }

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

const LORA = "Il lui faut une passerelle LoRaWAN à portée.";

export const PRODUCTS: Product[] = [
  {
    key: "moa-patch", name: "Patch MOA", category: "voice", tagline: "Un patch derrière l'oreille : vous chuchotez, il écrit.",
    uses: ["Dicter une note ou une consigne sans sortir le téléphone", "Parler à voix basse, même entouré"],
    link: "soon", linkText: "Le fabricant n'a publié aucun moyen de brancher un logiciel. L'entrée vocale de BTP IA est prête pour le jour où il le fera.",
    limits: ["Livraison annoncée en mars 2027 aux États-Unis, l'Europe ensuite, sans date", "Annoncé pour Mac et iPhone seulement", "La voix est traitée aux États-Unis"],
  },
  {
    key: "peltor-ws-alert-xpv", name: "Casque 3M Peltor WS Alert XPV", category: "voice", tagline: "Protège du bruit et sert de micro mains libres.",
    uses: ["Parler à l'assistant avec le bouton vocal, le téléphone dans la poche", "Téléphoner et entendre les alertes dans le bruit"],
    link: "phone", linkText: "Il se relie au téléphone en Bluetooth, comme un kit mains libres. Le bouton vocal de BTP IA utilise alors son micro.",
    limits: ["Le téléphone doit rester allumé, BTP IA ouvert", "Vérifiez avec votre responsable sécurité que sa protection convient au poste"],
  },
  {
    key: "peltor-ws-alert-x", insteadOf: "peltor-ws-alert-xpv", name: "Casque 3M Peltor WS Alert X", category: "voice", tagline: "Le même usage que le XPV, sur piles au lieu du solaire.",
    uses: ["Parler à l'assistant avec le bouton vocal, grâce au micro sur perche", "Entendre les alertes et les collègues dans le bruit"],
    link: "phone", linkText: "Il se relie au téléphone en Bluetooth, comme un kit mains libres. Le bouton vocal de BTP IA utilise alors son micro.",
    limits: ["Pas encore essayé avec un vrai exemplaire", "Fonctionne avec 2 piles AA, sans recharge solaire", "Le téléphone doit rester allumé, BTP IA ouvert", "Vérifiez avec votre responsable sécurité que sa protection convient au poste"],
  },
  {
    key: "3m-worktunes-connect", insteadOf: "peltor-ws-alert-xpv", name: "Casque 3M WorkTunes Connect", category: "voice", tagline: "L'essentiel : se protéger du bruit et téléphoner en Bluetooth.",
    uses: ["Téléphoner sans enlever la protection", "Dicter une note dans un endroit calme"],
    link: "phone", linkText: "Il se relie au téléphone en Bluetooth, comme un kit mains libres. Le bouton vocal de BTP IA utilise alors son micro.",
    limits: ["Pas encore essayé avec un vrai exemplaire", "Micro dans la coquille, sans perche : la dictée sera moins sûre dans le bruit", "Il ne laisse pas passer les sons autour : à éviter près des engins en mouvement", "Vérifiez avec votre responsable sécurité que sa protection convient au poste"],
  },
  {
    key: "meta-quest-3s", name: "Meta Quest 3S", category: "glasses", tagline: "Un casque pour visiter la maison en 3D avec le client.",
    uses: ["Montrer un projet en grand, au bureau ou chez le client", "Voir les meubles et les volumes avant les travaux"],
    link: "phone", linkText: "Ouvrez BTP IA dans le navigateur du casque, puis le plan 3D du chantier.",
    limits: ["Pas encore essayé dans le casque", "Pas fait pour être porté sur un chantier : la vue est couverte"],
  },
  {
    key: "realwear-navigator-520", name: "RealWear Navigator 520", category: "glasses", tagline: "Un petit écran devant l'œil, commandé à la voix, qui se porte avec le casque.",
    uses: ["Lire un plan ou une consigne les mains prises", "Prendre une photo de chantier à la voix"],
    link: "phone", linkText: "L'appareil fonctionne sous Android : BTP IA s'ouvre dans son navigateur.",
    limits: ["Pas encore essayé avec BTP IA", "Prix élevé : à tester sur un seul exemplaire d'abord"],
  },
  {
    key: "vuzix-m400", insteadOf: "realwear-navigator-520", name: "Vuzix M400", category: "glasses", tagline: "Un petit écran devant l'œil, commandé à la voix ou du doigt.",
    uses: ["Lire une consigne les mains prises", "Prendre une photo de chantier sans sortir le téléphone"],
    link: "phone", linkText: "L'appareil fonctionne sous Android et n'a pas besoin du téléphone. L'ouverture de BTP IA dans son navigateur reste à vérifier.",
    limits: ["Pas encore essayé avec BTP IA", "Version d'Android ancienne : à tester sur un seul exemplaire d'abord", "La fixation pour casque de chantier est vendue à part"],
  },
  {
    key: "meta-ray-ban-display", name: "Meta Ray-Ban Display", category: "glasses", tagline: "Des lunettes normales, avec un écran discret dans le verre.",
    uses: ["Téléphoner et écouter les messages lus à voix haute", "Prendre une photo sans les mains"],
    link: "soon", linkText: "Afficher BTP IA dans le verre demande une application mobile reliée à l'outil de Meta. Elle n'existe pas encore.",
    limits: ["Ce ne sont pas des lunettes de protection", "La caméra filme les personnes autour : prévenez-les"],
  },
  {
    key: "ray-ban-meta-gen-2", insteadOf: "meta-ray-ban-display", name: "Ray-Ban Meta Gen 2", category: "glasses", tagline: "Des lunettes normales avec micros, haut-parleurs et caméra, sans écran.",
    uses: ["Téléphoner et dicter une note les mains libres", "Prendre une photo sans les mains"],
    link: "phone", linkText: "Elles se relient au téléphone en Bluetooth, comme un kit mains libres. Les photos passent par l'application de Meta, puis s'ajoutent au chantier.",
    limits: ["Pas encore essayées avec le bouton vocal de BTP IA", "Pas d'écran : rien ne s'affiche dans le verre", "Ce ne sont pas des lunettes de protection", "La caméra filme les personnes autour : prévenez-les"],
  },
  {
    key: "leica-disto-x3", name: "Télémètre Leica DISTO X3", category: "measure", tagline: "Visez, mesurez : la cote arrive dans l'application.",
    uses: ["Remplir un métré sans rien taper", "Garder les cotes d'une pièce, rangées dans le chantier"],
    link: "ready", linkText: "Liaison Bluetooth depuis Chrome sur Android ou ordinateur, dans « Prendre des mesures ».",
    limits: ["Pas encore essayé avec un vrai exemplaire", "Sur iPhone, Safari ne permet pas cette liaison : tapez la cote"],
  },
  {
    key: "leica-disto-d2", insteadOf: "leica-disto-x3", name: "Télémètre Leica DISTO D2", category: "measure", tagline: "Petit et simple, pour les mesures à l'intérieur.",
    uses: ["Remplir un métré sans rien taper", "Garder les cotes d'une pièce, rangées dans le chantier"],
    link: "ready", linkText: "Liaison Bluetooth depuis Chrome sur Android ou ordinateur, dans « Prendre des mesures ».",
    limits: ["Pas encore essayé avec un vrai exemplaire", "Moins résistant à l'eau et aux chocs que le X3", "Sur iPhone, Safari ne permet pas cette liaison : tapez la cote"],
  },
  {
    key: "bosch-glm-50-27-cg", name: "Télémètre Bosch GLM 50-27 CG", category: "measure", tagline: "Laser vert, bien visible, et cotes envoyées en Bluetooth.",
    uses: ["Remplir un métré sans rien taper", "Mesurer jusqu'à 50 m"],
    link: "ready", linkText: "Liaison Bluetooth depuis Chrome sur Android ou ordinateur, dans « Prendre des mesures ».",
    limits: ["Pas encore essayé avec un vrai exemplaire", "Sur iPhone, Safari ne permet pas cette liaison : tapez la cote"],
  },
  {
    key: "bosch-glm-50-27-c", insteadOf: "bosch-glm-50-27-cg", name: "Télémètre Bosch GLM 50-27 C", category: "measure", tagline: "Le même que le CG, avec un laser rouge.",
    uses: ["Remplir un métré sans rien taper", "Mesurer jusqu'à 50 m"],
    link: "ready", linkText: "Liaison Bluetooth depuis Chrome sur Android ou ordinateur, dans « Prendre des mesures ».",
    limits: ["Pas encore essayé avec un vrai exemplaire", "Le laser rouge se voit moins bien que le vert en pleine lumière", "Sur iPhone, Safari ne permet pas cette liaison : tapez la cote"],
  },
  {
    key: "milesight-at101", name: "Traceur GPS Milesight AT101", category: "tracker", tagline: "Se fixe sur un engin et dit sur quel chantier il est.",
    uses: ["Retrouver une remorque, une bétonnière, un groupe électrogène", "Mettre à jour l'emplacement du matériel sans saisie"],
    link: "ready", linkText: "Relié par une passerelle LoRaWAN, puis The Things Stack ou ChirpStack vers BTP IA.",
    limits: [LORA, "Pas encore essayé avec un vrai exemplaire", "Pour du matériel, jamais pour suivre une personne"],
  },
  {
    key: "milesight-em300-th", name: "Capteur Milesight EM300-TH", category: "sensor", tagline: "Température et humidité, étanche, plusieurs années sur pile.",
    uses: ["Savoir s'il fait trop froid pour couler ou coller", "Suivre le séchage d'une pièce"],
    link: "ready", linkText: "Relié par une passerelle LoRaWAN, puis The Things Stack ou ChirpStack vers BTP IA.",
    limits: [LORA, "Pas encore essayé avec un vrai exemplaire"],
  },
  {
    key: "milesight-ws302", name: "Capteur de bruit Milesight WS302", category: "sensor", tagline: "Mesure le niveau sonore et prévient quand il monte.",
    uses: ["Savoir quand rappeler le port des protections", "Garder une trace en cas de plainte d'un voisin"],
    link: "ready", linkText: "Relié par une passerelle LoRaWAN, puis The Things Stack ou ChirpStack vers BTP IA.",
    limits: [LORA, "Pour l'intérieur : il n'est pas étanche", "Indicatif : ne remplace pas une mesure réglementaire du bruit"],
  },
  {
    key: "milesight-am319", name: "Capteur d'air Milesight AM319", category: "sensor", tagline: "Poussières, CO₂, température et humidité dans un seul boîtier.",
    uses: ["Surveiller les poussières pendant un ponçage ou une démolition", "Vérifier l'aération d'un local occupé"],
    link: "ready", linkText: "Relié par une passerelle LoRaWAN, puis The Things Stack ou ChirpStack vers BTP IA.",
    limits: [LORA, "Pour l'intérieur", "Ne détecte ni l'amiante ni la silice"],
  },
  {
    key: "milesight-am308l", insteadOf: "milesight-am319", name: "Capteur d'air Milesight AM308L", category: "sensor", tagline: "Poussières, CO₂, température et humidité, sans écran.",
    uses: ["Surveiller les poussières pendant un ponçage ou une démolition", "Vérifier l'aération d'un local occupé"],
    link: "ready", linkText: "Relié par une passerelle LoRaWAN, puis The Things Stack ou ChirpStack vers BTP IA.",
    limits: [LORA, "Pas encore essayé avec un vrai exemplaire", "Pas d'écran : les mesures se lisent dans BTP IA", "Pour l'intérieur", "Ne détecte ni l'amiante ni la silice, et ne mesure pas le formaldéhyde"],
  },
  {
    key: "milesight-ug65", name: "Passerelle 4G Milesight UG65", category: "hub", tagline: "Relie tous les capteurs et traceurs d'un chantier à BTP IA.",
    uses: ["Une seule passerelle pour plusieurs dizaines d'appareils", "Fonctionne sans box, avec une carte SIM"],
    link: "ready", linkText: "Elle envoie à The Things Stack ou ChirpStack, qui transmet à BTP IA.",
    limits: ["Carte SIM et abonnement en plus", "À installer à l'abri", "Pas encore essayée avec un vrai exemplaire"],
  },
  {
    key: "milesight-ug56", insteadOf: "milesight-ug65", name: "Passerelle 4G Milesight UG56", category: "hub", tagline: "Plus compacte, pour relier les capteurs d'un chantier.",
    uses: ["Une seule passerelle pour plusieurs dizaines d'appareils", "Fonctionne sans box, avec une carte SIM"],
    link: "ready", linkText: "Elle envoie à The Things Stack ou ChirpStack, qui transmet à BTP IA.",
    limits: ["Carte SIM et abonnement en plus", "Pour l'intérieur, à l'abri de l'eau et de la poussière", "Pas encore essayée avec un vrai exemplaire"],
  },
  {
    key: "insta360-x5", name: "Caméra 360° Insta360 X5", category: "camera", tagline: "Une seule prise, toute la pièce.",
    uses: ["Garder l'état des lieux complet avant de refermer une cloison", "Montrer l'avancement au client"],
    link: "phone", linkText: "Exportez la photo depuis son application, puis ajoutez-la au chantier.",
    limits: ["La photo s'affiche à plat, pas encore en visite 360°"],
  },
  {
    key: "insta360-x4-air", insteadOf: "insta360-x5", name: "Caméra 360° Insta360 X4 Air", category: "camera", tagline: "Plus légère et moins chère, toujours toute la pièce en une prise.",
    uses: ["Garder l'état des lieux complet avant de refermer une cloison", "Montrer l'avancement au client"],
    link: "phone", linkText: "Exportez la photo depuis son application, puis ajoutez-la au chantier.",
    limits: ["Pas encore essayée avec un vrai exemplaire", "La photo s'affiche à plat, pas encore en visite 360°"],
  },
  {
    key: "flir-one-edge-pro", name: "Caméra thermique FLIR ONE Edge Pro", category: "camera", tagline: "Montre les fuites, les ponts thermiques et les échauffements.",
    uses: ["Chercher une fuite ou un défaut d'isolation", "Joindre une image thermique au dossier du chantier"],
    link: "phone", linkText: "Elle se fixe au téléphone. Enregistrez l'image, puis ajoutez-la au chantier.",
    limits: ["Une image thermique se lit avec prudence : elle ne prouve pas un défaut à elle seule"],
  },
  {
    key: "hikmicro-mini2-plus-v2", insteadOf: "flir-one-edge-pro", name: "Caméra thermique HIKMICRO Mini2 Plus V2", category: "camera", tagline: "Se branche au téléphone et montre les écarts de chaleur.",
    uses: ["Chercher une fuite ou un défaut d'isolation", "Joindre une image thermique au dossier du chantier"],
    link: "phone", linkText: "Elle se branche au téléphone, en USB-C ou Lightning. Enregistrez l'image, puis ajoutez-la au chantier.",
    limits: ["Pas encore essayée avec un vrai exemplaire", "Pas de batterie : elle utilise celle du téléphone", "Une image thermique se lit avec prudence : elle ne prouve pas un défaut à elle seule"],
  },
];
export const PRODUCT_MAP = new Map(PRODUCTS.map((p) => [p.key, p]));

/** Les alternatives vraiment moins chères aujourd'hui, de la moins chère à la plus chère. Sans les deux prix, rien n'est affirmé. */
export const cheaperThan = (p: ShopProduct, all: ShopProduct[]) =>
  all.filter((x) => x.insteadOf === p.key && x.price && p.price && x.price.htCents < p.price.htCents).sort((a, b) => a.price!.htCents - b.price!.htCents);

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
 * Jamais la photo d'un modèle voisin.
 */
const TTN = "https://github.com/TheThingsNetwork/lorawan-devices/tree/master/vendor/milesight-iot", TTI = "https://github.com/TheThingsIndustries/lorawan-stack-docs/tree/master/doc/content/hardware";
const PHOTOS: Record<string, Omit<Photo, "src">> = {
  "meta-quest-3s": { credit: "WiiBoi, Wikimedia Commons, CC BY 4.0, recadrée", source: "https://commons.wikimedia.org/wiki/File:Meta_Quest_3S_Display_Unit.jpg", scene: true },
  "insta360-x5": { credit: "VlaDexa, Wikimedia Commons, CC BY 4.0, recadrée, bords prolongés", source: "https://commons.wikimedia.org/wiki/File:Insta360_X5.webp", scene: true },
  "peltor-ws-alert-xpv": { credit: "3M", source: null },
  "flir-one-edge-pro": { credit: "FLIR", source: null },
  "moa-patch": { credit: "MOA, image de concept : le produit final sera un peu différent", source: "https://moainterfaces.com/", scene: true },
  "realwear-navigator-520": { credit: "RealWear", source: null, scene: true },
  "meta-ray-ban-display": { credit: "Meta", source: null, scene: true },
  "leica-disto-x3": { credit: "Leica Geosystems", source: null, scene: true },
  "bosch-glm-50-27-cg": { credit: "Bosch Professional", source: null },
  "bosch-glm-50-27-c": { credit: "Bosch Professional", source: null },
  "ray-ban-meta-gen-2": { credit: "Meta", source: null },
  "vuzix-m400": { credit: "Vuzix", source: null, scene: true },
  "insta360-x4-air": { credit: "Insta360", source: null },
  "peltor-ws-alert-x": { credit: "3M", source: null },
  // Petite image, en attendant une plus grande de 3M.
  "3m-worktunes-connect": { credit: "3M", source: null, scene: true },
  "leica-disto-d2": { credit: "Leica Geosystems", source: null },
  "hikmicro-mini2-plus-v2": { credit: "HIKMICRO", source: null },
  "milesight-at101": { credit: "Milesight", source: TTN },
  "milesight-ws302": { credit: "Milesight", source: TTN },
  "milesight-am319": { credit: "Milesight", source: TTN },
  "milesight-em300-th": { credit: "Milesight, documentation The Things Stack, licence Apache 2.0", source: TTI },
  "milesight-am308l": { credit: "Milesight", source: TTN },
  "milesight-ug56": { credit: "Milesight, documentation The Things Stack, licence Apache 2.0", source: TTI },
  "milesight-ug65": { credit: "Milesight, documentation The Things Stack, licence Apache 2.0", source: TTI },
};
export const photoOf = (key: string): Photo | undefined => (PHOTOS[key] ? { src: `/connect/${key}.webp`, ...PHOTOS[key] } : undefined);
