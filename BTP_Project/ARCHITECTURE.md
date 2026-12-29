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

## Temps réel et notifications push
- Les écritures ajoutent un événement à `live_events` dans leur transaction (visible au COMMIT, identifiants seulement). Chaque instance relit cette table toutes les 2 secondes, une seule fois quel que soit le nombre de personnes connectées, puis prévient les flux SSE ouverts (`/api/stream`). LISTEN/NOTIFY n'est plus utilisé : il ne traverse pas le pooler de la base en ligne. Lignes effacées après 10 minutes.
- Un événement ne contient que des identifiants (entreprise, utilisateurs, conversation). Le flux filtre par entreprise, par destinataire et par conversations lisibles ; le navigateur recharge ensuite les données par les routes habituelles (permissions appliquées). Le flux se ferme après 15 min et le navigateur se reconnecte, ce qui revérifie la session.
- Push : `notify()` marque `push_status = pending` selon les préférences ; le worker envoie via Web Push (VAPID) à chaque appareil abonné, respecte la plage calme (sauf priorité 1) et supprime les abonnements expirés (404/410). À la page de connexion, l'appareil se désabonne (appareils partagés).
