# Tests

Choix de la personne : pas de tests systématiques pendant le développement, campagne complète à la fin.

## Vérifié pendant le développement
- `tsc --noEmit` et ESLint propres.
- `next build` réussi.
- Migrations et seed appliqués ; 23 événements de démo traités sans erreur, alerte d'absence et notification d'automatisation produites.
- Parcours de connexion et 17 pages principales chargées sans erreur (Playwright, compte de démo).

## Campagne de fin
1. Tests unitaires des services (totaux de devis, numérotation, cascade de décalage, cycles de dépendances, permissions).
2. Tests d'isolation : un utilisateur de l'entreprise A ne voit rien de B, y compris via l'IA.
3. Tests de permissions par rôle sur chaque service.
4. Tests de bout en bout Playwright des parcours principaux.
5. Tests de l'assistant avec une vraie clé : chaque outil, niveaux d'autonomie, validation.
6. Tests d'intrusion avec Strix sur une instance dédiée (jamais sur des tiers).
