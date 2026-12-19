#!/usr/bin/env bash
# Sauvegarde BTP Pro : base PostgreSQL (format custom, compressé) + fichiers (stockage local).
# Le stockage S3 se sauvegarde côté fournisseur (versionnement + réplication), voir BTP_Project/DEPLOYMENT.md.
#
# Usage : ops/backup.sh [dossier_de_destination]
# Variables : DATABASE_MIGRATION_URL (ou DATABASE_URL), STORAGE_LOCAL_DIR, BACKUP_RETENTION_DAYS (14),
#             BACKUP_GPG_RECIPIENT (facultatif : chiffre les archives avec cette clé publique).
set -euo pipefail

DEST="${1:-./backups}"
DB_URL="${DATABASE_MIGRATION_URL:-${DATABASE_URL:?DATABASE_URL manquant}}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
RETENTION="${BACKUP_RETENTION_DAYS:-14}"
mkdir -p "$DEST"
umask 077

encrypt() {
  if [[ -n "${BACKUP_GPG_RECIPIENT:-}" ]]; then
    gpg --batch --yes --trust-model always -r "$BACKUP_GPG_RECIPIENT" -o "$1.gpg" -e "$1" && rm -f "$1"
    echo "$1.gpg"
  else
    echo "$1"
  fi
}

DB_FILE="$DEST/btp-db-$STAMP.dump"
trap 'rm -f "$DB_FILE"' ERR
# Les tables sont en FORCE ROW LEVEL SECURITY : la sauvegarde passe par la politique « système ».
PGOPTIONS="-c app.system=on" pg_dump --enable-row-security --format=custom --compress=9 --no-owner --no-privileges --file="$DB_FILE" "$DB_URL"
pg_restore --list "$DB_FILE" > /dev/null # l'archive doit être lisible
DB_OUT="$(encrypt "$DB_FILE")"

FILES_OUT=""
if [[ "${STORAGE_DRIVER:-local}" != "s3" ]]; then
  SRC="${STORAGE_LOCAL_DIR:-./uploads}"
  if [[ -d "$SRC" ]]; then
    FILES_FILE="$DEST/btp-files-$STAMP.tar.gz"
    tar -czf "$FILES_FILE" -C "$SRC" .
    FILES_OUT="$(encrypt "$FILES_FILE")"
  fi
fi

( cd "$DEST" && sha256sum "$(basename "$DB_OUT")" ${FILES_OUT:+"$(basename "$FILES_OUT")"} > "btp-$STAMP.sha256" )
find "$DEST" -maxdepth 1 -type f -name 'btp-*' -mtime +"$RETENTION" -delete
echo "Sauvegarde terminée : $DB_OUT ${FILES_OUT}"
