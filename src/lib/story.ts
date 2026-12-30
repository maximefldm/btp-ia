import type { ModuleKey } from "./modules";

/** Qui fait le travail : l'application seule, l'application puis un accord du patron, ou l'application quand on le lui demande. */
export type By = "auto" | "ok" | "ask";
/** Ce dont une promesse a besoin pour être vraie dans CETTE entreprise. L'état réel est lu sur le serveur (services/story.ts). */
export type Need = "ai" | "mail" | "phone" | "whatsapp" | "google" | "social" | "card" | "photos" | "tenders" | "ads" | "order" | "weekly" | "appointment" | "supplier" | "documents" | "site" | "balance" | "restock" | "reminder" | "absence" | "extra" | "delivery" | "docs30" | "unusual";
/** `on` : marche maintenant. `off` : à activer. `link` : attend un compte à relier. `soon` : attend l'ouverture du service par BTP IA. */
export type State = { is: "on" } | { is: "off" | "link"; href: string } | { is: "soon" };
export interface Deed { by: By; text: string; need?: Need }
export interface Chapter {
  module: ModuleKey;
  photo: string;
  short: string;
  title: string;
  /** Ce que la personne vit aujourd'hui, avec un logiciel ordinaire. */
  before: string;
  /** Une scène inventée, toujours marquée « Exemple ». */
  scene: { who: "client" | "team" | "ia" | "you"; text: string }[];
  does: Deed[];
  say?: string;
}

/** Vos journées, aujourd'hui et avec BTP IA : ouvre la présentation. */
export const CONTRAST: [string, string][] = [
  ["Le devis signé, vous recopiez tout dans un chantier", "Le chantier est prêt : tâches, dossier, échéancier, matériel"],
  ["Vous découvrez le retard quand il est là", "Vous êtes prévenu avant, avec la cause"],
  ["Vous relancez les impayés quand vous y pensez", "La relance est écrite au bon moment"],
  ["Le soir, vous rangez les photos et les papiers", "Ils se classent seuls dans le bon chantier"],
];

