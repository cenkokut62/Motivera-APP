#!/usr/bin/env bash
# Restores tenant data keys from a db-keys-export.sh file into a database restored from a dump
# (decision doc §17). Existing keys of the same tenant are replaced.
# Usage: SUPABASE_DB_URL='postgresql://...' scripts/db-keys-import.sh <file.csv.enc>
set -euo pipefail

: "${SUPABASE_DB_URL:?Set SUPABASE_DB_URL (Supabase > Connect > Session pooler URI)}"
file="${1:?Usage: scripts/db-keys-import.sh <file.csv.enc>}"
command -v psql >/dev/null || { echo "psql not found. Install: brew install libpq" >&2; exit 1; }

# Keys reach the database through COPY data, never through statement text (logs, pg_stat_statements).
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -in "$file" |
  psql "$SUPABASE_DB_URL" -X -q -1 -v ON_ERROR_STOP=1 \
    -c "create temp table restored_keys (tenant_id uuid, data_key text) on commit drop" \
    -c "\\copy restored_keys from pstdin with csv" \
    -c "select count(*) as imported from (select private.import_tenant_key(tenant_id, data_key) from restored_keys) x"
