#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
: "${MEDFLOW_BACKUP_DIR:?MEDFLOW_BACKUP_DIR is required}"
: "${MEDFLOW_BACKUP_AGE_RECIPIENT:?MEDFLOW_BACKUP_AGE_RECIPIENT must be an age public recipient}"
: "${MEDFLOW_BACKUP_PGSERVICE:?MEDFLOW_BACKUP_PGSERVICE must name a libpq service}"
: "${PGSERVICEFILE:?PGSERVICEFILE must point to a protected pg_service.conf}"
: "${PGPASSFILE:?PGPASSFILE must point to a protected .pgpass file}"
for command in pg_dump age sha256sum mktemp; do
  command -v "$command" >/dev/null 2>&1 || { echo "Required command unavailable: $command" >&2; exit 1; }
done
case "$MEDFLOW_BACKUP_DIR" in /*) ;; *) echo "MEDFLOW_BACKUP_DIR must be absolute" >&2; exit 1 ;; esac
mkdir -p "$MEDFLOW_BACKUP_DIR"
chmod 700 "$MEDFLOW_BACKUP_DIR"
timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
filename="medflow-postgres-$timestamp.dump.age"
temporary="$(mktemp "$MEDFLOW_BACKUP_DIR/.medflow-backup.XXXXXX")"
trap 'rm -f "$temporary"' EXIT

pg_dump --no-password --format=custom --no-owner --no-acl --compress=6 \
  --dbname="service=$MEDFLOW_BACKUP_PGSERVICE" |
  age --encrypt --recipient "$MEDFLOW_BACKUP_AGE_RECIPIENT" --output "$temporary"
test -s "$temporary"
final_path="$MEDFLOW_BACKUP_DIR/$filename"
mv "$temporary" "$final_path"
(
  cd "$MEDFLOW_BACKUP_DIR"
  sha256sum "$filename" > "$filename.sha256.tmp"
  mv "$filename.sha256.tmp" "$filename.sha256"
)
release_id="${MEDFLOW_RELEASE_ID:-unknown}"
cat > "$MEDFLOW_BACKUP_DIR/$filename.manifest" <<EOF
schema_version=medflow.postgres-backup.v1
created_at=$timestamp
database_service=$MEDFLOW_BACKUP_PGSERVICE
release_id=$release_id
artifact=$filename
scope=postgresql-only
encryption=age
EOF
chmod 600 "$final_path" "$final_path.sha256" "$final_path.manifest"
echo "Encrypted PostgreSQL backup created: $final_path"
echo "Scope excludes filesystem media objects and institution-controlled KMS/HSM keys."