/** La présentation du patron : ce que l'application fait à sa place, dans l'ordre d'un chantier. Chaque ligne existe dans le code. */
export const STORY: Chapter[] = [
  {
    module: "messages", photo: "/site-artisan/reparation-toit.webp", short: "Téléphone et messages", title: "Vous êtes sur le toit. Il répond.",
    before: "Vous rappelez le soir. Le client a déjà trouvé quelqu'un d'autre.",
    scene: [{ who: "client", text: "Bonjour, j'ai une fuite sous l'évier, vous pouvez passer ?" }, { who: "ia", text: "Demande notée, adresse prise. Je vous propose jeudi à 9 h, à confirmer." }],
    does: [
      { by: "auto", text: "Il décroche à votre place et note la demande", need: "phone" },
      { by: "auto", text: "Les vocaux WhatsApp des clients deviennent du texte", need: "whatsapp" },
      { by: "ok", text: "Un rendez-vous ou des travaux demandés dans un message deviennent une action prête", need: "ai" },
      { by: "ask", text: "La réponse au client est écrite, avec ce qu'il sait du chantier", need: "ai" },
      { by: "auto", text: "Le client reçoit un rappel avant votre rendez-vous", need: "appointment" },
      { by: "auto", text: "Le client reçoit un point sur ses travaux chaque semaine", need: "weekly" },
    ],
    say: "À qui dois-je répondre en premier ?",
  },
  {
    module: "clients", photo: "/site-artisan/facade.webp", short: "Nouveaux clients", title: "Il cherche du travail pendant que vous travaillez",
    before: "Vous payez pour des contacts, ou vous passez vos soirées sur les annonces.",
    scene: [{ who: "ia", text: "Nouvel appel d'offres : ravalement d'une école, à 12 km. Réponse avant le 20." }, { who: "you", text: "Garde-le, j'y réponds demain." }],
    does: [
      { by: "auto", text: "Il cherche les marchés publics de votre métier, près de chez vous", need: "tenders" },
      { by: "auto", text: "Il répond aux demandes de travaux dès qu'elles arrivent", need: "ads" },
      { by: "auto", text: "Il répond à vos avis Google", need: "google" },
      { by: "ask", text: "Il écrit et programme vos publications sur les réseaux", need: "social" },
      { by: "ask", text: "Il refait votre site web, en option" },
    ],
    say: "Trouve-moi des chantiers près d'ici.",
  },
  {
    module: "clients", photo: "/site-artisan/salle-de-bains.webp", short: "Devis", title: "Vous parlez, le devis s'écrit",
    before: "Le dimanche, vous tapez vos devis ligne par ligne.",
    scene: [{ who: "you", text: "Salle de bains de 6 m², douche à l'italienne, faïence jusqu'au plafond." }, { who: "ia", text: "Devis prêt avec vos prix. Attention : il manque l'évacuation des gravats." }],
    does: [
      { by: "ask", text: "Vous dictez, il remplit les lignes avec vos prix", need: "ai" },
      { by: "ask", text: "Il lit le plan du client et en sort les quantités", need: "ai" },
      { by: "ask", text: "La maison apparaît en 3D, meublée, et le client s'y promène" },
      { by: "ask", text: "Avant de vous engager, vous voyez ce que le chantier va vous laisser" },
      { by: "ask", text: "Le client signe sur son téléphone", need: "mail" },
    ],
    say: "Prépare un devis de salle de bains pour M. Bernard.",
  },
  {
    module: "chantiers", photo: "/site-artisan/charpente.webp", short: "Devis signé", title: "Signé. Le chantier est déjà prêt.",
    before: "Vous recopiez le devis dans un planning, une liste de courses et un dossier.",
    scene: [{ who: "client", text: "Devis signé, 14 200 €." }, { who: "ia", text: "Chantier créé : 9 tâches, acompte à facturer, 12 matériaux à prévoir. Je valide ?" }],
    does: [
      { by: "ok", text: "Le chantier se crée en entier : tâches, dossier, échéancier, matériel", need: "site" },
      { by: "auto", text: "L'équipe a sa discussion et ses documents, sans rien configurer" },
      { by: "auto", text: "Un travail en plus est demandé ? Vous êtes prévenu pour le faire payer", need: "extra" },
      { by: "ok", text: "Le chantier se termine ? La facture de solde est préparée", need: "balance" },
    ],
    say: "Crée le chantier de Mme Garnier.",
  },
  {
    module: "chantiers", photo: "/site-artisan/plomberie.webp", short: "Sur le chantier", title: "Il suffit de montrer et de parler",
    before: "Le compte rendu attend le soir, et on en oublie la moitié.",
    scene: [{ who: "team", text: "J'ai fini la chape, il manque deux sacs, et le mur du fond est humide." }, { who: "ia", text: "Noté : tâche terminée, 2 sacs à commander, humidité signalée avec la photo." }],
    does: [
      { by: "ask", text: "On filme, on parle : le compte rendu et les actions s'écrivent", need: "ai" },
      { by: "auto", text: "Photos et documents se classent dans le bon chantier" },
      { by: "auto", text: "Il regarde les photos et signale ce qui paraît mal fait", need: "photos" },
      { by: "auto", text: "Sans réseau, tout est gardé, puis envoyé au retour" },
    ],
    say: "Résume ce qui s'est passé aujourd'hui sur mes chantiers.",
  },
  {
    module: "chantiers", photo: "/site-artisan/chantier-bois.webp", short: "Problèmes à venir", title: "Il voit le problème avant vous",
    before: "Un logiciel range vos informations. Il ne vous dit pas qu'elles se contredisent.",
    scene: [{ who: "ia", text: "Le chantier Lambert finira 6 jours en retard : la livraison des fenêtres a glissé." }, { who: "ia", text: "Paul est prévu à deux endroits mardi. Karim est libre." }],
    does: [
      { by: "auto", text: "Retards et dépassements de budget annoncés à l'avance, avec la cause" },
      { by: "auto", text: "Pluie, vent ou gel prévus sur un chantier" },
      { by: "auto", text: "Une personne prévue à deux endroits le même jour" },
      { by: "auto", text: "Un devis, une commande et une facture qui ne disent pas la même chose" },
      { by: "auto", text: "Des travaux faits en plus et jamais facturés" },
      { by: "auto", text: "Chaque matin, ce qui compte aujourd'hui, et rien d'autre" },
    ],
    say: "Quels chantiers vont finir en retard ?",
  },
  {
    module: "materiel", photo: "/site-artisan/electricien.webp", short: "Achats", title: "Ce qui manque est déjà dans le panier",
    before: "Un ouvrier s'arrête une demi-journée pour un carton de vis.",
    scene: [{ who: "ia", text: "Il reste 8 sacs de colle, il en faut 14 lundi. Commande prête : 6 sacs, 92 €." }, { who: "you", text: "Vas-y." }],
    does: [
      { by: "ok", text: "Le stock baisse : la commande est prête, chez le bon fournisseur", need: "restock" },
      { by: "auto", text: "Sous le plafond que vous fixez, la commande part toute seule", need: "order" },
      { by: "auto", text: "Un fournisseur en retard est relancé", need: "supplier" },
      { by: "auto", text: "Une livraison glisse ? Il dit quelles tâches sont touchées", need: "delivery" },
      { by: "auto", text: "Un surplus ici peut servir ailleurs : il vous le dit avant l'achat" },
    ],
    say: "Que faut-il commander en priorité ?",
  },
  {
    module: "equipe", photo: "/site-artisan/charpentiers.webp", short: "Équipe", title: "Un absent à 7 h, une solution à 7 h 01",
    before: "Vous passez dix appels avant le premier café.",
    scene: [{ who: "team", text: "Je suis malade, je ne viens pas aujourd'hui." }, { who: "ia", text: "2 tâches touchées chez Lambert. Lucas est libre et sait le faire." }],
    does: [
      { by: "auto", text: "Une absence : il dit qui est touché, et qui peut remplacer", need: "absence" },
      { by: "auto", text: "Un pointage oublié est signalé" },
      { by: "auto", text: "Les papiers d'un sous-traitant sont surveillés 30 jours avant leur fin", need: "docs30" },
      { by: "auto", text: "Une attestation manquante est redemandée au sous-traitant", need: "documents" },
      { by: "ask", text: "Un nouvel ouvrier rejoint l'équipe avec un simple code" },
    ],
    say: "Qui est disponible demain ?",
  },
  {
    module: "argent", photo: "/site-artisan/cuisine.webp", short: "Argent", title: "Vous êtes payé sans courir après",
    before: "Vous découvrez que le compte est vide le jour des salaires.",
    scene: [{ who: "ia", text: "Facture de M. Bernard : 7 jours de retard. La relance est écrite, je l'envoie ?" }, { who: "ia", text: "Compte sous zéro le 28 si rien ne rentre. Deux factures suffisent à l'éviter." }],
    does: [
      { by: "ok", text: "Les relances sont écrites à 7 jours, puis à 14 jours de retard", need: "reminder" },
      { by: "auto", text: "Déposez un relevé : il reconnaît les factures payées et remplit votre trésorerie" },
      { by: "auto", text: "Il prévient avant que le compte passe sous zéro" },
      { by: "auto", text: "Une dépense inhabituelle est signalée", need: "unusual" },
      { by: "ask", text: "« Et si j'embauchais ? » La réponse en une courbe" },
      { by: "ask", text: "Vos clients paient par carte, l'acompte aussi", need: "card" },
    ],
    say: "Et si j'embauchais une personne ?",
  },
  {
    module: "chantiers", photo: "/site-artisan/maison.webp", short: "Après les travaux", title: "Le chantier est fini, il s'en souvient",
    before: "Deux ans plus tard, un client conteste. Vous cherchez une photo dans trois téléphones.",
    scene: [{ who: "client", text: "Vous n'aviez jamais parlé de cette fissure." }, { who: "ia", text: "Retrouvé : photo du 12 mars, message du client le 13, et le compte rendu signé." }],
    does: [
      { by: "ask", text: "Un litige : photos, messages et documents rassemblés dans un dossier" },
      { by: "ask", text: "Le client reçoit le carnet de sa maison : ce qui a été posé, où, et quand" },
      { by: "auto", text: "Les entretiens à prévoir sont rappelés, donc du travail en plus" },
      { by: "auto", text: "Les règles du bâtiment qui changent sont surveillées pour vous" },
    ],
    say: "Retrouve la photo de l'évacuation chez Mme Lambert.",
  },
];

/** Ce qui ne se négocie pas : dernier chapitre avant le bilan. */
export const CONTROL: { title: string; text: string }[] = [
  { title: "Rien d'important ne part sans vous", text: "Factures, paiements et suppressions attendent toujours votre accord." },
  { title: "Vous choisissez sa liberté", text: "Domaine par domaine : il propose, il prépare, ou il fait." },
  { title: "Tout est écrit", text: "Ce qu'il a fait, quand et pourquoi, dans un journal." },
  { title: "Un bouton « Défaire »", text: "Presque tout ce qu'il fait seul s'annule pendant 7 jours." },
];
