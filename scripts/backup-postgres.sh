#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
: "${MEDFLOW_BACKUP_DIR:?MEDFLOW_BACKUP_DIR is required}"
: "${MEDFLOW_BACKUP_AGE_RECIPIENT:?MEDFLOW_BACKUP_AGE_RECIPIENT must be an age public recipient}"
: "${MEDFLOW_BACKUP_PGSERVICE:?MEDFLOW_BACKUP_PGSERVICE must name a libpq service}"
: "${PGSERVICEFILE:?PGSERVICEFILE must point to a protected pg_service.conf}"
: "${PGPASSFILE:?PGPASSFILE must point to a protected .pgpass file}"
for command in pg_dump age sha256sum mktemp stat ln; do
  command -v "$command" >/dev/null 2>&1 || { echo "Required command unavailable: $command" >&2; exit 1; }
done
case "$MEDFLOW_BACKUP_DIR" in /*) ;; *) echo "MEDFLOW_BACKUP_DIR must be absolute" >&2; exit 1 ;; esac
case "$PGSERVICEFILE" in /*) ;; *) echo "PGSERVICEFILE must be absolute" >&2; exit 1 ;; esac
case "$PGPASSFILE" in /*) ;; *) echo "PGPASSFILE must be absolute" >&2; exit 1 ;; esac
[[ "$MEDFLOW_BACKUP_PGSERVICE" =~ ^[A-Za-z0-9_.-]{1,63}$ ]] || {
  echo "MEDFLOW_BACKUP_PGSERVICE contains unsupported characters" >&2
  exit 1
}
test -f "$PGSERVICEFILE" && test ! -L "$PGSERVICEFILE"
test -f "$PGPASSFILE" && test ! -L "$PGPASSFILE"

mkdir -p -- "$MEDFLOW_BACKUP_DIR"
if [ -L "$MEDFLOW_BACKUP_DIR" ] || [ ! -d "$MEDFLOW_BACKUP_DIR" ]; then
  echo "Backup path must be a real directory, not a symbolic link" >&2
  exit 1
fi
directory_owner="$(stat -c '%u' "$MEDFLOW_BACKUP_DIR")"
if [ "$directory_owner" != "$(id -u)" ]; then
  echo "Backup directory must be owned by the backup process user" >&2
  exit 1
fi
chmod 700 "$MEDFLOW_BACKUP_DIR"

timestamp="$(date -u +%Y%m%dT%H%M%S.%NZ)"
filename="medflow-postgres-$timestamp.dump.age"
final_path="$MEDFLOW_BACKUP_DIR/$filename"
checksum_path="$final_path.sha256"
manifest_path="$final_path.manifest"
temporary="$(mktemp "$MEDFLOW_BACKUP_DIR/.medflow-backup.XXXXXX")"
checksum_temporary="$(mktemp "$MEDFLOW_BACKUP_DIR/.medflow-checksum.XXXXXX")"
manifest_temporary="$(mktemp "$MEDFLOW_BACKUP_DIR/.medflow-manifest.XXXXXX")"
published_paths=()
published_complete=false
cleanup() {
  rm -f -- "$temporary" "$checksum_temporary" "$manifest_temporary"
  if [ "$published_complete" != true ]; then
    for path in "${published_paths[@]}"; do rm -f -- "$path"; done
  fi
}
trap cleanup EXIT

pg_dump --no-password --format=custom --no-owner --no-acl --compress=6 \
  --dbname="service=$MEDFLOW_BACKUP_PGSERVICE" |
  age --encrypt --recipient "$MEDFLOW_BACKUP_AGE_RECIPIENT" --output "$temporary"
test -s "$temporary"
backup_sha256="$(sha256sum "$temporary" | awk '{print $1}')"
release_id="${MEDFLOW_RELEASE_ID:-unknown}"
if [ "$release_id" != "unknown" ] && [[ ! "$release_id" =~ ^[a-f0-9]{40}$ ]]; then
  echo "MEDFLOW_RELEASE_ID must be a full Git SHA or unknown" >&2
  exit 1
fi
printf '%s  %s\n' "$backup_sha256" "$filename" > "$checksum_temporary"
cat > "$manifest_temporary" <<EOF
schema_version=medflow.postgres-backup.v1
created_at=$timestamp
database_service=$MEDFLOW_BACKUP_PGSERVICE
release_id=$release_id
artifact=$filename
scope=postgresql-only
encryption=age
sha256=$backup_sha256
EOF
chmod 600 "$temporary" "$checksum_temporary" "$manifest_temporary"

# Hard-link publication is atomic and fails rather than replacing an existing backup.
ln -- "$temporary" "$final_path"
published_paths+=("$final_path")
ln -- "$checksum_temporary" "$checksum_path"
published_paths+=("$checksum_path")
ln -- "$manifest_temporary" "$manifest_path"
published_paths+=("$manifest_path")
published_complete=true

echo "Encrypted PostgreSQL backup created: $final_path"
echo "Checksum: $checksum_path"
echo "Manifest: $manifest_path"
echo "Scope excludes filesystem media objects and institution-controlled KMS/HSM keys."
