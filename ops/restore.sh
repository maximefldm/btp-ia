#!/usr/bin/env bash
# Restauration BTP Pro dans une base VIDE (jamais par-dessus la production en service).
# Usage : ops/restore.sh <btp-db-*.dump[.gpg]> [btp-files-*.tar.gz[.gpg]]
# Variables : RESTORE_DATABASE_URL (base cible, rôle propriétaire), STORAGE_LOCAL_DIR (dossier cible des fichiers).
set -euo pipefail

DB_ARCHIVE="${1:?archive de base attendue}"
FILES_ARCHIVE="${2:-}"
TARGET="${RESTORE_DATABASE_URL:?RESTORE_DATABASE_URL manquant (base cible vide)}"

SUM="$(dirname "$DB_ARCHIVE")/btp-$(basename "$DB_ARCHIVE" | sed -E 's/^btp-db-([0-9TZ]+)\..*/\1/').sha256"
if [[ -f "$SUM" ]]; then ( cd "$(dirname "$SUM")" && sha256sum -c "$(basename "$SUM")" ); fi

decrypt() { if [[ "$1" == *.gpg ]]; then local out; out="$(mktemp)"; gpg --batch --yes -o "$out" -d "$1"; echo "$out"; else echo "$1"; fi; }

TABLES="$(psql "$TARGET" -Atc "select count(*) from pg_tables where schemaname='public'")"
if [[ "$TABLES" != "0" ]]; then echo "La base cible n'est pas vide ($TABLES tables) : restauration annulée." >&2; exit 1; fi

DB_FILE="$(decrypt "$DB_ARCHIVE")"
pg_restore --no-owner --no-privileges --exit-on-error --dbname="$TARGET" "$DB_FILE"
echo "Base restaurée. Pensez à recréer le rôle applicatif sans BYPASSRLS et ses droits (voir DEPLOYMENT.md)."

if [[ -n "$FILES_ARCHIVE" ]]; then
  DEST="${STORAGE_LOCAL_DIR:-./uploads}"
  mkdir -p "$DEST"
  if [[ -n "$(ls -A "$DEST")" ]]; then echo "Le dossier $DEST n'est pas vide : fichiers non restaurés." >&2; exit 1; fi
  tar -xzf "$(decrypt "$FILES_ARCHIVE")" -C "$DEST"
  echo "Fichiers restaurés dans $DEST."
fi
