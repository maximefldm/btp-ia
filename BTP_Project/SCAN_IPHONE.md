# Scanner une pièce

Page « Scanner > Une pièce » (`/scanner/piece`). Dans tous les cas, seules les dimensions partent au serveur (`importScanAction`), et `src/lib/scan.ts` en fait un plan modifiable puis la 3D.

## iPhone Pro et iPad Pro, dans l'application installée
`ios/App/App/RoomScan.swift` ouvre RoomPlan (capteur LiDAR, iOS 16) et rend le JSON d'Apple. `src/lib/native-scan.ts` fait le lien. Le bouton n'apparaît que si l'appareil le permet. Safari n'a pas accès à RoomPlan.

Le code est compilé par GitHub Actions (`mobile.yml`, version pour appareil réel). Jamais essayé sur un vrai iPhone Pro : le simulateur n'a pas de capteur.

## Tous les autres téléphones : relevé guidé
`src/components/room-survey.tsx` et `src/lib/room-survey.ts`. La personne indique sa taille, reste au milieu de la pièce et vise chaque coin au sol. L'inclinaison du téléphone donne la distance, sa rotation donne la direction. Elle revient au premier coin (correction de la dérive du capteur), puis vise le plafond, les portes et les fenêtres. Un mur mesuré au mètre met tout le plan à l'échelle.

Limites : murs remis à angle droit ; estimation, pas un métré. Avec des capteurs simulés, l'écart du pire mur est de 1 à 4 % en général après une cote, et peut atteindre 7 % dans une pièce en L avec une main peu stable. Jamais essayé sur un vrai téléphone.

## Fichier d'une autre app
Plans et 3D > « Déposer un fichier de scan » : `.usdz` paramétrique ou `.json` au format RoomPlan.
