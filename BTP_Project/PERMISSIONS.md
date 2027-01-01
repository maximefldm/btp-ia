# Permissions

Vérifiées uniquement côté serveur (`src/server/permissions/`). Résolution, dans l'ordre :

1. Module actif pour l'entreprise (`settings.disabledModules`).
2. Droits par défaut du rôle (`ROLE_DEFAULTS`), remplacés par `role_permissions` de l'entreprise.
3. Surcharges individuelles (`member_permission_overrides`).
4. Portée : `all`, `assigned` (chantiers affectés, dirigés, ou partagés via `resource_shares`), `own`.
5. Champs sensibles masqués par `redact()` : `field.site.budget`, `field.worker.cost`.

## Les 7 niveaux de contrôle

1. Entreprise : statut, formule, modules désactivés.
2. Rôle : droits par défaut, personnalisables par entreprise.
3. Module : chaque permission appartient à un module.
4. Chantier : portée `assigned` (chantiers affectés ou dirigés).
5. Ressource : partages ciblés (`resource_shares`).
6. Champ : budgets, marges, coûts horaires masqués sans `field.*`.
7. Exception individuelle : surcharges par personne, prioritaires.

## Rôles

| Rôle | Portée type |
|---|---|
| Patron (`owner`) | Tout |
| Administrateur (`admin`) | Tout |
| Chef de chantier (`site_manager`) | Ses chantiers, validation des heures, demandes de commande |
| Ouvrier (`worker`) | Ses chantiers, ses heures, sorties de stock vers ses chantiers |
| Sous-traitant (`subcontractor`) | Chantiers partagés, documents et conversation « sous-traitants » |
| Client (`client`) | Ses chantiers, documents « visible client », conversation « client » (portail à développer) |

L'admin SaaS (plateforme) est hors entreprise : accès support consenti et limité dans le temps (à développer).

## Règles propres aux modules

- Secrétaire (`office`) : clients, devis, planning, documents et messagerie de l'entreprise, sans les finances complètes ni les réglages.
- Opportunités : réservées à qui voit tous les clients et les devis.
- Conversations par rôle : la direction choisit les rôles admis et y a toujours accès ; un groupe privé n'est lu que par ses membres.
- Rapport de chantier : jamais pour un client ou un sous-traitant ; la version client masque les informations internes.
- Documents : clients et sous-traitants ne voient que les documents partagés avec eux ; le PDF d'une facture émise ne se supprime pas.
- Pointage : chacun pointe pour soi ; pointer pour un autre demande la portée `assigned` ou `all` ; on ne valide pas ses propres heures sans portée `all`.
- Stock : créer un article, faire une entrée ou un ajustement est réservé à la portée `all`.
- Messagerie : canaux de chantier filtrés par rôle et par chantier ; conversations directes limitées à leurs membres.

La double authentification est facultative (D-083), sauf pour `/admin`. En développement, `BTP_ALLOW_NO_MFA=1` en dispense `/admin`. Ne jamais l'activer en production.

L'IA utilise le contexte de l'utilisateur qui lui parle : elle ne peut rien faire que l'utilisateur ne puisse faire.

## Édition (Paramètres → Permissions)
- Niveau 2 : chaque rôle (sauf patron) se règle permission par permission : par défaut, non, toute l'entreprise, ses chantiers, ses données.
- Niveau 7 : exceptions pour une personne, prioritaires sur son rôle.
- Garde-fous : rôle patron intouchable ; seul le patron accorde « Gérer les permissions » et modifie le rôle administrateur ; un administrateur ne peut pas accorder un droit qu'il n'a pas, ni une portée plus large que la sienne ; personne ne modifie ses propres droits.
- Chaque changement est inscrit au journal (`permissions.role_changed`, `permissions.member_changed`), consultable dans Paramètres → Journal (permission `audit.read`), avec les actions du support BTP IA.

## Appareils connectés (T-104)

`devices.read` : patron, administrateur, secrétaire (tout), chef de chantier (ses chantiers). `devices.write` : patron et administrateur. Les commandes Connect suivent `purchasing.request`, `purchasing.approve` et `purchasing.order` ; les cotes suivent `documents.read` et `documents.write`. Un déplacement proposé par une balise demande `stock.write`.

## Qualité, fournisseurs, clôture, litiges, risques, vigie (T-105)
Comparateur : `prices.write` et `stock.read`. Matériaux : `stock.read` / `stock.write`, jamais le client ni le sous-traitant. Clôture : `documents.read`, remise avec `sites.write` et `documents.write`. Litiges : `sites.write`, `documents.read`, `quotes.read` et `invoices.read` ensemble, donc pas le chef de chantier. Risques et vigie : `sites.write` ; chaque risque exige aussi le droit de sa famille (finances, factures…). La suite à donner à un texte revient à ceux qui gèrent tous les chantiers. `memberships` et `users` sont hors isolation automatique : toujours filtrer sur `company_id`.
