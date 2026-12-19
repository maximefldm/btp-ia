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

## Sauvegardes et restauration
- **Base** : en plus des sauvegardes et du PITR de l'hébergeur, `npm run db:backup -- /chemin` (script `ops/backup.sh`) produit une archive `pg_dump` (format custom) vérifiée par `pg_restore --list`, une archive des fichiers si le stockage est local, et un fichier de sommes SHA-256. Rétention `BACKUP_RETENTION_DAYS` (14 j). `BACKUP_GPG_RECIPIENT` chiffre les archives. Les tables étant en `FORCE ROW LEVEL SECURITY`, le script passe `app.system=on` et `--enable-row-security`.
- À planifier chaque nuit (cron ou tâche planifiée de l'hébergeur) et à copier hors du site (autre région ou autre fournisseur).
- **Fichiers S3** : activer le versionnement du bucket et la réplication vers une autre région ; règle de cycle de vie pour les anciennes versions (90 j).
- **Restauration** : `RESTORE_DATABASE_URL=... npm run db:restore -- btp-db-XXXX.dump [btp-files-XXXX.tar.gz]` (script `ops/restore.sh`). Le script vérifie les sommes, refuse une base ou un dossier non vide, puis restaure. Recréer ensuite le rôle applicatif sans `BYPASSRLS` et ses droits, faire pointer `DATABASE_URL` sur la base restaurée, redémarrer l'application et le worker.
- **Exercice** : tester une restauration complète au moins une fois par trimestre dans une base vide (vérifié en développement le 2026-12-19 : 55 politiques RLS, données et fichiers restaurés).
- **Objectifs** : perte de données maximale 24 h avec les sauvegardes nocturnes (quelques minutes avec le PITR), remise en service visée en moins de 4 h.

## Fichiers déposés
- **Antivirus** : chaque dépôt est analysé par ClamAV (`CLAMAV_HOST`, `CLAMAV_PORT`) avant stockage. Fichier infecté refusé et journalisé (`document.virus_blocked`). En production, définir `CLAMAV_REQUIRED=1` pour refuser les dépôts si ClamAV est injoignable, et maintenir les signatures à jour (`freshclam`).
- **Corbeille** : un document supprimé reste récupérable `DOCUMENT_RETENTION_DAYS` jours (30), puis le worker efface le fichier et la fiche. Les fichiers orphelins (dépôt interrompu) de plus de 24 h sont effacés. Les PDF de factures émises ne sont jamais supprimés.

## Hébergement
À décider (hébergeur européen recommandé pour le RGPD).
