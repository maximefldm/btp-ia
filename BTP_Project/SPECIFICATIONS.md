# Spécifications et état des modules

Référence complète : cahier des charges du 2026-12-19. Ce document suit l'état réel de chaque module.

| # | Module | État | Ce qui existe | Ce qui manque |
|---|---|---|---|---|
| 1 | Centre de contrôle (tableau de bord) | Développé | KPIs, alertes, chantiers en retard ou sans équipe, factures en retard, brief du jour, simulation de décalage | Widgets personnalisables |
| 2 | Clients et chantiers (360) | Développé | Fiches client, chantiers avec géocodage BAN, vue 360 (équipe, tâches, devis, factures, dépenses, rentabilité, journal), décalage en cascade, archivage/restauration | Photos, plans, carte |
| 3 | Planning et tâches | Développé | Grille hebdomadaire, tâches avec dépendances (détection de cycles), statuts, affectations, conflits de planning | Glisser-déposer, vue Gantt |
| 4 | Équipes et sous-traitants | Développé | Salariés/sous-traitants, absences avec analyse d'impact, disponibilités, coût horaire masqué selon permission | Habilitations et documents RH |
| 5 | Pointage et heures | À développer | Schéma `time_entries` et permissions | Services, écrans, validation, géolocalisation |
| 6 | Devis | Développé | Éditeur de lignes, base de prix avec historique, statuts, acceptation, conversion en chantier | PDF, signature électronique, envoi email |
| 7 | Factures et paiements | Développé | Acompte/solde depuis devis, émission immuable, numérotation, avoirs, paiements, relances | PDF, Factur-X, envoi email |
| 8 | Finances (CFO) | Développé | Rentabilité par chantier, synthèse par période, prévision de trésorerie, dépenses | Rapprochement bancaire, export comptable |
| 9 | Documents et photos | À développer | Schéma dossiers/documents/commentaires, dossiers créés à la création d'un chantier | Upload, stockage objet, visionneuse, annotations |
| 10 | Messagerie | À développer | Schéma canaux/messages, canal créé par chantier | Services, temps réel, écrans |
| 11 | Stocks et achats | À développer | Schéma stocks/mouvements/fournisseurs/commandes, alertes stock bas et livraison en retard dans la surveillance | Services, écrans, circuit de validation |
| 12 | Assistant IA et agents | Développé (non testé en réel) | Chat qui exécute 48 outils, 3 niveaux d'autonomie, actions en attente de validation, mémoire d'entreprise, brief quotidien, fournisseurs Anthropic et compatible OpenAI | Test avec une clé réelle, agents spécialisés distincts, voix, prospection |
| 13 | Administration et paramètres | Développé | Paramètres entreprise, modules activés, autonomie par module, invitations, rôles, 2FA TOTP, multi-entreprises | Éditeur de permissions fin, journal d'audit consultable |
| — | Automatisations | Développé | Moteur événementiel, étapes action/notification/délai/condition, automatisations par défaut, surveillance périodique | Éditeur visuel |
| — | Onboarding intelligent | En développement | Assistant de création d'entreprise en étapes | Onboarding conversationnel avec import |
| — | Portail client | À développer | Rôle `client` et portée sur ses chantiers dans les permissions | Écrans dédiés |
| — | Admin SaaS | À développer | Schéma plans, abonnements, tickets, accès support | Application séparée |
| — | Hors ligne / mobile | À développer | Voir OFFLINE_SYNC.md | Capacitor, file d'attente locale |
