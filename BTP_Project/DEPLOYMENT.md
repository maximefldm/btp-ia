# Déploiement

## Composants
- App Next.js (`npm run build && npm start`), plusieurs instances possibles.
- Worker (`npm run worker`), une instance (le verrouillage SKIP LOCKED permet d'en ajouter).
- PostgreSQL 16 managé, sauvegardes quotidiennes et PITR.
- Stockage objet compatible S3 (module Documents).

## Base de données
Deux rôles : un rôle de migration (propriétaire des tables, `DATABASE_MIGRATION_URL`) et un rôle applicatif sans `BYPASSRLS` (`DATABASE_URL`).

## Variables
Voir `.env.example`. Obligatoires : `DATABASE_URL`, `APP_SECRET` (32+ caractères aléatoires), `APP_URL`. IA : `ANTHROPIC_API_KEY` ou `OPENAI_COMPAT_*`. Email : `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, `EMAIL_FROM`. Ne jamais définir `BTP_ALLOW_NO_MFA` en production.

## Hébergement
À décider (hébergeur européen recommandé pour le RGPD).
