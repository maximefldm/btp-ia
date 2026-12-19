# Spécifications et état des modules

Référence complète : cahier des charges du 2026-12-19. Ce document suit l'état réel de chaque module.

| # | Module | État | Ce qui existe | Ce qui manque |
|---|---|---|---|---|
| 1 | Centre de contrôle (tableau de bord) | Développé | KPIs, alertes, chantiers en retard ou sans équipe, factures en retard, brief du jour, simulation de décalage | Widgets personnalisables |
| 2 | Clients et chantiers (360) | Développé | Fiches client, chantiers avec géocodage BAN, vue 360 (équipe, tâches, devis, factures, dépenses, rentabilité, journal), décalage en cascade, archivage/restauration | Photos, plans, carte |
| 3 | Planning et tâches | Développé | Grille hebdomadaire, tâches avec dépendances (détection de cycles), statuts, affectations, conflits de planning | Glisser-déposer, vue Gantt |
| 4 | Équipes et sous-traitants | Développé | Salariés/sous-traitants, absences avec analyse d'impact, disponibilités, coût horaire masqué selon permission | Habilitations et documents RH |
| 5 | Pointage et heures | Développé | Début/fin de journée avec GPS facultatif (demandé au clic), saisie manuelle, contrôle des chevauchements, validation/refus par lot, totaux hebdomadaires, coût horaire figé, alerte de pointage oublié, outils IA | Export paie, heures supplémentaires |
| 6 | Devis | Développé | Éditeur de lignes, base de prix avec historique, statuts, acceptation, conversion en chantier, PDF avec mentions légales et « Bon pour accord » | Signature électronique, envoi email |
| 7 | Factures et paiements | Développé | Acompte/solde depuis devis, émission immuable, numérotation, avoirs, paiements, relances, PDF avec mentions légales (décennale, pénalités, 40 €), exemplaire PDF archivé à l'émission | Factur-X, envoi email |
| 8 | Finances (CFO) | Développé | Rentabilité par chantier, synthèse par période, prévision de trésorerie, dépenses | Rapprochement bancaire, export comptable |
| 9 | Documents et photos | Développé | Upload multiple (25 Mo, type vérifié sur le contenu), stockage local ou S3, téléchargement après contrôle d'accès, galerie photos, aperçu PDF, dossiers, visibilité interne/sous-traitants/client, commentaires, recherche, outils IA | Annotation de photos, OCR, purge des fichiers supprimés |
| 10 | Messagerie | Développé | Canaux par chantier (équipe, sous-traitants, client), interne, directs et groupes, non-lus, pièces jointes (documents du chantier), idempotence d'envoi, rafraîchissement automatique, outils IA (message client soumis à confirmation) | Temps réel par WebSocket, notifications push, analyse IA des messages |
| 11 | Stocks et achats | Développé | Fournisseurs, consommables et équipements (code QR), entrées/sorties/ajustements, sortie vers chantier = dépense du chantier, déplacement d'équipement, commandes avec demande → validation → commande → réception partielle, envoi email au fournisseur si configuré, alertes stock bas et livraison en retard, outils IA | Scan de QR code mobile, comparaison de prix fournisseurs |
| 12 | Assistant IA et agents | Développé (non testé avec un vrai modèle) | 10 agents spécialisés + orchestrateur (enchaînements sur alertes, délégation depuis le chat, verrou par chantier, limite quotidienne, page Agents), assistant adapté au rôle, chat qui exécute 66 outils, 3 niveaux d'autonomie, actions en attente de validation, mémoire d'entreprise, brief quotidien, fournisseurs Anthropic et compatible OpenAI | Test avec une clé réelle, voix, prospection |
| 13 | Administration et paramètres | Développé | Paramètres entreprise, modules activés, autonomie par module, invitations, rôles, 2FA TOTP, multi-entreprises | Éditeur de permissions fin, journal d'audit consultable |
| — | Automatisations | Développé | Moteur événementiel, étapes action/notification/délai/condition, automatisations par défaut, surveillance périodique | Éditeur visuel |
| — | Onboarding intelligent | Développé | Page Configuration calculée sur les données réelles (9 étapes, jamais bloquante), assistant conversationnel qui consulte l'état avant de questionner, import CSV clients et salariés (séparateur ; ou , , encodage Excel, doublons ignorés), récapitulatif, bandeau sur le tableau de bord ; fiche de démarrage de chaque chantier (10 questions du cahier) remplissable par formulaire ou par l'assistant | Réponses vocales, analyse de documents importés (PDF, photos) |
| — | Portail client | Développé | Invitation depuis la fiche client, espace dédié (avancement des chantiers, devis, factures PDF, documents « visible client », messagerie avec l'entreprise), acceptation de devis en ligne (nom, case « Bon pour accord », horodatage, IP, empreinte SHA-256 du PDF), refus motivé, modules internes inaccessibles | Paiement en ligne, signature électronique qualifiée (eIDAS) |
| — | Admin SaaS | À développer | Schéma plans, abonnements, tickets, accès support | Application séparée |
| — | Hors ligne / mobile | À développer | Voir OFFLINE_SYNC.md | Capacitor, file d'attente locale |

## Simulation et aide à la décision (§10)
Page Simulations (permission « rentabilité ») et outils IA `simulate_site_shift`, `simulate_hire`, `simulate_new_site`, `simulate_equipment`. Lecture seule : aucune donnée modifiée. Chaque résultat donne un avis, des indicateurs, les hypothèses et les alertes (données manquantes, équipe insuffisante, marge sous la moyenne). Base de calcul : 90 derniers jours (factures, dépenses, heures pointées), coût horaire moyen des salariés, charge de tâches à 60 jours, délai de paiement. Les scénarios enregistrés (recalculés côté serveur) se comparent à 4 au plus.

