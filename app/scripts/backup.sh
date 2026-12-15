#!/bin/sh
# Daily backup of the HAWWA database (run from the folder with docker-compose.yml; schedule with cron):
#   0 2 * * *  cd /opt/hawwa && ./scripts/backup.sh >> backups/backup.log 2>&1
# Keeps 30 days. Copy the backups folder off the server too (e.g. to cloud storage).
set -eu
mkdir -p backups
f="backups/hawwa-$(date +%Y%m%d-%H%M).sql.gz"
docker compose exec -T db pg_dump -U hawwa -d hawwa --no-owner | gzip > "$f"
find backups -name 'hawwa-*.sql.gz' -mtime +30 -delete
echo "backup written: $f"
