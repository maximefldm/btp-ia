# Skills installés pour BTP Pro

Les dix premiers sont des copies figées, contrôlées le 2026-12-21 (SkillSpector 2.14.0 en mode statique, puis lecture des alertes). Pour mettre à jour : recopier depuis la source, relire le diff, changer le commit ci-dessous.

| Skill | Usage dans le projet | Source (commit) |
| --- | --- | --- |
| fix-layout-shift | Écrans qui sautent au chargement | emilkowalski/skills (82d613b) |
| break-ui | Éprouver un écran avec des données extrêmes | emilkowalski/skills (82d613b) |
| mobile-native | Rendu natif sur téléphone (terrain, Capacitor) | emilkowalski/skills (82d613b) |
| emil-design-eng | Finitions d'interface | emilkowalski/skills (82d613b) |
| supabase-postgres-best-practices | Schéma, RLS, index, migrations | supabase/agent-skills (c9be0e9) |
| react-best-practices | Performance React et Next.js | vercel-labs/agent-skills (18e8440) |
| code-review | Relecture selon la demande et les règles du dépôt | mattpocock/skills (6634aff) |
| diagnosing-bugs | Recherche méthodique d'un bug | mattpocock/skills (6634aff) |
| tdd | Tests écrits d'abord, campagne finale seulement | mattpocock/skills (6634aff) |
| show-me | Schémas du code, avec `/show-me` | humanlayer/skills (4d69d20) |
| audit-securite | Recherche de failles en lecture seule, avant mise en production | Écrit pour BTP Pro, thèmes repris de trois ressources Codelynx (14 failles, 5 failles, Verrou) |
| audit-vitesse | Revue de performance, du navigateur à la base | Écrit pour BTP Pro, thèmes repris des 31 règles de Codelynx |

Les règles de `BTP_Project/AGENTS.md` priment sur celles des skills :

- pas d'animation dans l'app, même si `emil-design-eng` en propose ;
- pas de tests systématiques pendant le développement : `tdd` sert à la campagne finale ;
- `audit-securite` : le rapport reste dans la conversation, jamais de faille non corrigée dans le dépôt ;
- `code-review` lance deux sous-agents : l'utiliser quand une relecture est demandée. La référence est `BTP_Project/SPECIFICATIONS.md`, il n'y a pas d'outil de tickets.

Hors du dépôt : l'audit de sécurité de Cloudflare (`cloudflare/security-audit-skill`). Son auteur demande de le lancer depuis l'extérieur du dépôt audité, dans un conteneur jetable. À réserver à la campagne finale.
