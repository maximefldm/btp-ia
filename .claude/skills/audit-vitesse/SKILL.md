---
name: audit-vitesse
description: Revue de performance de BTP Pro, du navigateur à la base de données. À utiliser quand l'app est lente, avant une mise en production, ou quand on demande d'accélérer un écran.
---

# Audit de vitesse BTP Pro

Mesurer avant de proposer : écran concerné, durée, requête ou script en cause. Pour chaque point : appliqué, absent ou sans objet, avec le fichier et l'effet pour l'utilisateur. Classer les manques par gain, attendre la validation, puis corriger un point à la fois.

## À regarder en premier

- Requêtes en boucle (une par ligne d'une liste) au lieu d'une seule.
- Index manquants sur les filtres et les tris, surtout avec `company_id` en tête. Voir le skill `supabase-postgres-best-practices`.
- Réponses de l'assistant affichées au fil de l'eau.
- Photos de chantier : WebP ou AVIF, taille adaptée à l'écran, chargement différé hors écran.

## Serveur et base

- Requêtes indépendantes lancées en parallèle.
- Listes paginées, colonnes utiles seulement.
- Travaux longs (IA, exports, emails, PDF) dans le worker, jamais dans la page.
- Délai maximal sur chaque API externe.
- Connexions à la base réutilisées par le pooler, fonctions dans la région de la base (dub1 et eu-west-1).
- Cache pour ce qui est lu souvent et change peu, toujours séparé par entreprise.

## Navigateur

- Squelette pendant le chargement, sans animation décorative et sans saut de page. Voir `fix-layout-shift`.
- Une donnée chargée une seule fois et partagée entre les composants.
- Recherche déclenchée après la fin de la frappe.
- Affichage immédiat d'une action simple, avec retour en arrière si le serveur refuse. Jamais pour un paiement ou une facture.
- Code chargé par page, dépendances inutiles retirées, scripts tiers en différé.
- Longues listes : seules les lignes visibles sont rendues.
- Polices hébergées par l'app, deux graisses au plus.
- Fichiers versionnés gardés longtemps en cache.

## Contrôle

Tester avec un téléphone lent et un réseau de chantier (4G faible), puis comparer la mesure avant et après. Voir `react-best-practices` pour le détail React et Next.js.

Ne pas ajouter Redis, répartiteur de charge ou traçage tant qu'une mesure ne le justifie pas.
