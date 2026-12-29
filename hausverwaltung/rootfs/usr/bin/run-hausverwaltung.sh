#!/bin/sh
set -eu

mkdir -p /data /data/documents /data/pre-restore-backups

if [ -f /data/options.json ]; then
  PUBLIC_ORIGIN_OPT="$(jq -r '.public_origin // empty' /data/options.json 2>/dev/null || true)"
  if [ -n "$PUBLIC_ORIGIN_OPT" ] && [ "$PUBLIC_ORIGIN_OPT" != "null" ]; then
    export PUBLIC_ORIGIN="$PUBLIC_ORIGIN_OPT"
  fi

  CORS_ORIGINS_OPT="$(jq -r '.cors_origins // empty' /data/options.json 2>/dev/null || true)"
  if [ -n "$CORS_ORIGINS_OPT" ] && [ "$CORS_ORIGINS_OPT" != "null" ]; then
    export CORS_ORIGINS="$CORS_ORIGINS_OPT"
  fi

  TIMEZONE_OPT="$(jq -r '.timezone // empty' /data/options.json 2>/dev/null || true)"
  if [ -n "$TIMEZONE_OPT" ] && [ "$TIMEZONE_OPT" != "null" ]; then
    export TZ="$TIMEZONE_OPT"
  fi
fi

export HOST="${HOST:-0.0.0.0}"
export PORT="${PORT:-3000}"
export DB_PATH="${DB_PATH:-/data/hausverwaltung.db}"
export DOCUMENTS_DIR="${DOCUMENTS_DIR:-/data/documents}"
export SAFETY_BACKUPS_DIR="${SAFETY_BACKUPS_DIR:-/data/pre-restore-backups}"
export MOBILE_OTA_DIR="${MOBILE_OTA_DIR:-/app/mobile/ota-dist}"
export TZ="${TZ:-Europe/Berlin}"

echo "Starte Hausverwaltung-Server auf ${HOST}:${PORT} (DB: ${DB_PATH}, Dokumente: ${DOCUMENTS_DIR}, Zeitzone: ${TZ})..."
exec node /app/server/dist/index.js
