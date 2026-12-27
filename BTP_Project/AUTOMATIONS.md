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

## Déclencheurs des appareils (T-104)

`device.threshold`, `device.back_to_normal`, `device.alarm`, `device.located`, `device.silent`. `payload.siteId`, `payload.name` et, pour une mesure, `payload.text` et `payload.limit` sont utilisables dans les règles.
