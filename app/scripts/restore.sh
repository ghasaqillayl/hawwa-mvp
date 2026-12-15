#!/bin/sh
# Restore a backup INTO AN EMPTY database (stops the app first). Usage: ./scripts/restore.sh backups/hawwa-YYYYMMDD-HHMM.sql.gz
set -eu
[ -f "$1" ] || { echo "usage: $0 backups/file.sql.gz"; exit 1; }
echo "This replaces ALL data in the HAWWA database with $1. Type RESTORE to continue:"; read ok; [ "$ok" = "RESTORE" ] || exit 1
docker compose stop app
docker compose exec -T db psql -U hawwa -d postgres -c "DROP DATABASE hawwa;" -c "CREATE DATABASE hawwa OWNER hawwa;"
gunzip -c "$1" | docker compose exec -T db psql -U hawwa -d hawwa
docker compose start app
echo "restored from $1"
