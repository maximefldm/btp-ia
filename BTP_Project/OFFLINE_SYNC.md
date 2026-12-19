# Hors ligne et synchronisation

État : À concevoir / À développer.

## Cible
Application mobile Capacitor pour les équipes terrain : consulter ses chantiers et tâches, pointer, prendre des photos, signaler un incident sans réseau.

## Stratégie prévue
- Cache local (SQLite via Capacitor) des données de l'utilisateur, limité à sa portée de permissions.
- File d'opérations locale ; chaque opération porte un identifiant client (idempotence côté serveur).
- Envoi des opérations vers une route dédiée qui rejoue chaque opération via les services métier (mêmes contrôles).
- Conflits : verrouillage optimiste (`version`), la règle serveur gagne, l'utilisateur voit les rejets.
- Photos envoyées en arrière-plan vers le stockage objet.

Prérequis : modules Pointage et Documents.
