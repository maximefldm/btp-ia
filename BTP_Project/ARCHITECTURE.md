# Architecture

Monolithe modulaire Next.js 16 + PostgreSQL 16 + worker Node.

```
src/
  app/                    Pages (App Router) et server actions
    (auth)/               Connexion, 2FA, inscription, invitation
    (account)/            Sécurité du compte, onboarding (hors contrôle d'entreprise)
    (app)/                Application, layout avec contrôle de session et permissions
    _actions/             Server actions : valident, appellent un service, revalident
    api/ai/chat/          Point d'entrée du chat (origine, permission, limite de débit)
  components/             UI réutilisable (ui.tsx, chat-panel, quote-editor…)
  lib/                    Formatage, utilitaires client
  server/
    db/                   Schéma Drizzle, withTenant / withSystem
    auth/                 Mots de passe, sessions, requireCtx
    permissions/          Catalogue et résolution des droits
    services/             Logique métier (seule source de vérité)
    events/               record() (outbox + audit), processeur d'événements
    automations/          Moteur et surveillance périodique
    ai/                   Outils, exécuteur, assistant, fournisseurs LLM
    integrations/         Email
    lib/                  Erreurs, crypto, géocodage, limite de débit
scripts/                  seed.ts, worker.ts
drizzle/                  Migrations SQL
```

## Flux d'une action

1. L'utilisateur (formulaire) ou l'IA (outil) appelle un service.
2. `mutate(ctx, fn)` ouvre une transaction avec `app.company_id`, vérifie la permission, exécute, puis `record()` écrit l'événement de domaine et le journal d'audit dans la même transaction.
3. Après commit, le processeur d'événements est relancé (et le worker le reprend sinon) : réactions intégrées (notifications, alertes), puis automatisations de l'entreprise.

## Worker (`npm run worker`)

Boucle : événements en attente, reprise des automatisations en délai, surveillance (retards, relances, stocks, budgets, doublons de planning), briefs quotidiens à l'heure configurée.

## Choix

Voir DECISIONS.md.

## Capacité mesurée (T-121)
Copie locale : 16 980 entreprises, 100 800 personnes, 2 cœurs pour l'application, 1 pour la base.
- 20 fois plus d'entreprises dans la base : médiane d'une page de 30 à 33 ms.
- 5 000 personnes, une page toutes les 75 s : médiane 49 ms, 95 % sous 337 ms. Au-delà d'environ 100 pages par seconde, les 2 cœurs de l'application saturent ; en ligne, Vercel ajoute des instances.
- La base est la seule ressource partagée. Requêtes réelles rejouées contre elle seule, une page toutes les 75 s par personne : 20 000 personnes sur 1 cœur (95 % des transactions sous 13 ms) ; 50 000 sur 2 cœurs avec `DATABASE_PREPARE=1` (sous 1,5 ms). Données déjà en mémoire : résultat favorable.
- Une entreprise de 33 500 pointages, 9 200 messages et 300 chantiers : 33 pages, toutes sous 160 ms côté serveur.
- Téléphone simulé (processeur ralenti 4 fois, 4G) : 0,1 à 0,3 s entre l'appui et la page.

## Temps réel et notifications push
- Les écritures ajoutent un événement à `live_events` dans leur transaction (visible au COMMIT, identifiants seulement). Chaque instance relit cette table toutes les 2 secondes, une seule fois quel que soit le nombre de personnes connectées, puis prévient les flux SSE ouverts (`/api/stream`). LISTEN/NOTIFY n'est plus utilisé : il ne traverse pas le pooler de la base en ligne. Lignes effacées après 10 minutes.
- Un événement ne contient que des identifiants (entreprise, utilisateurs, conversation). Le flux filtre par entreprise, par destinataire et par conversations lisibles ; le navigateur recharge ensuite les données par les routes habituelles (permissions appliquées). Le flux se ferme après 15 min et le navigateur se reconnecte, ce qui revérifie la session.
- Push : `notify()` marque `push_status = pending` selon les préférences ; le worker envoie via Web Push (VAPID) à chaque appareil abonné, respecte la plage calme (sauf priorité 1) et supprime les abonnements expirés (404/410). À la page de connexion, l'appareil se désabonne (appareils partagés).
