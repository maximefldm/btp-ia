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
