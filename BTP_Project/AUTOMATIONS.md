# Automatisations

## Événements
Chaque écriture produit un événement de domaine (`domain_events`) dans la même transaction. Exemples : `site.created`, `site.rescheduled`, `task.done`, `quote.accepted`, `invoice.paid`, `absence.created`, `site.incident_reported`, `invoice.overdue`, `stock.low`, `delivery.delayed`.

## Réactions intégrées
Notifications aux personnes concernées, alertes dédupliquées (ex. impact d'une absence) avec résolution automatique.

## Moteur (`src/server/automations/engine.ts`)
- Déclencheur : un type d'événement, avec conditions.
- Étapes : `action` (un outil IA, soumis aux permissions et à l'autonomie), `notify`, `delay`, `condition`.
- Variables `{{payload.x}}`.
- Idempotent : une exécution par automatisation et par événement.
- Une étape soumise à validation met l'exécution en attente, reprise après décision.

Automatisations par défaut créées à l'inscription (voir `DEFAULT_AUTOMATIONS`).

## Surveillance périodique (`monitor.ts`)
Factures en retard (J+7, J+14), devis sans réponse, chantiers en retard ou sans équipe, double affectation, stock bas, livraison en retard, budget consommé à 90 %. Les alertes se résolvent seules quand la cause disparaît.

## Automatisations par défaut (posées dans chaque entreprise)

Devis accepté → chantier (dossier, tâches, échéancier d'acompte, liste du matériel) ; relances factures impayées (J+7, J+14, arrêtées si le client répond ou paie) ; absence → alerte planning ; chantier terminé → facture finale (à valider) ; demande de modification du client → avenant ; livraison en retard → chef de chantier ; devis refusé → suivi commercial à 30 jours.

## Exécution en ligne

Voir DEPLOYMENT.md, section Arrière-plan : `/api/cron/tick` toutes les 5 minutes.

## Envois sans validation (T-128, D-061)

Réglages : `companies.settings.autoSend` (`lib/auto-send.ts`), écran Automatisations, patron et administrateurs. Tout est éteint au départ, et rien ne part sans boîte mail reliée.

- **Commande** : étape `auto_order` de « Stock bas » (`services/event-tools.ts`). Outil interne, invisible pour l'assistant. Si elle ne peut pas partir, l'étape suivante prépare la commande à valider.
- **Point au client, rappel de rendez-vous, relance du fournisseur, demande d'attestation** : `services/auto-send.ts`, tournée toutes les 10 minutes, de 8 h à 20 h (jours ouvrés jusqu'à 18 h pour les deux derniers).
- `auto_messages` garde chaque message et sert d'anti-doublon : la clé unique est prise avant l'envoi. Une ligne restée « sending » est à vérifier par une personne, jamais renvoyée seule. Durée : un an.
- STOP, plafond d'emails du jour et comptes de test : gérés par `sendEmail`, donc aussi ici.

## Déclencheurs des appareils (T-104)

`device.threshold`, `device.back_to_normal`, `device.alarm`, `device.located`, `device.silent`. `payload.siteId`, `payload.name` et, pour une mesure, `payload.text` et `payload.limit` sont utilisables dans les règles.

## Résultats, annulation, mise à jour (T-103)
- `{{result.xxx}}` reprend ce que l'action précédente a renvoyé, aussi après une attente ou une validation. Les lectures utilisables comme étape sont dans `AUTOMATION_READS`.
- `automation_runs.actions` garde chaque action et son résultat. `undoRun` les défait de la dernière à la première, pendant 7 jours, avec les droits de la personne qui clique (`UNDO` dans `ai/undo.ts`).
- Nouveaux déclencheurs : `expense.unusual`, `document.version_added`, `finding.detected`, `extra_work.detected`.
- `upgradeDefaultAutomations` met à niveau les automatisations fournies une fois par jour, sauf celles modifiées ou supprimées par l'entreprise.

## Déclencheurs et tâches de fond (T-105)
Déclencheurs : `risk.detected`, `surplus.declared`, `surplus.transfer_proposed`, `handover.delivered`. Tâches de fond : `risks` (toutes les heures, règles seulement) et `watch` (une fois par jour : textes fournis et flux Service Public).
