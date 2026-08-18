#!/usr/bin/env bash
set -Eeuo pipefail

umask 077

if [[ $# -ne 1 ]]; then
  echo "Usage: $0 /path/to/backup.dump.age" >&2
  exit 2
fi

readonly CONFIG_FILE="${YANGMIND_BACKUP_CONFIG:-/etc/yangmind-backup.conf}"
readonly ENCRYPTED_BACKUP="$1"

if [[ ! -r "$CONFIG_FILE" ]]; then
  echo "Backup configuration is not readable: $CONFIG_FILE" >&2
  exit 1
fi

# shellcheck disable=SC1090
source "$CONFIG_FILE"

if [[ -z "${AGE_IDENTITY_FILE:-}" || ! -r "$AGE_IDENTITY_FILE" ]]; then
  echo "AGE_IDENTITY_FILE is missing or unreadable" >&2
  exit 1
fi

expected_checksum="${ENCRYPTED_BACKUP}.sha256"
if [[ -r "$expected_checksum" ]]; then
  (cd "$(dirname "$ENCRYPTED_BACKUP")" && sha256sum --check "$(basename "$expected_checksum")")
fi

temporary_dump="$(mktemp /tmp/yangmind-restore-check.XXXXXX.dump)"
trap 'rm -f -- "$temporary_dump"' EXIT
age --decrypt --identity "$AGE_IDENTITY_FILE" --output "$temporary_dump" "$ENCRYPTED_BACKUP"
pg_restore --list "$temporary_dump" >/dev/null
echo "Backup archive is readable: $(basename "$ENCRYPTED_BACKUP")"
