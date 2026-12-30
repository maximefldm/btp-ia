# Hors ligne et synchronisation

État : Développé, pour toute l'application (T-154). Essayé réseau réellement coupé dans Chromium, ordinateur et format téléphone ; jamais sur un vrai téléphone.

## Ce qui marche sans réseau
- **Ouvrir** : presque toutes les pages que la personne a le droit de voir (Terrain, chantiers, plans et 3D, planning, clients, devis, factures, messages, stock, finances…). Une page absente mène à la liste des pages présentes, avec une recherche.
- **Saisir** : tout formulaire dont l'action est dans `src/app/_actions/offline.ts` : créer et modifier clients, chantiers, tâches, devis, dépenses avec la photo du ticket, absences, pointage, stock, messages, photos, documents, plans.
- **Enchaîner** : un client, puis son chantier, puis son devis, créés sans réseau : la fiche pas encore envoyée se choisit dans les listes (`local:<id de saisie>`), le serveur fait le lien.

**Demandent du réseau** : l'IA, les appels, le paiement en ligne, l'émission d'une facture, la signature du client, le PDF calculé par le serveur, les invitations, le portail client.

## Pages gardées
- `GET /api/offline/pages` donne la liste des pages et documents à garder, **calculée avec les droits de la personne**, du plus utile au moins utile (`services/offline-pages.ts`).
- `lib/offline/prepare.ts` la parcourt en fond : à l'ouverture, puis toutes les 20 minutes, seulement ce qui a changé. Rien en économie de données ou en 2G. Documents et modèles 3D : en Wi-Fi seulement au départ, réglable.
- Le service worker (`public/sw.js`) garde le HTML rendu par le serveur, seulement s'il porte la marque du compte ouvert (`data-btp-owner`). Ouvrir une conversation en préparation ne la marque pas comme lue.
- Les scripts de travail (« workers ») sont rendus sans adresse, pour garder les réglages passés après `#` : la carte en dépend.

## Protection de l'appareil
- Pages, titres, fichiers et saisies en attente sont **chiffrés** (AES-GCM, une clé par compte, non exportable, IndexedDB). Exceptions : les originaux lourds de photos et vidéos en attente d'envoi, et les noms des fichiers techniques.
- **Code à 6 chiffres**, facultatif (Paramètres, Cet appareil) : la clé est alors enfermée derrière le code (PBKDF2). Demandé après 5 minutes sans toucher l'application ; 10 codes faux effacent tout. Avec du réseau, le serveur répond avant que l'écran de code ne se pose : le code protège l'écran et ce qui est gardé, pas la session. Sans code, seul le verrouillage du téléphone protège.
- **7 jours** sans contact avec le serveur : tout est effacé à l'ouverture suivante.
- **Téléphone perdu** : bouton sur la fiche de la personne, ou « Tous les déconnecter » pour ses propres appareils. Sessions coupées tout de suite ; l'appareil s'efface dès qu'il retrouve du réseau (notification d'effacement si elles sont permises, sinon à l'ouverture). Même chose quand un accès est retiré.
- Changement de compte, déconnexion : pages et clé effacées. Une saisie en attente ne part qu'avec son compte.

## Saisies
- `ActionForm` retrouve seul le nom de l'action. Une action appelée hors formulaire passe par `act()`. Tout s'écrit d'abord dans la file de l'appareil, puis part par `POST /api/sync`, ou `/api/sync/files` avec des fichiers (4 Mo au plus ; au-delà, passer par Documents ou Photos).
- **Exécution unique** : table `sync_mutations` (RLS), index unique `(company_id, client_mutation_id)`. Une réponse perdue ne crée pas de doublon.
- Le serveur rejoue la **même action que la page** : mêmes droits, mêmes contrôles, même journal, au moment de l'envoi. Une saisie refusée reste dans la barre avec son motif ; « Corriger » rouvre le formulaire rempli.
- Pointage : l'heure de l'appui compte, 72 h au plus.
- Un envoi vers l'extérieur (devis, relance) resté plus de 48 h en attente demande confirmation.
- Photos et vidéos : version légère d'abord, original ensuite par morceaux de 5 Mo (`/api/media`).
- Analyses du serveur (`later: true`) : après les saisies, une par une.

## Conflits (`services/offline-replay.ts`)
- `EDITS` (client, chantier, tâche, intervenant, article, prospect) : comparaison **champ par champ** entre la fiche vue, la fiche actuelle et la saisie. Deux champs différents : les deux changements sont gardés. Le même champ : la personne choisit entre les deux valeurs.
- `WATCH` (devis, factures, commandes, absences…) : si quelqu'un d'autre a touché la fiche depuis, confirmation demandée.
- `VERSIONED` (planning, plans) : même contrôle sur la version.
- Rien n'est écrasé sans que la personne l'ait vu.

## Ajouter
- **Une page** : une ligne dans `services/offline-pages.ts`, avec son droit.
- **Une saisie** : une entrée dans `OFFLINE_FORMS` ou `OFFLINE_CALLS` ; dans `EDITS` ou `WATCH` si elle modifie une fiche. Ne jamais y mettre un paiement, un numéro légal de facture ou une action de sécurité.

## Applications Android / iOS (Capacitor 9)
Coque native qui charge le serveur de production (`capacitor.config.ts`) ; le hors ligne est celui décrit ci-dessus.
Construction, signature, essais et fiches : `BTP_Project/MAGASINS.md`. Sur iPhone, le hors ligne exige le domaine du serveur dans `WKAppBoundDomains` (écrit par `npm run mobile:sync`).

## Limites connues
- Jamais essayé sur un vrai téléphone.
- Application fermée : l'envoi attend sa réouverture (Background Sync n'existe pas sur iOS).
- Un iPhone peut effacer les données d'un site jamais rouvert ; l'application des magasins et l'icône installée y échappent davantage.
- Documents gardés d'avance : 20 Mo par fichier au plus, 150 fichiers au plus, chantiers en cours seulement.

## Jumeau et « Montrer et dire » (T-107)
- Pages gardées : `/sites/:id/jumeau`, `/capture`, `/passeports/:id`. L'adresse demandée (`?zone=`, `?site=`) fait foi, même si la copie gardée venait d'une autre pièce.
- Un envoi part dans l'ordre : fiche, fichiers, enregistrements, analyse. L'analyse attend les fichiers de sa fiche ; l'identifiant est créé sur l'appareil, un double envoi ne crée rien.
- Un enregistrement reste sur l'appareil tant que la transcription ne répond pas. Le son n'est jamais gardé par le serveur.
- Demandent du réseau : l'analyse par l'IA, le lien du passeport, le PDF, le rangement d'éléments entre zones.
