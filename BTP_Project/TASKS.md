# Suivi des tâches

Statuts : À concevoir, À développer, En développement, Développé, En test, Validé, Bloqué.

| Id | Description | Module | Fichiers | Dépend de | Statut | Résultat |
|---|---|---|---|---|---|---|
| T-001 | Initialiser Next.js 16, TypeScript, Tailwind v4, ESLint | Socle | package.json, next.config.ts | — | Développé | Build OK |
| T-002 | Schéma de données des 13 modules | Socle | src/server/db/schema/* | T-001 | Développé | 0000_init.sql appliquée |
| T-003 | RLS multi-entreprises, triggers factures et audit | Socle / Sécurité | drizzle/0001_rls_and_integrity.sql, src/server/db/index.ts | T-002 | Développé | 48 tables en RLS FORCE |
| T-004 | Authentification : argon2id, sessions, 2FA TOTP chiffrée | Sécurité | src/server/auth/*, src/server/lib/crypto.ts | T-002 | Développé | Connexion testée |
| T-005 | Catalogue et résolution des permissions (rôles, portées, surcharges, champs) | Permissions | src/server/permissions/* | T-002 | Développé | Appliqué dans tous les services |
| T-006 | Outbox d'événements + journal d'audit | Automatisations | src/server/events/record.ts | T-003 | Développé | 23 événements de seed enregistrés |
| T-007 | Processeur d'événements, notifications, alertes | Automatisations | src/server/events/processor.ts | T-006 | Développé | Tous traités, alerte d'absence produite |
| T-008 | Moteur d'automatisations (action, notify, delay, condition, validation) | Automatisations | src/server/automations/engine.ts, services/automations.ts | T-007 | Développé | Automatisation par défaut déclenchée au seed |
| T-009 | Surveillance périodique (retards, relances, stocks, budget, doublons) | Automatisations | src/server/automations/monitor.ts | T-007 | Développé | Non exercé sur données réelles |
| T-010 | Services clients et chantiers (géocodage, cascade, 360) | Clients/Chantiers | services/clients.ts, services/sites.ts, lib/geocode.ts | T-005 | Développé | Pages OK |
| T-011 | Services équipes, absences, disponibilités, impact | Équipes | services/workers.ts | T-005 | Développé | Pages OK |
| T-012 | Services tâches (dépendances, cycles, avancement) | Planning | services/tasks.ts | T-010 | Développé | — |
| T-013 | Devis, base de prix, factures, avoirs, paiements | Facturation | services/billing.ts | T-010 | Développé | Devis de démo affiché |
| T-014 | Finances : rentabilité, synthèse, trésorerie, dépenses | Finances | services/finance.ts | T-013 | Développé | Page OK |
| T-015 | Tableau de bord et simulation de décalage | Centre de contrôle | services/dashboard.ts | T-010..T-014 | Développé | Page OK |
| T-016 | Flux devis→chantier, relance facture, brief quotidien | Transverse | services/flows.ts, services/brief.ts | T-013 | Développé | — |
| T-017 | Inscription, entreprises multiples, invitations, paramètres | Administration | services/accounts.ts | T-004 | Développé | — |
| T-018 | Email (Resend optionnel, jamais de faux envoi) | Intégrations | src/server/integrations/email.ts | — | Développé | Non configuré ici |
| T-019 | Registre d'outils IA (48) et exécuteur avec autonomie | IA | src/server/ai/tools.ts, executor.ts | T-010..T-016 | Développé | Typecheck OK |
| T-020 | Assistant conversationnel, mémoire, fournisseurs Anthropic / compatible OpenAI | IA | src/server/ai/assistant.ts, providers/* | T-019 | Développé | Non testé faute de clé API |
| T-021 | Seed de démonstration et worker | Socle | scripts/seed.ts, scripts/worker.ts | T-007 | Développé | Seed OK |
| T-022 | Interface : thème, composants, navigation filtrée par permissions | UI | src/app/globals.css, src/components/* | T-005 | Développé | — |
| T-023 | Pages connexion, 2FA, inscription, invitation, sécurité, onboarding | UI | src/app/(auth)/*, src/app/(account)/* | T-004, T-017 | Développé | Connexion testée |
| T-024 | Pages chantiers, clients, planning, équipes | UI | src/app/(app)/sites, clients, planning, team | T-010..T-012 | Développé | 200, pas d'erreur |
| T-025 | Pages devis, prix, factures, finances | UI | src/app/(app)/quotes, invoices, finance | T-013, T-014 | Développé | 200, pas d'erreur |
| T-026 | Pages automatisations, notifications, réglages, assistant, chat flottant, actions en attente | UI | src/app/(app)/*, components/chat-panel.tsx, pending-actions.tsx | T-008, T-020 | Développé | 200, pas d'erreur |
| T-027 | Documentation BTP_Project/ | Docs | BTP_Project/* | — | Développé | 17 fichiers |
| T-028 | Documents et photos (upload, stockage local/S3, contrôle d'accès, commentaires) | Documents | services/documents.ts, lib/storage.ts, api/documents, (app)/documents | T-003 | Développé | Upload photo+PDF OK, HTML refusé, accès anonyme 401 |
| T-029 | PDF devis et factures avec mentions légales, archivage à l'émission | Facturation | pdf/billing-pdf.ts, services/pdf.ts, api/quotes|invoices/[id]/pdf | T-013, T-028 | Développé | PDF devis généré (200, application/pdf) ; rendu vérifié visuellement |
| T-030 | Pointage et validation des heures | Pointage | services/time.ts, (app)/time, components/clock-in.tsx | T-011 | Développé | Page OK, heures de démo affichées |
| T-031 | Messagerie de chantier | Messagerie | services/messaging.ts, (app)/messages | T-010 | Développé | Ouverture du canal et envoi testés |
| T-032 | Stocks et achats (circuit de validation) | Stocks | services/stock.ts, (app)/stock, (app)/purchases | T-010 | Développé | Réception de commande testée, alerte stock bas levée |
| T-033 | Portail client (invitation, espace, acceptation de devis en ligne) | Portail | services/portal.ts, (app)/portal, drizzle/0002_portal.sql | T-013, T-028 | Développé | Parcours testé : invitation → compte client → acceptation signée ; pages internes refusées |
| T-034 | Agents spécialisés + orchestrateur | IA | ai/agents.ts, ai/orchestrator.ts, drizzle/0003_agents.sql, (app)/agents | T-020 | Développé | Chaîne testée avec un faux modèle ; non testé avec un vrai modèle |
| T-035 | Onboarding conversationnel avec import | IA | services/onboarding.ts, (app)/setup | T-020 | Développé | Import CSV Windows-1252 testé, doublons ignorés, fiche de démarrage chantier testée |
| T-036 | Application Capacitor et hors ligne | Mobile | — | T-028, T-030 | Développé | Voir T-050 |
| T-037 | Admin SaaS : entreprises et usage, abonnements, suspension, formules et plafonds, tickets, accès support accordé par le patron | Plateforme | services/platform.ts, services/support.ts, app/admin, (app)/settings/support, drizzle/0004 | T-017 | Développé | Vérifié : 404 pour un non-admin, demande d'accès → acceptation → vue support journalisée, ticket et réponse notifiée, suspension → page dédiée → réactivation, plafond de 3 utilisateurs bloque la 3e invitation |
| T-038 | Prospection et agent commercial : prospects, échanges multicanal journalisés, import CSV, campagnes email validées, lien d'opposition signé, statistiques, 7 outils IA, purge 3 ans | Prospection | services/prospects.ts, (app)/prospects, (auth)/u/[token], ai/tools.ts, drizzle/0007 | T-034 | Développé | Vérifié : particulier sans consentement refusé, refus sans raison refusé, réponse reçue → « A répondu », délai de 30 jours respecté, envoi bloqué sans service email, opposition par lien signé, lien falsifié refusé, ré-ajout d'une adresse opposée bloqué |
| T-039 | Éditeur de permissions fin et journal d'audit consultable | Administration | services/permissions-admin.ts, (app)/settings/permissions, (app)/settings/audit | T-005 | Développé | Vérifié : rôle modifié et persistant, exception individuelle, entrées au journal, filtre support BTP Pro. Corrigé : formulaire qui gardait les choix du rôle précédent |
| T-040 | Limite de débit partagée, CSP, verrouillage de compte | Sécurité | lib/rate-limit.ts, proxy.ts, services/accounts.ts, drizzle/0006 | — | Développé | Vérifié : en-tête CSP avec nonce, 12 pages sans violation, compteur d'échecs incrémenté, limite par email+IP et par IP |
| T-041 | Campagne de tests complète + Strix | Tests | — | tout | À développer | — |
| T-042 | Mentions légales entreprise (décennale, RCS, IBAN…) et validation zod des paramètres | Administration | services/accounts.ts, (app)/settings | T-017 | Développé | — |
| T-043 | Outils IA documents, pointage, messagerie, stock (14 outils) | IA | ai/tools.ts | T-028..T-032 | Développé | Typecheck OK, non testés avec clé |
| T-044 | Antivirus et purge des fichiers orphelins | Sécurité | — | T-028 | À développer | — |
| T-045 | Temps réel messagerie (WebSocket) et notifications push | Messagerie | — | T-031 | À concevoir | — |
| T-046 | Correction : un formulaire partiel de paramètres effaçait SIRET/adresse | Administration | services/accounts.ts | T-042 | Développé | Vérifié : le SIRET reste après enregistrement des mentions légales |
| T-047 | Réponses vocales et analyse de documents à l'onboarding | IA | — | T-035 | À concevoir | — |
| T-048 | Facturation automatique des abonnements (prestataire de paiement) | Plateforme | — | T-037 | À concevoir | Le statut d'abonnement est saisi à la main par l'admin |
| T-050 | Mode hors ligne : espace Terrain, instantané, file locale, synchronisation à exécution unique, service worker, manifeste, configuration Capacitor | Mobile | services/sync.ts, api/sync, lib/offline, components/field-app.tsx, public/sw.js, capacitor.config.ts, drizzle/0005 | T-029..T-031 | Développé | Vérifié hors ligne (Playwright) : page servie sans réseau, tâche + message + photo en file puis envoyés au retour du réseau, doublon ignoré, pointage antidaté de 3 h accepté, 100 h refusé. Applications natives non générées ici (pas de SDK Android/iOS) |
| T-049 | Consultation hors ligne des plans et documents | Mobile | — | T-050 | À concevoir | — |
| T-051 | Intégrations officielles LinkedIn, WhatsApp Business, publications réseaux sociaux programmées | Prospection | — | T-038 | À concevoir | Nécessite les comptes développeur et validations des plateformes |
| T-052 | Simulations : embauche, nouveau(x) chantier(s), achat de matériel, scénarios enregistrés et comparés, 3 outils IA | Finances | services/simulations.ts, (app)/simulations, components/simulator.tsx, drizzle/0008 | T-025 | Développé | Vérifié : 3 simulations, enregistrement recalculé côté serveur, comparaison côte à côte. Corrigé : formulaire vidé entre deux essais |
| T-053 | Préférences de notifications : catégories × canal (application, email), plage horaire sans email, urgences toujours affichées, copies email envoyées par le worker | Notifications | events/processor.ts, services/notification-prefs.ts, (app)/settings/notifications, drizzle/0009 | T-031 | Développé | Vérifié : préférences enregistrées, notification support masquée dans l'app et mise en file email, worker la marque « skipped » sans service email. Notifications mobiles (push) : T-045 |
| T-054 | RGPD : export des données personnelles, export complet de l'entreprise, suppression du compte (anonymisation) | Sécurité | services/gdpr.ts, api/export/*, (account)/settings/security | T-017 | Développé | Vérifié : export entreprise 32 tables sans secret, export personnel, client refusé (403), seul patron ne peut pas supprimer son compte, client supprimé ne peut plus se connecter |
| T-055 | Tarifs fournisseurs : import CSV de grilles, rattachement par code ou libellé, comparaison (meilleur prix, économie, marge), application du meilleur prix avec historique, 2 outils IA achats | Devis / Achats | services/supplier-prices.ts, (app)/quotes/prices/suppliers, lib/csv-file.ts, drizzle/0010 | T-019, T-032 | Développé | Vérifié : import (1 rattachée, 1 non rattachée, 1 prix illisible ignorée), comparaison 24,00 → 21,90 €, marge 46,7 → 51,3 %, application avec historique |
| T-056 | Factur-X 1.0 EN 16931 : XML CII joint aux factures, acomptes, soldes et avoirs émis ; PDF/A-3B (polices Liberation Sans intégrées, profil sRGB, XMP) ; SIREN et TVA client | Factures | pdf/facturx.ts, pdf/billing-pdf.ts, assets/pdf, services/clients.ts, drizzle/0011 | T-020 | Développé | Vérifié : XSD Factur-X OK et règles EN 16931 officielles (schematron CEN) sans erreur pour facture, avoir et franchise de TVA, facture émise dans l'application extraite et validée. Non fait : veraPDF, raccordement PA |
