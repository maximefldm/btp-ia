# Serveur d'images : photos, visites 360° et films

Le téléphone affiche la 3D ; un serveur avec une carte graphique calcule la lumière rayon par rayon (Blender Cycles), comme dans une agence d'architecture. Code : `render/`.

## Ce que ça fait

| Bouton | Résultat | Machine utilisée |
|---|---|---|
| Image réaliste | la vue affichée, en 3840 × 2560 | 1 carte |
| Visite 360° | une image tout autour par pièce (6144 × 3072), à regarder sur n'importe quel téléphone | 2 cartes |
| Film de visite | la maison vue de haut, puis 5 s par pièce, 1920 × 1080 à 25 images/s | 8 cartes en parallèle |

Chaque résultat a un lien à envoyer au client (page `/visite/…`, sans compte). Le lien s'arrête si le résultat ou le plan est supprimé, et au bout d'un an.

Seuls les volumes de la maison partent au serveur : ni nom, ni adresse, ni donnée du chantier.

## Mettre en service (compte à créer par FLORENCE)

1. Créer un compte sur modal.com (une carte bancaire est demandée), puis fixer le budget à 30 $ dans Settings > Usage & Billing.
2. Dans Modal, Settings > API Tokens : créer un jeton (deux valeurs, `ak-…` et `as-…`).
3. Dans GitHub, Settings > Secrets and variables > Actions, créer trois secrets : `MODAL_TOKEN_ID`, `MODAL_TOKEN_SECRET`, et `RENDER_SECRET` (mot de passe au hasard d'au moins 32 lettres et chiffres).
4. Dans GitHub, Actions > Serveur d'images > Run workflow. Le serveur s'installe, calcule une image d'essai et affiche son adresse, la durée et le coût.
5. Dans Vercel : `RENDER_URL` (cette adresse) et la même `RENDER_SECRET`, puis redéployer. Les boutons apparaissent.

Ensuite, chaque changement dans `render/` republie le serveur (une image d'essai à chaque fois).

Europe : variable GitHub `BTP_REGION` = `eu` (Modal majore le prix, × 1,15 à 1,75 selon la zone).
Autre machine NVIDIA (Scaleway, RunPod, poste à soi) : `render/serveur.py`, même contrat.

## Plafonds

- `RENDER_BUDGET_MONTHLY_USD` : 30 $ par défaut, toutes entreprises confondues. C'est le crédit offert chaque mois par Modal en décembre 2026. Au-delà, l'application refuse.
- `RENDER_DAILY_LIMIT` : 20 demandes par entreprise et par jour.
- `RENDER_USD_PER_SECOND` : prix d'une seconde de machine (0,00064 $ : carte L40S, 4 cœurs, 16 Go). À corriger si la carte change.
- Le coût est réservé dès la demande, puis remplacé par le temps réel (table `render_jobs`).

Aucune limite par abonnement pour l'instant (décision de FLORENCE du 24 décembre 2026).

## Coûts (prix relevés le 24 décembre 2026)

Prix publics vérifiés ; durées **estimées** à partir des calculs faits ici sur processeur et de l'écart connu avec une carte graphique. À mesurer dès le premier jour.

| Résultat | Coût estimé |
|---|---|
| Image | 0,10 à 0,25 $ |
| Visite 360° (4 pièces) | 0,50 à 1 $ |
| Film (4 pièces, 25 s) | 4 à 8 $ |

| Hébergeur | Prix | Avis |
|---|---|---|
| **Modal** (conseillé) | L40S 1,99 $/h à la seconde, 30 $ offerts par mois, sans abonnement | s'éteint seul, le code est prêt |
| RunPod | L40S 1,89 $/h, RTX 5090 1,89 $/h | un peu moins cher, démarrage facturé, à adapter |
| Scaleway (France) | L40S 1,40 €/h | machine allumée à l'heure, à arrêter soi-même |

## Visite en direct, type jeu vidéo

| Solution | Coût | Ce qu'il faut |
|---|---|---|
| Unreal sur serveur, image envoyée au téléphone (Vagon Streams) | 2,16 à 2,82 $ par heure **et par visiteur**, plus 0,67 $ par jour et par lieu | compte Epic et ses conditions (gratuit sous 1 M$ de revenus par an, licence à faire préciser pour une diffusion), poste avec carte graphique pour fabriquer le projet, compte Vagon |
| Le même chez Eagle 3D | 29 $/mois dont 300 min, puis 6 $/h | idem |
| **Visite libre calculée une fois** (conseillée, à construire) | quelques dollars par maison, puis rien, quel que soit le nombre de visiteurs | seulement le serveur d'images ci-dessus |

La troisième : le serveur calcule la vraie lumière sur chaque mur, meuble et sol, et l'app l'affiche. On marche librement, sans attente réseau, avec une lumière juste. Les reflets restent un peu en dessous d'une image calculée.

## Limites

- Pas de vrais produits de fabricants : il faut leur accord ou une bibliothèque sous licence.
- Une image reste une illustration, sans valeur contractuelle.
- Modal et la carte graphique n'ont jamais été essayés : il faut le compte.
