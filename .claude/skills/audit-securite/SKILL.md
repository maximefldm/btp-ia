---
name: audit-securite
description: Audit de sécurité de BTP Pro en lecture seule (accès, argent, secrets, IA, comptes tiers, coûts). À utiliser quand on demande un audit de sécurité, une recherche de failles, ou avant une mise en production. Ne pas lancer pendant le développement courant.
---

# Audit de sécurité BTP Pro

Lire d'abord `BTP_Project/SECURITY.md`, `PERMISSIONS.md` et `AGENTS.md`. Ne rien modifier pendant l'audit. Ne jamais afficher un secret en entier : 4 caractères au plus.

Suivre le vrai chemin du code (route, service, requête SQL), pas les commentaires. Pour chaque point : FAILLE, À RISQUE, OK ou non concerné, avec fichier et ligne, ce qu'un attaquant obtiendrait, et le correctif.

## Accès

1. Pages et routes d'administration (`/admin`) : rôle vérifié côté serveur à chaque appel.
2. Identifiants dans les adresses et les API : une entreprise ne lit ni n'écrit jamais les données d'une autre. Vérifier `requirePerm`, `assertSiteAccess`, le RLS FORCE par `company_id` et les liens du portail client.
3. Inscription et mise à jour du profil : aucun champ sensible accepté (rôle, `company_id`, abonnement). Schéma zod strict.
4. Connexion : essais limités par compte et par IP, codes qui expirent, sessions révocables, MFA. Signaler `BTP_ALLOW_NO_MFA` s'il est actif en production.
5. Tables Supabase : RLS partout, aucun droit pour `anon` et `authenticated`, aucune clé `service_role` côté client.

## Argent

6. Prix, totaux et TVA recalculés côté serveur, en centimes entiers.
7. Quantités négatives, nulles, énormes ou décimales imprévues.
8. Webhooks (Stripe, WhatsApp, Twilio, e-facture) : signature vérifiée, traitement idempotent, aucun passage en « payé » par simple appel.
9. Remises, codes et essais gratuits : pas de réutilisation ni de cumul.

## Données et code

10. Secrets : rien dans une variable `NEXT_PUBLIC_`, dans le code ou dans l'historique Git (`git log --all --full-history -- '*.env*'`). Un secret déjà publié se change chez le fournisseur.
11. Injection SQL : aucune chaîne utilisateur collée dans une requête, y compris dans `sql.raw`.
12. Script dans un champ : `dangerouslySetInnerHTML`, HTML issu de markdown, emails entrants, noms de fichiers.
13. Fichiers déposés : type contrôlé sur le contenu, taille limitée, stockage privé, liens signés.
14. Instructions cachées dans un message, un email ou un PDF lu par l'IA : elles ne déclenchent aucune action. Les droits sont ceux de l'utilisateur et les actions sensibles passent par une validation.
15. Dépendances : `npm audit`, failles hautes et critiques, avec la version qui corrige.

## Comptes et coûts

16. Inventaire des clés : fournisseur, emplacement, usage réel, droits minimaux. Une clé inutilisée est à révoquer.
17. Accès donnés à des tiers et applis connectées (OAuth, GitHub, Vercel) : encore utiles ?
18. Consoles, prévisualisations et tâches planifiées (`/api/cron/tick`) : fermées sans jeton.
19. Limites de débit et plafonds de dépense : IA, SMS, appels, email. Aucune tâche qui se relance sans fin.
20. SMS et emails commerciaux : consentement enregistré et désinscription respectée.
21. Traces : connexions, changements de droits et gros exports dans le journal d'audit.

## Rendu

- Un tableau des points, du plus grave au moins grave.
- Une liste séparée de ce que la personne doit faire elle-même dans ses comptes (clés à révoquer, double authentification).
- Le rapport reste dans la conversation : ne pas écrire de faille non corrigée dans le dépôt.
- Attendre la validation, puis corriger une faille à la fois avec une vérification qui prouve qu'elle est fermée.

Ce contrôle ne remplace pas la campagne finale (Strix, audit Cloudflare).
