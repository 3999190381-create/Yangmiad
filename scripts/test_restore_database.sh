#!/usr/bin/env bash
set -Eeuo pipefail

umask 077

readonly CONFIG_FILE="${YANGMIND_BACKUP_CONFIG:-/etc/yangmind-backup.conf}"
readonly TEST_DATABASE="yangmind_restore_check"

if [[ ! -r "$CONFIG_FILE" ]]; then
  echo "Backup configuration is not readable: $CONFIG_FILE" >&2
  exit 1
fi

# shellcheck disable=SC1090
source "$CONFIG_FILE"

latest_backup="$(
  find "$BACKUP_ROOT/daily" -maxdepth 1 -type f -name 'yangmind-*.dump.age' -printf '%T@ %p\n' \
    | sort -rn \
    | head -n 1 \
    | cut -d' ' -f2-
)"
if [[ -z "$latest_backup" || ! -r "$latest_backup" ]]; then
  echo "No local encrypted backup is available for restore testing" >&2
  exit 1
fi

temporary_dump="$(mktemp /tmp/yangmind-restore-test.XXXXXX.dump)"
cleanup() {
  sudo -u postgres dropdb --if-exists "$TEST_DATABASE" >/dev/null 2>&1 || true
  rm -f -- "$temporary_dump"
}
trap cleanup EXIT

"$(dirname "$0")/verify_database_backup.sh" "$latest_backup"
age --decrypt --identity "$AGE_IDENTITY_FILE" --output "$temporary_dump" "$latest_backup"
chown root:postgres "$temporary_dump"
chmod 640 "$temporary_dump"
sudo -u postgres dropdb --if-exists "$TEST_DATABASE"
sudo -u postgres createdb --owner="$PGUSER" "$TEST_DATABASE"
sudo -u postgres pg_restore \
  --exit-on-error \
  --dbname="$TEST_DATABASE" \
  --no-owner \
  --no-acl \
  --role="$PGUSER" \
  "$temporary_dump"

user_count="$(sudo -u postgres psql --dbname="$TEST_DATABASE" --tuples-only --no-align --command='SELECT count(*) FROM users;')"
if [[ ! "$user_count" =~ ^[1-9][0-9]*$ ]]; then
  echo "Restore test did not recover any users" >&2
  exit 1
fi

echo "Database restore test completed with ${user_count} users"
