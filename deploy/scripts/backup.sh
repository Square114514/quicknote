#!/usr/bin/env bash
set -euo pipefail
umask 077
: "${DB_PATH:?}" "${UPLOAD_DIR:?}"
root=${BACKUP_DIR:-/var/backups/quicknote}
[[ -f "$DB_PATH" && -d "$UPLOAD_DIR" && -d "$root" ]]
out=$(mktemp -d "$root/$(date -u +%Y%m%dT%H%M%SZ)-XXXXXXXX")
python3 "$(dirname "$0")/snapshot.py" backup "$out"
printf '%s\n' "$out"
