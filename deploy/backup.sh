#!/bin/sh
# Nightly pg_dump for the dime-db Postgres container. See migration plan
# Phase 7 — the VPS has no backup strategy for anything today
# (VPS-INFRA.md "Known gaps"), so this is not optional.
#
# Install: crontab entry is deploy/cron.d/dimeport, which calls this script.
# No .env sourcing here on purpose — `docker exec dime-db ...` already runs
# inside the dime-db container's own environment (it inherits PGPASSWORD
# from the `db` service's environment automatically), so this script never
# needs deploy/.env's contents directly. POSTGRES_DB / BACKUP_REMOTE_DEST
# are passed in via the cron line itself instead (see deploy/cron.d/dimeport)
# — keeps DB credentials out of a root-run script's own environment, and
# sidesteps ever having to `.`-source a file with unquoted values in it.
#
# BACKUP_REMOTE_DEST is deliberately unset by default — writing dumps only
# to the same unbacked disk they're backing up is not a backup. Fill this
# in (rsync target, object storage, etc. — see migration plan open question
# #3) before trusting this in production.

set -eu

DEPLOY_DIR="$(cd "$(dirname "$0")" && pwd)"
BACKUP_DIR="${DEPLOY_DIR}/backups"
TIMESTAMP="$(date +%Y%m%d-%H%M%S)"
DUMP_FILE="${BACKUP_DIR}/dime-db-${TIMESTAMP}.sql.gz"
KEEP_DAYS=14
POSTGRES_DB="${POSTGRES_DB:-postgres}"

mkdir -p "${BACKUP_DIR}"

docker exec dime-db pg_dump -U postgres -d "${POSTGRES_DB}" \
  | gzip > "${DUMP_FILE}"

find "${BACKUP_DIR}" -name 'dime-db-*.sql.gz' -mtime "+${KEEP_DAYS}" -delete

if [ -n "${BACKUP_REMOTE_DEST:-}" ]; then
  rsync -a "${DUMP_FILE}" "${BACKUP_REMOTE_DEST}"
else
  echo "dime-backup: BACKUP_REMOTE_DEST not set — dump stayed local at ${DUMP_FILE}, not actually backed up off-box" >&2
fi
