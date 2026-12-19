# Hors ligne et synchronisation

État : Développé (espace Terrain). Applications natives : configuration prête, génération à faire sur un poste avec Android Studio / Xcode.

## Ce qui marche sans réseau
L'espace **Terrain** (`/field`), page de démarrage de l'application installée :
- pointage début / fin (heure réelle de l'action, GPS facultatif) ;
- tâches du jour : commencer, terminer ;
- photos de chantier (appareil photo du téléphone) ;
- message à l'équipe du chantier.

Les autres pages demandent du réseau ; hors ligne, elles renvoient vers une page qui propose l'espace Terrain.

## Fonctionnement
- **Instantané** : `GET /api/sync` renvoie la journée de l'utilisateur (chantiers actifs, tâches de J-1 à J+14, pointage en cours), filtrée par ses permissions. Gardé dans IndexedDB.
- **File locale** : chaque action reçoit un identifiant client (UUID) et part dans IndexedDB, rattachée au compte (`utilisateur:entreprise`). L'écran affiche l'état attendu (affichage optimiste) et le nombre d'envois en attente.
- **Envoi** : au retour du réseau, au chargement et toutes les 30 s. `POST /api/sync` (lot de 50 opérations, dans l'ordre de saisie) puis `POST /api/sync/photo` (multipart) pour chaque photo.
- **Exécution unique** : table `sync_mutations` (RLS), index unique `(company_id, client_mutation_id)`. Une ligne « processing » est posée avant l'exécution : un envoi en double, même simultané, ne passe qu'une fois et reçoit le même résultat. Une erreur technique libère la ligne pour un nouvel essai.
- **Règles serveur** : chaque opération passe par les services métier (permissions, validations, journal). Pointage antidaté : 72 h maximum, jamais dans le futur, sans chevauchement avec une période déjà pointée. Une opération refusée apparaît dans « Saisies refusées » avec le motif.
- **Service worker** (`public/sw.js`) : ressources statiques Next en cache, page Terrain en cache pour l'ouverture sans réseau. Aucune réponse d'API ni aucun document n'est mis en cache.
- **Déconnexion** : la page de connexion efface l'instantané, les refus et la page en cache. La file non envoyée reste, rattachée à son compte, et ne part qu'avec ce compte.

## Applications Android / iOS (Capacitor 9)
Coque native qui charge le serveur de production (`capacitor.config.ts`) ; le hors ligne est celui décrit ci-dessus.
1. `CAP_SERVER_URL=https://app.exemple.fr npx cap add android` (et/ou `ios`).
2. Android : permissions `CAMERA` et `ACCESS_FINE_LOCATION` dans `AndroidManifest.xml`. iOS : `NSCameraUsageDescription` et `NSLocationWhenInUseUsageDescription` dans `Info.plist`.
3. `npm run mobile:sync`, puis build et signature dans Android Studio / Xcode.

## Limites connues
- Les conflits de tâches suivent la règle serveur (dernier statut reçu) ; pas de fusion champ par champ.
- Pas de consultation hors ligne des plans et documents (volume et confidentialité) : à concevoir si besoin (T-049).
- La synchronisation en arrière-plan quand l'application est fermée dépend du système (Background Sync non disponible sur iOS).

## Plans et documents hors ligne
- L'instantané terrain liste les plans, documents, contrats et rapports des chantiers actifs que l'utilisateur peut lire (60 au plus, 20 Mo maximum chacun). Les photos et les factures n'y figurent pas.
- Rien n'est téléchargé automatiquement : l'utilisateur choisit « Garder hors ligne ». Le fichier passe par la route contrôlée `/api/documents/<id>` puis il est stocké dans IndexedDB (magasin `files`, rattaché au compte). Le service worker ne met toujours aucun document en cache.
- Ouverture sans réseau par une URL `blob:` locale. Le stockage persistant est demandé au navigateur (`navigator.storage.persist`).
- Ménage : un fichier d'un autre compte, ou absent du dernier instantané reçu en ligne (droits retirés, chantier terminé), est effacé. Tous les fichiers sont effacés à la déconnexion (`clearPersonalData`).
