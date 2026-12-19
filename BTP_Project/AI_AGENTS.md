# Assistant IA et agents

## Principe
Le chatbot est un centre de commande : chaque action passe par un outil (`src/server/ai/tools.ts`), qui appelle un service métier. Aucun accès direct à la base.

## Outils (62)
Lecture (18) : tableau de bord, recherche clients/chantiers, disponibilités, tâches, prix, devis, factures, rentabilité, synthèse, trésorerie, simulation de décalage, alertes, automatisations.
Écriture (≈24) : créer/modifier clients, chantiers, tâches, devis, factures, salariés, absences, dépenses, paiements, affectations, décalages, événements chantier, automatisations, mémoire.
Modules ajoutés au lot 2 : documents (recherche, lien PDF), pointage (lecture, saisie, validation), messagerie (message à l'équipe), stock et achats (lecture, mouvements, commandes).
Sensibles : suppression de chantier, émission de facture, avoir, relance externe, message au client, envoi de commande au fournisseur. Toujours confirmées.

## Autonomie
| Niveau | Comportement |
|---|---|
| 1 | Suggère seulement |
| 2 | Prépare l'action, l'utilisateur valide (`ai_pending_actions`) |
| 3 | Exécute et rend compte |

Défaut : 3 en conversation, 2 en arrière-plan, réglable par module dans Paramètres. Les outils sensibles demandent toujours validation.

## Fournisseurs
- `AI_PROVIDER=anthropic` (défaut) : SDK officiel, modèle `claude-opus-5-5`, réflexion adaptative, bascule serveur en cas de refus, cache de prompt.
- `AI_PROVIDER=openai-compatible` : toute passerelle compatible (OmniRoute, auto-hébergée). Pas de rotation de quotas.

Consommation enregistrée dans `ai_usage`.

## Mémoire et brief
`remember` enregistre des faits d'entreprise injectés dans le prompt. Le brief quotidien est généré à l'heure configurée.

## Agents spécialisés (à développer)
Le cahier prévoit 10 agents + un orchestrateur (planning, finance, commercial, achats, RH, qualité…). Aujourd'hui, un seul assistant utilise tous les outils permis ; les agents seront des profils (prompt + sous-ensemble d'outils) au-dessus du même exécuteur.

## Rédaction
Les textes générés suivent les règles humanizer (pas de formules creuses, phrases directes) intégrées au prompt système.

## État
Non testé avec une vraie clé dans cet environnement.
