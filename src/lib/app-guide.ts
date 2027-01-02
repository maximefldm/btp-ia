import type { Permission } from "@/server/permissions/catalog";

/**
 * Mode d'emploi de l'application, lu par l'assistant (outil `app_guide`) avant d'expliquer où se trouve un écran.
 * Noms exacts du menu et des boutons : à tenir à jour quand un écran change. « Module > Onglet » : le module dans le menu, l'onglet en haut de la page.
 */
export interface GuideEntry {
  where: string;
  href: string;
  how: string;
  permission?: Permission;
  /** Absent de l'application des magasins (D-046). */
  webOnly?: boolean;
}

export const APP_GUIDE: GuideEntry[] = [
  { where: "Assistant (page d'arrivée)", href: "/", how: "Tout se demande ici, écrit ou dicté, avec photos et PDF. Sur téléphone, la barre « Écrivez à l'assistant… » est présente en bas de chaque page. Dans la conversation même, on relie ses comptes (« qu'est-ce qui n'est pas branché ? »), on change les réglages avec un bouton Valider, on fait les simulations avec les curseurs, on crée et on modifie une pièce en 3D (« mets le lavabo à gauche ») et on ouvre une page de l'application sans quitter la discussion. En dessous : ce qui attend une décision, puis les chiffres du jour. Les conversations passées sont dans le menu, sous les modules (sur téléphone : bouton « Conversations »)." },
  { where: "Équipe > Terrain", href: "/field", how: "Pointer (« Commencer » puis « Terminer ma journée »), voir ses tâches du jour, envoyer photos, vidéos et messages. Marche sans réseau : tout part au retour du réseau." },
  { where: "Équipe > Pointage (« Mes heures » pour un ouvrier)", href: "/time", permission: "time.read", how: "Heures de la semaine. « Saisir des heures » pour un oubli, « Corriger mes heures » pour une erreur. Une heure déjà validée ne peut plus être supprimée. Celles du patron sont validées d'office." },
  { where: "Équipe > Absences", href: "/team/absences", permission: "absences.read", how: "« Demander une absence », envoyer un arrêt maladie en photo, suivre la réponse, « Modifier » pour corriger les dates. Les responsables y acceptent ou refusent les demandes." },
  { where: "Messages > Équipe", href: "/messages", permission: "messaging.read", how: "Conversations de l'équipe et des chantiers. « Nouvelle conversation » pour écrire à quelqu'un, avec photos et vocaux." },
  { where: "Messages > Appels", href: "/messages/appels", permission: "messaging.write", how: "Appeler un collègue en voix ou en vidéo, par internet. Pendant l'appel, « Écrire l'appel » le met par écrit si les deux sont d'accord ; le brief et les actions à valider arrivent ensuite ici." },
  { where: "Messages > Boîte de réception", href: "/inbox", permission: "inbox.read", how: "Emails, WhatsApp, SMS et appels des clients, une fois les comptes reliés dans Paramètres > Connexions." },
  { where: "Chantiers > Tous les chantiers", href: "/sites", permission: "sites.read", how: "Liste des chantiers. Ouvrir un chantier : tâches, équipe, documents, photos, incidents. Bouton « Carte » pour les voir sur une carte, en plan, en photo aérienne ou en 3D, et y placer un chantier sans position." },
  { where: "Chantiers > Montrer et dire", href: "/capture", permission: "documents.write", how: "Montrer des photos ou une vidéo en parlant : l'IA prépare la suite, à valider." },
  { where: "Chantiers > Scanner", href: "/scanner", how: "Tout ce que la caméra met dans l'application : une pièce, le chantier en parlant, un ticket, un plan papier, une étiquette de matériel." },
  { where: "Chantiers > Scanner > Une pièce", href: "/scanner/piece", permission: "documents.write", how: "Sur téléphone : viser chaque coin de la pièce au sol, puis portes et fenêtres ; le plan et la 3D se créent. C'est une estimation, à ajuster en mesurant un mur. Scan mesuré seulement dans l'application sur iPhone Pro et iPad Pro." },
  { where: "Chantiers > Plans et 3D", href: "/sites/drawings", permission: "documents.read", how: "Dessiner un plan, le voir en 3D, déposer un plan existant." },
  { where: "Équipe > Planning", href: "/planning", permission: "tasks.read", how: "Tâches et affectations. Vues « Calendrier », « Charge » et « Vue Gantt » ; « Nouvelle tâche » pour en ajouter une." },
  { where: "Équipe > Équipes", href: "/team", permission: "team.read", how: "Salariés et sous-traitants, disponibilités, habilitations. « Inviter quelqu'un » (ouvrier, chef, bureau, sous-traitant, alternant ou intérimaire) prépare un lien, un code et un QR code à lui donner par SMS, WhatsApp, email ou de la main à la main. « Ajouter une personne » crée une fiche, sans donner d'accès à l'application." },
  { where: "Chantiers > Documents", href: "/documents", permission: "documents.read", how: "Tous les plans, photos, contrats et PDF, avec recherche. « Ajouter des documents » pour en déposer." },
  { where: "Matériel > Stock et achats", href: "/stock", permission: "stock.read", how: "Articles, matériel, commandes aux fournisseurs. Le matériel étiqueté se retrouve en scannant son QR code." },
  { where: "Chantiers > À surveiller", href: "/a-surveiller", permission: "sites.read", how: "« Ce qui ne colle pas » : un devis, une commande ou une facture se contredisent. « Ce qui peut arriver » : retards, impayés, manque de monde. Pour chaque point : « Je m'en occupe », « Confier à quelqu'un » ou « Ce n'est pas un problème »." },
  { where: "Chantiers > Passeports", href: "/passeports", permission: "sites.read", how: "Le carnet de santé d'un bâtiment : travaux faits, équipements posés, notices, garanties et entretiens, à remettre au client." },
  { where: "Chantiers > Litiges", href: "/litiges", permission: "sites.read", how: "Préparer un dossier en cas de désaccord : l'application rassemble photos, messages et documents utiles." },
  { where: "Argent > Trésorerie", href: "/finance/cash", permission: "finance.read", how: "L'argent sur le compte dans les trois mois à venir. La première fois, déposer le relevé de la banque : solde, salaires, charges et TVA se remplissent seuls, il reste à confirmer. Sans relevé, un seul chiffre à écrire, le solde. Ensuite « Mettre à jour mon solde »." },
  { where: "Argent > Simulations", href: "/simulations", permission: "finance.read", how: "Voir l'effet d'une décision avant de la prendre. « Et si… ? » ouvre le simulateur : une question, des curseurs, la courbe du compte. « Ce devis va-t-il rapporter ? » part d'un devis." },
  { where: "Matériel > Connect", href: "/connect", permission: "stock.read", how: "Appareils connectés pour le chantier : catalogue, commande, suivi du matériel et capteurs." },
  { where: "Matériel > Matériaux et déchets", href: "/materiaux", permission: "stock.read", how: "Restes de matériaux à réutiliser et bordereaux de déchets." },
  { where: "Clients > Clients", href: "/clients", permission: "clients.read", how: "Fiches des clients et des prospects, avec leurs échanges." },
  { where: "Clients > Devis", href: "/quotes", permission: "quotes.read", how: "Créer un devis, le remplir puis « Envoyer au client » depuis le devis ouvert. Le client signe en ligne avec un code reçu par email, ou « Faire signer sur place ». Boutons « Base de prix », « Métrés » et « Modèles » en haut de la liste." },
  { where: "Clients > Factures", href: "/invoices", permission: "invoices.read", how: "« Nouvelle facture », ou « Préparer la facture » depuis un devis accepté. Une facture est un brouillon jusqu'à « Émettre la facture » ; ensuite elle ne se modifie plus, on la corrige avec un avoir. « Envoyer par email » depuis la facture ouverte." },
  { where: "Argent > Finances", href: "/finance", permission: "finance.read", how: "Encaissé, facturé, dépenses et rentabilité par chantier. « Photo du ticket » enregistre une dépense depuis une photo." },
  { where: "Clients > Prospection", href: "/prospects", permission: "prospects.read", how: "Prospects, campagnes email, annonces de travaux et publicités." },
  { where: "Clients > Avis Google", href: "/avis", permission: "prospects.read", how: "Avis de la fiche Google et réponses, une fois la fiche reliée." },
  { where: "Clients > Réseaux sociaux", href: "/publications", permission: "prospects.read", how: "Préparer et programmer des publications avec les photos des chantiers." },
  { where: "Clients > Mon site web", href: "/site-web", permission: "admin.settings", webOnly: true, how: "Créer et modifier le site internet de l'entreprise." },
  { where: "Paramètres > Automatisations", href: "/automations", permission: "automations.read", how: "Ce qui se fait tout seul : relances, rappels, alertes, messages." },
  { where: "Paramètres > Paiement des factures (BTP IA Paiements)", href: "/settings/payments", permission: "admin.settings", how: "Réservé au patron. Ouvrir le compte de paiement, voir l'argent encaissé et les versements vers la banque, régler l'acompte à la signature et le paiement en 2 ou 3 fois. 0 % de commission. Sur une facture émise : « Encaisser sur place » montre un QR code que le client scanne pour payer." },
  { where: "Paramètres > Entreprise", href: "/settings/entreprise", permission: "admin.settings", how: "Nom, SIRET, adresse, TVA. Les mentions des devis et factures et les relances des impayés ont chacune leur rubrique dans Paramètres." },
  { where: "Paramètres > Membres et invitations", href: "/settings/membres", permission: "admin.users", how: "Donner accès à l'application à un salarié : « Créer l'invitation » avec son email et son rôle." },
  { where: "Paramètres > Permissions", href: "/settings/permissions", permission: "admin.permissions", how: "Ce que chaque rôle ou chaque personne peut voir et faire." },
  { where: "Paramètres > Connexions", href: "/settings/connections", permission: "admin.settings", how: "Relier sa boîte mail, WhatsApp et un numéro de téléphone." },
  { where: "Paramètres > Notifications", href: "/settings/notifications", how: "Choisir les alertes reçues dans l'application, par email ou sur le téléphone." },
  { where: "Paramètres > Mon assistant", href: "/settings/assistant", permission: "ai.use", how: "Ce que l'assistant fait seul ou après accord, et ce qu'il a retenu : chaque souvenir peut être effacé." },
  { where: "Paramètres > Sécurité du compte", href: "/settings/security", how: "Mot de passe, double authentification facultative, avec une application de codes, données personnelles, suppression du compte. Mot de passe oublié : le lien est sous le formulaire de connexion, un code arrive par email." },
  { where: "Découverte de l'application", href: "/decouvrir", how: "La conversation de la première arrivée : l'assistant explique chaque fonction, montre un exemple, et règle l'application d'après les réponses. « Mes réponses » permet de relire ou de changer chaque choix. Aussi dans Aide, bouton « Revoir la visite »." },
  { where: "Configuration guidée", href: "/setup?vue=liste", permission: "admin.settings", how: "Ce qui est déjà rempli, ce qui manque, et l'import d'un fichier de clients ou de salariés." },
  { where: "Bas du menu", href: "/aide", how: "Passer l'écran en clair ou en sombre, se déconnecter." },
  { where: "Aide et contact", href: "/aide", how: "Écrire à l'équipe BTP IA, signaler un problème avec une photo, suivre la réponse." },
];
