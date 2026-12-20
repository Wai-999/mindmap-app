#!/usr/bin/env bash
# Browser-preview the app the way the desktop build runs it (no sign-in, SQLite),
# against a throwaway database — never the hosted DB from .env, never the real
# desktop library. Used for visual checks; `npx prisma generate` restores the
# Postgres client afterwards (the e2e teardown does the same).
set -euo pipefail
cd "$(dirname "$0")/.."
DB_DIR="${PREVIEW_DB_DIR:-$(pwd)/tests/e2e-local/.tmp/preview}"
mkdir -p "$DB_DIR"
export DATABASE_URL="file:$DB_DIR/preview.db"
npx prisma generate --schema=prisma/local/schema.prisma >/dev/null
npx prisma db push --skip-generate --schema=prisma/local/schema.prisma >/dev/null
# Collaboration off: .env's Liveblocks key would otherwise open rooms for these
# throwaway maps in the real Liveblocks project (an explicitly empty value wins over
# .env, which Next never lets override variables already set in the environment).
export LIVEBLOCKS_SECRET_KEY=""
export NEXT_DIST_DIR=.next-preview LOCAL_NO_AUTH=true PORT=3400 AUTH_TRUST_HOST=true
export NEXTAUTH_URL=http://127.0.0.1:3400 ATTACHMENT_STORAGE_PATH="$DB_DIR/attachments"
exec npx next dev --turbopack --hostname 127.0.0.1 --port 3400
