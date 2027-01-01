# App Store, Google Play et Windows

État au 2026-12-28 : applications construites et essayées sur appareils simulés par GitHub Actions. Aucun envoi : les comptes développeur manquent.

## Identité
- Nom : **BTP IA**. Identifiant : `fr.btpia.app`, **définitif dès le premier envoi**.
- L'adresse du serveur est écrite dans l'application (`CAP_SERVER_URL`). Changer de domaine demande une nouvelle version. Adresse choisie : `https://app.btpia.eu` (D-095), à mettre dans la variable une fois la bascule faite (DEPLOYMENT.md).
- Marque du navigateur : `BTPIA-App/1.0`, avec ` push` si les notifications sont construites. Le serveur la lit (`src/server/lib/native.ts`).

## Construire
| Besoin | Commande |
|---|---|
| Préparer les projets | `CAP_SERVER_URL=https://… npm run mobile:sync` (Node 24) |
| Refaire les icônes | `node scripts/mobile/icons.mjs` |
| Images des fiches | `node scripts/mobile/fiches.mjs <dossier des essais> <iphone\|ipad\|android> <sortie>` (Playwright) |
| Essais simulés | automatiques à chaque changement, `.github/workflows/mobile.yml` |
| Versions signées | GitHub, onglet Actions, « Applications iPhone et Android », Run workflow |

La version iPhone part seule vers App Store Connect. La version Android est un fichier `.aab` à déposer dans la Play Console. Le numéro de construction suit celui de l'exécution. Le numéro public (1.0) se change dans `project.pbxproj` et `build.gradle`.

### Réglages du dépôt (Settings > Secrets and variables > Actions)
- Variable `CAP_SERVER_URL`. Variable `IOS_PUSH` = 1 quand la clé APNs existe.
- Apple : secrets `APPLE_TEAM_ID`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER_ID`, `APPLE_API_KEY_P8` (clé App Store Connect, rôle Admin, nécessaire pour signer sans Mac).
- Google : secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD` (alias `btpia`), et `GOOGLE_SERVICES_JSON` pour les notifications.

Le dépôt est public : jamais de clé dans un fichier, et jamais le mot de passe du contrôleur.

### Réglages du serveur (Vercel)
- `LEGAL_NAME`, `LEGAL_ADDRESS`, `LEGAL_SIRET`, `LEGAL_EMAIL` : éditeur, affiché sur les pages publiques. **Obligatoires avant l'envoi.**
- `DEMO_PASSWORD` : mot de passe du contrôleur, 12 caractères au moins. Le build remplace le mot de passe public et ferme les sessions ouvertes.
- `BTP_NO_MFA_EMAILS=demo@btp-pro.fr demo-suppression@btp-pro.fr` : le contrôleur ne peut pas recevoir de code. Jamais un compte réel.
- `ANTHROPIC_API_KEY` : à activer avant l'envoi. Une fonction annoncée qui ne répond pas est un motif de refus (Apple 2.1).
- Notifications, facultatif : `APNS_KEY`, `APNS_KEY_ID`, `APNS_TEAM_ID`, `FCM_SERVICE_ACCOUNT`.

## Ce qui peut faire refuser l'application, et la réponse
| Règle | Risque ici | Réponse |
|---|---|---|
| Apple 4.2 | Site emballé | Lecteur de QR code, ouverture des fichiers, réalité augmentée, partage et mode hors ligne du téléphone |
| Apple 3.1.1 et 3.1.3(c) | Abonnement payé hors d'Apple | Vendu aux entreprises seulement. Inscription gratuite dans l'application, au nom d'une entreprise (D-064). Aucun prix, aucune mention d'essai ni d'abonnement, aucun lien d'achat |
| Apple 3.1.3(e) | Appareils Connect | Objets physiques. Catalogue caché dans l'application tant que la vente est fermée |
| Apple 5.1.1(v), Google | Suppression du compte | Sécurité du compte > Supprimer mon compte, et page publique `/supprimer-compte` |
| Apple 5.1.2(i) | Données envoyées à une IA | Accord demandé avant le premier usage, avec le nom de chaque société, et retirable |
| Apple 1.2, Google contenus IA | Messages et réponses de l'IA | « Signaler » : bouton sous une réponse de l'IA, appui long sur un message |
| Apple 2.1 | Contrôleur bloqué | Compte rempli, sans code à recevoir, second compte pour la suppression |
| Apple 2.3.10 | Citer Android | Aucune mention dans la fiche ni dans l'application |

