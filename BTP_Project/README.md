# BTP IA

Logiciel SaaS tout-en-un pour les entreprises du BTP (1 à 20 personnes, extensible à 100+). Le chantier est au centre, et l'assistant IA exécute réellement les actions en passant par les mêmes services métier que l'interface.

## Démarrer en local

Prérequis : Node 22+, PostgreSQL 16.

```bash
cp .env.example .env          # renseigner DATABASE_URL, APP_SECRET (32+ caractères)
npm install
npm run db:migrate            # schéma + RLS + triggers d'intégrité
npm run db:seed               # entreprise de démo « Durand Rénovation »
npm run dev                   # http://localhost:3000
npm run worker                # dans un 2e terminal : événements, automatisations, surveillance, briefs
```

Compte de démo : `demo@btp-pro.fr` / `demo-btp-pro` (en ligne : `DEMO_PASSWORD`). Administration SaaS (développement uniquement) : `admin@btp-pro.fr` / `admin-btp-pro` sur `/admin`. En production, donnez le rôle avec `npm run platform:admin -- email`.

L'assistant IA nécessite `ANTHROPIC_API_KEY` (ou `AI_PROVIDER=openai-compatible` + `OPENAI_COMPAT_*` pour une passerelle type OmniRoute). Sans clé, l'assistant affiche un message clair et rien d'autre ne casse.

## Où trouver quoi

| Document | Contenu |
|---|---|
| [SPECIFICATIONS](SPECIFICATIONS.md) | Périmètre fonctionnel et état de chaque module |
| [ARCHITECTURE](ARCHITECTURE.md) | Organisation du code, flux, choix techniques |
| [DATA_MODEL](DATA_MODEL.md) | Tables et relations |
| [PERMISSIONS](PERMISSIONS.md) | Rôles, portées, surcharges, champs sensibles |
| [AI_AGENTS](AI_AGENTS.md) | Assistant, outils, niveaux d'autonomie, fournisseurs |
| [AUTOMATIONS](AUTOMATIONS.md) | Événements, moteur, surveillance |
| [SECURITY](SECURITY.md) | Mesures en place et points ouverts |
| [OFFLINE_SYNC](OFFLINE_SYNC.md) | Hors ligne : fonctionnement, limites, ajout d'une page |
| [TESTS](TESTS.md) | Plan de tests de fin de projet |
| [DEPLOYMENT](DEPLOYMENT.md) | Mise en production |
| [LEGAL_CHECKLIST](LEGAL_CHECKLIST.md) | RGPD, facturation, mentions |
| [ROADMAP](ROADMAP.md) | Ordre de développement et réalisme des échéances |
| [TASKS](TASKS.md) | Suivi des tâches (id, module, fichiers, dépendances, statut, résultat) |
| [DECISIONS](DECISIONS.md) | Journal des décisions |
| [AGENTS](AGENTS.md) | Règles pour les agents de développement |
| [CONTRIBUTING](CONTRIBUTING.md) | Conventions de code et de commit |

Statuts utilisés partout : À concevoir, À développer, En développement, Développé, En test, Validé, Bloqué.
