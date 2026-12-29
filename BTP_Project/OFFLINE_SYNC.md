# Hors ligne et synchronisation

État : Développé (espace Terrain, contrôle, mémoire, simulateurs). Applications natives : configuration prête, génération à faire sur un poste avec Android Studio / Xcode.

## Ce qui marche sans réseau
L'espace **Terrain** (`/field`), page de démarrage de l'application installée :
- pointage début / fin (heure réelle de l'action, GPS facultatif) ;
- tâches du jour : commencer, terminer ;
- photos et vidéos de chantier, prises dans l'application ou choisies dans le téléphone ;
- message à l'équipe du chantier.

**Contrôle** (tous chantiers et par chantier), **Mémoire**, **Simuler avant de signer**, **Simulateur financier** : consultation, calculs et saisies (voir « Pages gardées et formulaires »). **Automatisations** : consultation.

Les autres pages demandent du réseau ; hors ligne, un écran liste les pages disponibles sur l'appareil.

## Fonctionnement
- **Instantané** : `GET /api/sync` renvoie la journée de l'utilisateur (chantiers actifs, tâches de J-1 à J+14, pointage en cours), filtrée par ses permissions. Gardé dans IndexedDB.
- **File locale** : chaque action reçoit un identifiant client (UUID) et part dans IndexedDB, rattachée au compte (`utilisateur:entreprise`). L'écran affiche l'état attendu (affichage optimiste) et le nombre d'envois en attente.
- **Envoi** : au retour du réseau, au chargement et toutes les 30 s. `POST /api/sync` (lot de 50 opérations, dans l'ordre de saisie) puis `POST /api/sync/photo` (multipart) pour chaque photo.
- **Photos et vidéos en deux temps** : une version légère (4 Mo au plus) part d'abord, l'équipe la voit tout de suite. L'original suit en arrière-plan, par morceaux de 5 Mo envoyés au stockage (`/api/media`) ; après une coupure, seuls les morceaux manquants repartent. Un original refusé reste sur l'appareil, que la personne peut récupérer.
- **Exécution unique** : table `sync_mutations` (RLS), index unique `(company_id, client_mutation_id)`. Une ligne « processing » est posée avant l'exécution : un envoi en double, même simultané, ne passe qu'une fois et reçoit le même résultat. Une erreur technique libère la ligne pour un nouvel essai.
- **Règles serveur** : chaque opération passe par les services métier (permissions, validations, journal). Pointage antidaté : 72 h maximum, jamais dans le futur, sans chevauchement avec une période déjà pointée. Une opération refusée apparaît dans « Saisies refusées » avec le motif.
- **Service worker** (`public/sw.js`) : ressources statiques Next en cache, pages de la liste `KEEP` gardées pour l'ouverture sans réseau. Aucune réponse d'API ni aucun document n'est mis en cache.
- **Déconnexion** : la page de connexion efface l'instantané, les refus et les pages en cache. La file non envoyée reste, rattachée à son compte, et ne part qu'avec ce compte.
**Contrôle qualité**, **Matériaux et déchets**, **Risques à venir** : préparées d'avance ; défauts, endroits, photos, surplus, transferts, évacuations et décisions gardés puis envoyés. **Dossier de fin de chantier**, **Litiges**, **Vigie**, **Comparateur**, **Capacité** : consultables une fois ouverts ; équipements, notes de litige et suites à donner gardés. Demandent du réseau : comparaison par l'IA, commande, remise au client, PDF.

## Pages gardées et formulaires (T-106)
**Consultation.** Le service worker garde la page telle que le serveur l'a rendue, donc déjà filtrée par les droits de la personne.
- Une page de la liste est gardée quand elle est ouverte. Une fois par heure, avec du réseau, `OfflineBar` prépare aussi Terrain, Contrôle (six chantiers actifs au plus) et Mémoire, sauf en économie de données ou en 2G. Les pages d'argent ne sont gardées qu'une fois ouvertes.
- Un seul compte et une seule entreprise à la fois : un changement efface tout. Effacées aussi à la déconnexion, si la session est retirée (au premier retour du réseau), et après 7 jours. 80 pages au plus.
- Les données gardées ne sont pas chiffrées par l'application : elles dépendent du verrouillage du téléphone.

**Saisies.** `ActionForm` avec `offline={{ form, label }}` écrit d'abord dans la file de l'appareil, puis envoie par `POST /api/sync` (`kind: "form"`). Le même identifiant sert à chaque essai : une réponse perdue ne crée pas de doublon. Le serveur appelle le service métier déclaré dans `src/server/services/offline-ops.ts`.
- Analyses du serveur (contrôle, lecture par l'IA) : `later: true`. Avec du réseau, elles partent tout de suite ; sans réseau, elles attendent et passent après les saisies, une par une.
- Les formulaires sans `offline` gardent la saisie à l'écran et demandent de réessayer. C'est voulu pour l'avenant et les réglages.

**Conflits.** Le formulaire envoie l'état vu par la personne (`seen`). Si un collègue a décidé entre-temps, rien n'est écrasé : la saisie est refusée avec le nom et la date. Une opération restée « processing » plus de 10 minutes est refusée avec demande de vérification.

**État.** `OfflineBar` (toutes les pages sauf Terrain, qui a le sien) : hors ligne, date des données, saisies en attente, refus. Rien quand tout est à jour.

**Ajouter une page** : son chemin à la fin de `KEEP` dans `public/sw.js` (et dans `prepare` de `(app)/layout.tsx` si elle doit être prête sans avoir été ouverte). **Ajouter un formulaire** : une entrée à la fin de `FORMS` et la propriété `offline`.

## Applications Android / iOS (Capacitor 9)
Coque native qui charge le serveur de production (`capacitor.config.ts`) ; le hors ligne est celui décrit ci-dessus.
Construction, signature, essais et fiches : `BTP_Project/MAGASINS.md`. Sur iPhone, le hors ligne exige le domaine du serveur dans `WKAppBoundDomains` (écrit par `npm run mobile:sync`).

## Limites connues
- Essayé avec Chromium (ordinateur et format téléphone), réseau coupé ; jamais sur un vrai téléphone.
- Les conflits de tâches suivent la règle serveur (dernier statut reçu) ; pas de fusion champ par champ.
- La synchronisation en arrière-plan quand l'application est fermée dépend du système (Background Sync non disponible sur iOS).

## Plans et documents hors ligne
- L'instantané terrain liste les plans, documents, contrats et rapports des chantiers actifs que l'utilisateur peut lire (60 au plus, 20 Mo maximum chacun). Les photos et les factures n'y figurent pas.
- Rien n'est téléchargé automatiquement : l'utilisateur choisit « Garder hors ligne ». Le fichier passe par la route contrôlée `/api/documents/<id>` puis il est stocké dans IndexedDB (magasin `files`, rattaché au compte). Le service worker ne met toujours aucun document en cache.
- Ouverture sans réseau par une URL `blob:` locale. Le stockage persistant est demandé au navigateur (`navigator.storage.persist`).
- Ménage : un fichier d'un autre compte, ou absent du dernier instantané reçu en ligne (droits retirés, chantier terminé), est effacé. Tous les fichiers sont effacés à la déconnexion (`clearPersonalData`).

## Jumeau et « Montrer et dire » (T-107)
- Pages gardées : `/sites/:id/jumeau`, `/capture`, `/passeports/:id`. L'adresse demandée (`?zone=`, `?site=`) fait foi, même si la copie gardée venait d'une autre pièce.
- Un envoi part dans l'ordre : fiche, fichiers, enregistrements, analyse. L'analyse attend les fichiers de sa fiche ; l'identifiant est créé sur l'appareil, un double envoi ne crée rien.
- Un enregistrement reste sur l'appareil tant que la transcription ne répond pas. Le son n'est jamais gardé par le serveur.
- Demandent du réseau : l'analyse par l'IA, le lien du passeport, le PDF, le rangement d'éléments entre zones.
