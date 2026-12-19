# Contribuer

- Branche de travail par sujet, PR vers `main`.
- Messages de commit en français, à l'impératif ou descriptifs, un sujet par commit.
- `npm run typecheck` et `npx eslint src` doivent passer avant un push.
- Migrations : modifier `src/server/db/schema/*`, puis `npm run db:generate`. Les règles RLS, triggers et contraintes non exprimables par Drizzle vont dans une migration SQL dédiée (voir `drizzle/0001_rls_and_integrity.sql`). Toute nouvelle table liée à une entreprise doit avoir `company_id` et être ajoutée à la liste RLS.
- Pas de secret dans le dépôt. `.env` est ignoré, seul `.env.example` est versionné.
- Nouveau module : schéma, service, permissions dans `catalog.ts`, outils IA dans `tools.ts`, pages, puis docs.
