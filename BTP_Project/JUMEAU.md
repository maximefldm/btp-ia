# Jumeau du chantier, passeport du bâtiment, Montrer et dire

## Jumeau du chantier (`/sites/:id/jumeau`)
Chaque pièce d'un plan devient une zone en un geste. Une zone réunit tâches, réserves, photos, équipements, matériaux, cotes, événements et appareils. Une zone sans plan (façade, toiture) marche aussi.
- Trois vues avec les mêmes informations : maquette, plan, liste (lisible au clavier et par un lecteur d'écran).
- Avancement : tâches terminées pondérées par leurs heures, ou pourcentage déclaré, le plus récent des deux. Sans donnée : « pas connu ».
- Curseur de date : état d'après les dates enregistrées. Les appareils n'y sont pas, seul leur état actuel est connu.
- Ce qui n'est dans aucune zone est listé, avec une proposition quand le nom de la zone est écrit dedans. Une personne valide.

| Source | Comment elle arrive |
|---|---|
| Tâches, réserves, photos, équipements, matériaux, incidents | Tout seul, une fois rangés dans une zone |
| Capteurs, caméras, passerelles (BTP IA, The Things Stack, ChirpStack, Traccar) | Tout seul, par Connect |
| Plans dessinés ici | Tout seul, chaque version est gardée |
| Plan PDF ou photo | Lu par l'IA, relu par une personne |
| DXF, RoomPlan JSON | Importé dans « Plans et 3D » |
| Maquette IFC | Les pièces (IfcSpace) deviennent des zones |
| Télémètres Leica DISTO, Bosch GLM | Bluetooth, Chrome sur Android ou ordinateur |
| DWG, RVT | Pas lus : exporter en DXF ou en IFC |
| Nuages de points, relevés de drone | Affichés, les murs n'en sont pas déduits |
| Position des personnes | Non proposé |

## Passeport du bâtiment (`/passeports`)
Il se lit dans les chantiers rattachés (dossier de fin de chantier) et ajoute ce qui se passe ensuite : interventions, entretiens, pannes, diagnostics, équipements déjà là. Alerte 30 jours avant un entretien ou une échéance. Export PDF et JSON.
Le lien du propriétaire dure un an, se coupe à tout moment, et n'ouvre que les travaux finis, les documents d'un dossier remis et les lignes partagées. Aucun prix. Il est transmis par une personne, rien n'est envoyé.
Le carnet d'information du logement (CCH, L126-35-2 et suivants) est établi par le propriétaire : le passeport l'aide à le remplir, il ne le remplace pas.

## Montrer et dire (`/capture`)
Photos, vidéo (images et son lus sur l'appareil, 5 minutes au plus), voix, documents et texte dans un même envoi. Réunion : 90 minutes au plus, participants prévenus avant, enregistrement découpé et sauvé au fil de l'eau.
L'IA rend un résumé, des points avec leur phrase ou leur photo, ce qui est douteux, et des actions à valider. Rien n'est exécuté seul. Compte rendu PDF à relire.

## Droits
Sous-traitants et clients n'ont ni jumeau, ni passeport, ni relevé. Un ouvrier voit ses chantiers et ses propres fiches ; un chef voit les fiches de ses chantiers. Le passeport se modifie avec le droit sur les chantiers.

## Limites
Jamais essayé avec une vraie IA, un vrai téléphone ni un vrai appareil. L'analyse demande `ANTHROPIC_API_KEY`, la transcription `MISTRAL_API_KEY`. Sans elles, tout est gardé et l'application le dit. Sur iPhone, garder l'écran allumé pendant un enregistrement.