### Inscription dans l'application : ce que disent les règles (relues le 2026-12-29)
- Rien n'interdit de créer un compte gratuit. Apple demande alors la suppression du compte dans l'application (5.1.1(v)), en place.
- Google accepte une application où rien ne s'achète, même si elle fait partie d'un service payant (page 10281818 de l'aide Play Console).
- Risque qui reste chez Apple : la règle 3.1.3(c) couvre la vente directe à des organisations, mais « Consumer, single user, or family sales must use in-app purchase ». Un artisan seul peut être vu comme une personne. D'où la mention « réservé aux professionnels » et le nom d'entreprise obligatoire.
- Si Apple refuse pour ce motif : répondre avec les notes ci-dessous. En dernier recours, retirer l'inscription de l'application iPhone (`src/app/(start)/signup/page.tsx`, `login/page.tsx`, `entry()` dans `session.ts`), ce qui ne demande pas de nouvelle version, ou proposer l'achat intégré.
- Fin d'essai : l'écran de blocage vu dans l'application ne dit jamais d'aller payer ailleurs.

## Fiche App Store (français)
- **Nom** : BTP IA
- **Sous-titre** (30 au plus) : Chantiers, devis et équipes
- **Mots-clés** (100 au plus) : `bâtiment,artisan,planning,pointage,facture,travaux,plombier,maçon,électricien,métré,rénovation`
- **Texte promotionnel** : Préparez vos devis, suivez vos chantiers et vos équipes, et dictez vos notes sur place.
- **Catégorie** : Économie et entreprise. Secondaire : Productivité.
- **Prix** : gratuite, aucun achat intégré. **Pays** : France pour commencer.
- **Classification d'âge** : aucune violence ni contenu sensible. Répondre oui à « messagerie entre utilisateurs » et à « assistant IA ». Aucune position partagée entre utilisateurs.
- **Adresses** : confidentialité `/confidentialite`, assistance `/assistance`.
- **Commerçant (loi européenne DSA)** : oui. Apple affichera l'adresse, le téléphone et l'email de l'éditeur.
- **Chiffrement** : seulement https, déjà déclaré dans l'application.

### Description
> BTP IA rassemble le travail d'une entreprise du bâtiment au même endroit : chantiers, équipes, planning, devis, factures, documents et messages.
>
> SUR LE CHANTIER
> • Pointez vos heures en un geste, sans partager votre position.
> • Prenez vos photos et vos vidéos dans l'application, en qualité d'origine, rangées par jour et par endroit.
> • Refaites la même vue plus tard avec « Même cadrage », et montrez l'avant et l'après.
> • Consultez vos tâches et vos plans sans réseau. Vos saisies partent au retour du réseau.
> • Scannez l'étiquette d'un matériel pour ouvrir sa fiche.
>
> AU BUREAU
> • Rédigez vos devis et vos factures, et ouvrez-les en PDF.
> • Suivez le planning, les absences et les retards.
> • Voyez ce qui est facturé, ce qui est payé et ce qui attend.
>
> UN ASSISTANT QUI AGIT
> • Demandez à voix haute ou par écrit : créer une tâche, retrouver un document, préparer un devis.
> • Il demande avant d'envoyer un devis ou d'écrire à un client.
> • Vous choisissez de l'activer ou non.
>
> BTP IA est réservé aux professionnels du bâtiment. Créez le compte de votre entreprise, ou connectez-vous avec celui qu'elle vous a donné.

### Notes pour le contrôleur (en anglais, à coller dans App Review Information)
> BTP IA is a B2B tool for construction companies. A construction company can create its account in the app, free of charge, or an employee joins with the account given by the employer. Nothing is sold in the app and it contains no price, no purchase link and no call to purchase. The service is sold directly by us to companies, for use by their employees (guideline 3.1.3(c)). It is not offered to consumers.
>
> Creating an account: first screen > "Non, on le crée". A short guided tour with the assistant follows. The demo accounts below skip it.
>
> Demo account (filled with sample data): demo@btp-pro.fr. Password: see the sign-in fields. No code is needed.
> Second account, only to test account deletion: demo-suppression@btp-pro.fr, same password. Tout > Paramètres > Sécurité du compte > Supprimer mon compte.
>
> Native features: QR scanner (Tout > Terrain > Scanner un matériel), offline field mode (open Terrain once, then switch to airplane mode), AR view of a project in 3D (Tout > Plans et 3D), PDF viewer and sharing (Tout > Devis > a quote > PDF). "Tout" is the last tab on iPhone; on iPad the menu is always on the left: Terrain is under Équipe, Plans et 3D under Chantiers, Devis under Clients, Appels under Messages.
> Calls: Tout > Appels lets members of the same company call each other (voice and video over IP). Incoming calls use PushKit and CallKit; the voip and audio background modes serve only this purpose. Audio is never recorded. During a call either person can propose a written transcript: nothing is transcribed until both have agreed in the call screen, which names the providers, and either can stop at any time. To try it: call the second account below, then tap "Écrire l'appel".
> AI: consent is requested before any data is sent, naming each provider. It can be withdrawn in Sécurité du compte. AI answers can be reported with "Signaler". A message is reported with a long press on it, then "Signaler".
> Location is optional and read only when the user taps "Ma position" on the map of projects (Chantiers > Carte). It is shown on the device, never sent to our server nor stored. Clocking in does not use location.

## Confidentialité, Apple (App Privacy)
Suivi publicitaire : non. Tout est **lié à l'identité**, pour le seul **fonctionnement de l'application** : nom, email, téléphone, adresse, photos et vidéos, son, messages d'assistance, autres contenus, autres informations financières, identifiant d'utilisateur, identifiant d'appareil, interactions. Même liste que `ios/App/App/PrivacyInfo.xcprivacy` : changer les deux ensemble. La position n'y est pas : elle sert à la carte, sur l'appareil, sans être envoyée.

## Sécurité des données, Google
- Appels mis par écrit (T-168) : la voix est traitée pour être transcrite, sans être gardée, et le texte est gardé. Déjà couvert par « sons » et « messages » ci-dessous, et par « son » et « autres contenus » chez Apple : aucune case de plus.
- Données collectées : oui. Chiffrées en transit : oui. Suppression possible : oui, `/supprimer-compte`.
- Partagées : non. Les prestataires (hébergeur, IA) traitent pour notre compte.
- Nom, email, téléphone, adresse, identifiants, autres infos financières, messages, photos, vidéos, sons, fichiers, interactions, identifiant d'appareil.
- But : fonctionnement de l'application et gestion du compte. Publicité : aucune.
- Accès à l'application : « tout ou partie est limité », avec le compte de démonstration.
- Public visé : 18 ans et plus. Contenu généré par IA : oui, avec signalement dans l'application.

### Fiche Google Play
- **Titre** : BTP IA
- **Description courte** (80 au plus) : Chantiers, équipes, devis et factures des entreprises du bâtiment.
- **Description longue** : la même que ci-dessus.
- **Icône** : `mobile/store/icone-google-play-512.png`. Bannière : `mobile/store/banniere-google-play.png`.

## Testeurs
- **Apple** : aucun testeur obligatoire. Conseillé : 2 ou 3 personnes avec leur iPhone, par TestFlight.
- **Google, compte au nom d'une personne** : 12 testeurs inscrits pendant 14 jours de suite, puis une demande étudiée en 7 jours environ. En prévoir 20. Seulement de vraies personnes : jamais de faux comptes Google.
- **Comptes à leur donner** : `testeur01@btpia.example` à `testeur20@btpia.example`, un par personne, mot de passe `TESTERS_PASSWORD` (Vercel). Chacun ouvre une fausse entreprise d'où rien ne part. Après le test, vider `TESTERS_PASSWORD` : la dispense de code s'arrête.
- **Google, compte de société** : aucun testeur obligatoire, mais numéro D-U-N-S et vérification.

### À faire faire à chaque testeur (15 minutes)
1. Installer, se connecter, répondre à la question sur l'assistant.
2. Dicter une phrase avec « Appuyer et parler ».
3. Terrain : pointer une arrivée, prendre une photo et une vidéo avec « Ouvrir l'appareil photo », passer en mode avion, en prendre une autre, cocher une tâche, remettre le réseau.
4. Ouvrir un devis en PDF et l'envoyer par le bouton de partage.
5. Scanner l'étiquette d'un matériel. Ouvrir un plan 3D, puis la réalité augmentée.
6. Noter le modèle du téléphone et ce qui a bloqué.

## Appels entre collègues (T-115, T-118)
Un appel fait sonner le téléphone comme un appel ordinaire, application fermée et téléphone verrouillé compris. Il faut les clés APNs et FCM ; sans elles, l'appel sonne seulement dans l'application ouverte.

- **iPhone** : écran d'appel d'Apple (PushKit et CallKit, `ios/App/App/Calls.swift`). Répondre sur un téléphone verrouillé demande Face ID, puis la conversation s'ouvre dans l'application. L'écran annonce toujours un appel vidéo : c'est ce qui fait ouvrir l'application par iOS. La caméra reste éteinte.
- **Android** : écran d'appel plein écran (`RingActivity`). On parle sans déverrouiller, et rien de l'entreprise ne se voit. Pendant l'appel, une notification propose de raccrocher.
- Pour le contrôleur : Tout > Appels. Second compte pour décrocher sur un autre appareil : `demo-ouvrier@btp-pro.fr` (Paul Martin, ouvrier de la même entreprise), même mot de passe `DEMO_PASSWORD`, sans code à recevoir.

**À déclarer à Apple** : modes d'arrière-plan `voip` et `audio`, utilisés seulement pour les appels entre membres d'une entreprise. CallKit n'est pas admis en Chine : ne pas y publier.

**À déclarer dans la Play Console** (Contenu de l'application) :
- `USE_FULL_SCREEN_INTENT` : écran d'appel entrant. Google ne l'accorde d'office que si l'appel est une fonction centrale. BTP IA est d'abord un outil de gestion : le dire, et accepter un refus. L'application demande alors l'autorisation à la personne.
- `FOREGROUND_SERVICE_MICROPHONE` : appel vocal ou vidéo en cours, avec une courte vidéo qui montre un appel lancé, puis l'écran éteint.

**Ne pas ajouter de bibliothèque d'appel (WebRTC) dans l'application iPhone sans préparer ce point** : elle apporterait son propre chiffrement, et Apple demande alors pour la France une déclaration à l'ANSSI. D'autres éditeurs ont attendu environ un mois. Aujourd'hui l'application n'utilise que le chiffrement d'iOS et n'a rien à fournir. C'est la condition pour parler sur iPhone sans le déverrouiller.

## Appareil photo de l'application (T-119)
Module `@capgo/camera-preview`, réglé par `scripts/mobile/camera.mjs` à chaque `npm run mobile:sync`. Une nouvelle version du module arrête la construction tant que ces réglages n'ont pas été relus.

**Sur un vrai iPhone et un vrai Android, avant l'envoi** :
1. Photo, puis « Informations » : au moins 12 Mpx, 24 ou 48 selon le téléphone. Tenir le téléphone droit, couché, puis à l'envers : la photo doit être dans le bon sens.
2. Vidéo de 20 secondes avec du son, relue dans la page Photos du chantier.
3. « Même cadrage » : la photo d'avant se superpose à la vue.
4. Un appel reçu pendant une vidéo ; l'application fermée pendant un envoi, puis rouverte : l'envoi reprend.
5. Refuser l'accès à la caméra : l'écran explique où l'autoriser et propose les photos du téléphone.

## Jamais essayé
Un vrai téléphone, les notifications et la sonnerie de l'iPhone (clés absentes, et le simulateur ne reçoit pas ces messages), la signature et l'envoi aux magasins (comptes absents), la réalité augmentée. La caméra a été ouverte sur Android simulé, pas sur iPhone (le simulateur n'en a pas).

**À regarder en premier sur un vrai iPhone** : ouvrir le PDF d'un devis. Le lecteur d'Apple s'ouvre mais reste blanc sur le simulateur ; le même fichier s'affiche bien sur Android. Le journal montre des erreurs d'affichage du lecteur d'Apple, pas de notre fichier, sans preuve définitive. Fermer puis rouvrir l'application plusieurs fois : la page est restée vide une fois sur le simulateur (29/12), sans cause trouvée.

GitHub manque souvent de Mac : une tâche « iphone » annulée au bout de 15 minutes avec « not acquired » n'est pas une panne, la relancer plus tard.

## Version Windows (T-135)
BTP IA s'installe sur Windows depuis Edge ou Chrome : sa fenêtre, son icône dans le menu Démarrer et la barre des tâches, clic droit vers Chantiers, Planning, Messages et Devis, nombre de notifications sur l'icône. Même application que le site, donc à jour toute seule. Réglage : `src/app/manifest.ts`. Bouton : bas du menu de gauche et Paramètres (`components/install-app.tsx`).
- Ne jamais changer `id` dans le manifeste. Changer de domaine crée une autre application : chacun devra réinstaller.
- Essai sur un vrai Windows : GitHub, Actions, « Application Windows », Run workflow. L'image de l'écran est jointe au résultat. Fait le 2026-12-30 sur Windows Server 2025 avec Edge 159 : installation proposée, fenêtre et icône en place. Après l'installation, Edge propose d'épingler l'icône et de créer un raccourci : laisser coché, puis « Autoriser ».

### Microsoft Store
Règles relues le 2026-12-30 (version 7.20) :
- Inscription gratuite, pour une personne comme pour une société.
- **Compte de société nécessaire** : règle 10.14, pour « any person acting in relation to their trade or profession », et règle 10.8.3, si l'application demande des informations bancaires (IBAN, banque reliée). Un compte personnel risque le refus. À ouvrir quand le SIRET existe, avec un numéro D-U-N-S (gratuit) ou l'extrait d'immatriculation.
- 10.1.1 : l'application doit être publiée par le propriétaire du domaine. Choisir le vrai domaine avant l'envoi, l'adresse est écrite dans le paquet.
- 10.8 : hors jeux, un paiement extérieur (Stripe) est admis sur ordinateur, abonnement compris. Pas d'interdiction de prix ni de lien comme chez Apple. Le déclarer à l'envoi, et indiquer dans la fiche les types d'achats et leurs prix (10.8.4).
- 11.16 : dire dans la fiche que l'application utilise une IA générative, le cocher à l'envoi, garder « Signaler ».
- 10.3 : compte de démonstration dans « Notes for certification », le même que pour Apple. 10.5.1 : adresse de `/confidentialite`.

Envoi, une fois le compte ouvert et le domaine choisi :
1. partner.microsoft.com, Apps and games, New product, « MSIX or PWA app », réserver « BTP IA ».
2. Product identity : noter Package ID, Publisher ID et Publisher display name.
3. pwabuilder.com : adresse de l'application, Package For Stores, Windows, coller les trois valeurs, télécharger.
4. Déposer le `.msixbundle` et le `.classic.appxbundle`, remplir la fiche, envoyer. Réponse annoncée en 1 à 2 jours.

Fiche : même description que l'App Store, à laquelle ajouter « BTP IA utilise une IA générative : ses réponses peuvent contenir des erreurs et se signalent dans l'application. » Sept mots-clés au plus : bâtiment, artisan, devis, facture, chantier, planning, travaux. Images de 1366 × 768 : `public/captures/`. Un changement de nom, d'icône ou de raccourci demande un nouveau paquet ; tout le reste arrive sans envoi.
