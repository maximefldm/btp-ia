#!/usr/bin/env bash
# Intégration continue : BTP IA avec sa démonstration sur http://localhost:3000, pour essayer les applications.
# Attend un PostgreSQL local avec un administrateur « admin ». Aucune donnée réelle, aucune vraie clé.
set -euo pipefail
# « admin » crée le rôle de l'application, sans super-pouvoir : sinon la séparation des entreprises (RLS) ne serait pas essayée.
psql "postgres://admin:admin@localhost:5432/postgres" -v ON_ERROR_STOP=1 -c "create role btp login password 'btp' nosuperuser nobypassrls" -c "create database btp owner btp"
export DATABASE_URL=postgres://btp:btp@localhost:5432/btp
export DATABASE_MIGRATION_URL=$DATABASE_URL APP_URL=http://localhost:3000 STORAGE_DRIVER=local
export APP_SECRET=essai-essai-essai-essai-essai-essai-essai BTP_NO_MFA_EMAILS=demo@btp-pro.fr DEMO_PASSWORD=${DEMO_PASSWORD:?}
# Fausse clé : elle fait seulement apparaître l'accord demandé avant l'usage de l'IA.
export ANTHROPIC_API_KEY=essai
npx drizzle-kit migrate
npm run db:seed & seed=$!
npx next build
wait $seed
NODE_OPTIONS="--import $PWD/scripts/mobile/acces.mjs" nohup npx next start > serveur.log 2>&1 &
for _ in $(seq 60); do curl -fs -o /dev/null http://localhost:3000/login && exit 0; sleep 1; done
cat serveur.log; exit 1
