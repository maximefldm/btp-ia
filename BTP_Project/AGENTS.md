# Règles pour les agents de développement

1. Lire `SPECIFICATIONS.md`, `ARCHITECTURE.md`, `TASKS.md` et `DECISIONS.md` avant toute modification.
2. Toute action métier passe par un service de `src/server/services/`. L'interface (server actions) et l'IA (outils) appellent les mêmes services. Jamais de logique métier dans un composant ou un outil.
3. Toute écriture se fait dans `mutate(ctx, fn)` : transaction avec `app.company_id`, vérification des permissions, événement de domaine + journal d'audit via `record()`.
4. Les permissions se vérifient côté serveur (`requirePerm`, `assertSiteAccess`, `siteFilter`, `redact`). Masquer un bouton n'est pas une sécurité.
5. Toute entrée est validée par zod (`parse`). Les montants sont en centimes entiers.
6. Pas de faux boutons : une fonctionnalité non branchée n'apparaît pas dans l'interface. Une intégration non configurée le dit (ex. email non envoyé).
7. Code minimal (skill Ponytail) sans sacrifier validation, erreurs, sécurité ni accessibilité.
8. Interface : noir, gris, blanc, un accent bleu discret, inspiration apple-design. Textes en français.
9. Textes générés par les agents (relances, emails, briefs) : règles du skill humanizer, intégrées au prompt système.
10. Mettre à jour `TASKS.md` et, si une décision est prise, `DECISIONS.md` dans le même commit.
11. Outils interdits dans le produit : Agent-Reach (scraping avec cookies). Strix uniquement pour la campagne de sécurité finale.
12. Skills du dépôt : `.claude/skills/README.md` (rôle, source, limites). Les règles de ce fichier priment sur celles des skills : pas d'animation dans l'app, `tdd` réservé à la campagne finale.
