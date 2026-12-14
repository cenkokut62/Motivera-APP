#!/usr/bin/env bash
# Manual database backup. The Supabase free plan has no automatic backups or PITR (decision doc §19).
# Usage: SUPABASE_DB_URL='postgresql://...' scripts/db-backup.sh [output-dir]
#   SUPABASE_DB_URL: Supabase > Connect > Session pooler URI (contains the DB password; never commit it).
#   output-dir: defaults to ~/motivera-backups (outside the repo; files hold personal data, see doc §17).
set -euo pipefail

: "${SUPABASE_DB_URL:?Set SUPABASE_DB_URL (Supabase > Connect > Session pooler URI)}"

if ! command -v pg_dump >/dev/null; then
  echo "pg_dump not found. Install: brew install libpq && brew link --force libpq" >&2
  exit 1
fi
major="$(pg_dump --version | grep -oE '[0-9]+' | head -1)"
if [ "$major" -lt 17 ]; then
  echo "pg_dump $major is too old for Postgres 17; install libpq 17 or newer." >&2
  exit 1
fi

out="${1:-$HOME/motivera-backups}"
umask 077
mkdir -p "$out"
file="$out/motivera-$(date -u +%Y%m%dT%H%M%SZ).dump"

# App data, auth users and the migration history. Storage files live outside Postgres and are not included.
pg_dump "$SUPABASE_DB_URL" \
  --format=custom \
  --no-owner \
  --schema=public --schema=private --schema=auth --schema=supabase_migrations \
  --file="$file"

# Fail loudly if the archive cannot be read back.
pg_restore --list "$file" >/dev/null
echo "Backup written: $file ($(du -h "$file" | cut -f1))"
