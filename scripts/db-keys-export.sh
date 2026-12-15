#!/usr/bin/env bash
# Tenant data key backup (decision doc §17). The database backup (db-backup.sh) never holds the keys:
# they live in Supabase Vault, whose root key stays in the Supabase project. A dump restored to another
# project cannot be decrypted without this file.
# Usage: SUPABASE_DB_URL='postgresql://...' scripts/db-keys-export.sh [output-dir]
#   output-dir: defaults to ~/motivera-key-backups. Keep it apart from the database dumps.
#   openssl asks for a passphrase (twice). Store it in the password manager, never next to the file.
set -euo pipefail

: "${SUPABASE_DB_URL:?Set SUPABASE_DB_URL (Supabase > Connect > Session pooler URI)}"
command -v psql >/dev/null || { echo "psql not found. Install: brew install libpq" >&2; exit 1; }

out="${1:-$HOME/motivera-key-backups}"
umask 077
mkdir -p "$out"
file="$out/motivera-keys-$(date -u +%Y%m%dT%H%M%SZ).csv.enc"

# Keys go straight from psql into openssl: never to the screen, a plain file or the statement text.
psql "$SUPABASE_DB_URL" -X -q -v ON_ERROR_STOP=1 \
  -c "\\copy (select tenant_id, data_key from private.export_tenant_keys()) to pstdout with csv" |
  openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt -out "$file"

count="$(openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -in "$file" | wc -l | tr -d ' ')"
echo "Key backup written: $file ($count tenant keys). Test the passphrase now; a lost passphrase loses the data."
