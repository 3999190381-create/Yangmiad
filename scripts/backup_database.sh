#!/usr/bin/env bash
set -Eeuo pipefail

umask 077

readonly CONFIG_FILE="${YANGMIND_BACKUP_CONFIG:-/etc/yangmind-backup.conf}"
readonly LOCK_FILE="/run/lock/yangmind-database-backup.lock"

if [[ ! -r "$CONFIG_FILE" ]]; then
  echo "Backup configuration is not readable: $CONFIG_FILE" >&2
  exit 1
fi

# shellcheck disable=SC1090
source "$CONFIG_FILE"

required=(PGHOST PGPORT PGDATABASE PGUSER PGPASSWORD BACKUP_ROOT AGE_RECIPIENT OSS_BUCKET OSS_PREFIX OSSUTIL_CONFIG)
for name in "${required[@]}"; do
  if [[ -z "${!name:-}" ]]; then
    echo "Missing backup setting: $name" >&2
    exit 1
  fi
done

mkdir -p "$BACKUP_ROOT/daily" "$BACKUP_ROOT/weekly"
exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  echo "Another database backup is already running" >&2
  exit 1
fi

timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
basename="yangmind-${timestamp}.dump"
plain="$BACKUP_ROOT/daily/$basename"
encrypted="${plain}.age"
checksum="${encrypted}.sha256"

cleanup_plain() {
  rm -f -- "$plain"
}
trap cleanup_plain EXIT

export PGPASSWORD
pg_dump \
  --host="$PGHOST" \
  --port="$PGPORT" \
  --username="$PGUSER" \
  --dbname="$PGDATABASE" \
  --format=custom \
  --no-owner \
  --no-acl \
  --file="$plain"

pg_restore --list "$plain" >/dev/null
age --recipient "$AGE_RECIPIENT" --output "$encrypted" "$plain"
rm -f -- "$plain"
sha256sum "$encrypted" >"$checksum"

oss_daily="oss://${OSS_BUCKET}/${OSS_PREFIX}/daily/"
/usr/local/bin/ossutil2 cp "$encrypted" "$oss_daily" --config-file "$OSSUTIL_CONFIG"
/usr/local/bin/ossutil2 cp "$checksum" "$oss_daily" --config-file "$OSSUTIL_CONFIG"

if [[ "$(date -u +%u)" == "7" ]]; then
  weekly_encrypted="$BACKUP_ROOT/weekly/$(basename "$encrypted")"
  weekly_checksum="${weekly_encrypted}.sha256"
  cp -- "$encrypted" "$weekly_encrypted"
  cp -- "$checksum" "$weekly_checksum"
  oss_weekly="oss://${OSS_BUCKET}/${OSS_PREFIX}/weekly/"
  /usr/local/bin/ossutil2 cp "$weekly_encrypted" "$oss_weekly" --config-file "$OSSUTIL_CONFIG"
  /usr/local/bin/ossutil2 cp "$weekly_checksum" "$oss_weekly" --config-file "$OSSUTIL_CONFIG"
fi

prune_backups() {
  local directory="$1"
  local keep="$2"
  local files=()
  mapfile -t files < <(
    find "$directory" -maxdepth 1 -type f -name 'yangmind-*.dump.age' -printf '%T@ %p\n' \
      | sort -rn \
      | cut -d' ' -f2-
  )
  if (( ${#files[@]} <= keep )); then
    return
  fi
  for file in "${files[@]:keep}"; do
    rm -f -- "$file" "${file}.sha256"
  done
}

prune_backups "$BACKUP_ROOT/daily" 7
prune_backups "$BACKUP_ROOT/weekly" 4

echo "Database backup completed: $(basename "$encrypted")"
