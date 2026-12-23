#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
: "${MEDFLOW_RESTORE_BACKUP_FILE:?MEDFLOW_RESTORE_BACKUP_FILE is required}"
: "${MEDFLOW_BACKUP_AGE_IDENTITY_FILE:?MEDFLOW_BACKUP_AGE_IDENTITY_FILE is required}"
: "${MEDFLOW_RESTORE_TARGET_PGSERVICE:?MEDFLOW_RESTORE_TARGET_PGSERVICE is required}"
: "${PGSERVICEFILE:?PGSERVICEFILE must point to a protected pg_service.conf}"
: "${PGPASSFILE:?PGPASSFILE must point to a protected .pgpass file}"
: "${MEDFLOW_RESTORE_DRILL_REPORT:?MEDFLOW_RESTORE_DRILL_REPORT must be an absolute report path}"
for command in age pg_restore psql sha256sum node stat; do
  command -v "$command" >/dev/null 2>&1 || { echo "Required command unavailable: $command" >&2; exit 1; }
done
case "$MEDFLOW_RESTORE_BACKUP_FILE" in /*) ;; *) echo "Backup path must be absolute" >&2; exit 1 ;; esac
case "$MEDFLOW_BACKUP_AGE_IDENTITY_FILE" in /*) ;; *) echo "Age identity path must be absolute" >&2; exit 1 ;; esac
case "$MEDFLOW_RESTORE_DRILL_REPORT" in /*) ;; *) echo "Restore report path must be absolute" >&2; exit 1 ;; esac
case "$PGSERVICEFILE" in /*) ;; *) echo "PGSERVICEFILE must be absolute" >&2; exit 1 ;; esac
case "$PGPASSFILE" in /*) ;; *) echo "PGPASSFILE must be absolute" >&2; exit 1 ;; esac
[[ "$MEDFLOW_RESTORE_TARGET_PGSERVICE" =~ ^[A-Za-z0-9_.-]{1,63}$ ]] || {
  echo "MEDFLOW_RESTORE_TARGET_PGSERVICE contains unsupported characters" >&2
  exit 1
}
test -f "$MEDFLOW_RESTORE_BACKUP_FILE" && test ! -L "$MEDFLOW_RESTORE_BACKUP_FILE"
test -s "$MEDFLOW_RESTORE_BACKUP_FILE"
test -f "$MEDFLOW_RESTORE_BACKUP_FILE.sha256" && test ! -L "$MEDFLOW_RESTORE_BACKUP_FILE.sha256"
test -f "$MEDFLOW_RESTORE_BACKUP_FILE.manifest" && test ! -L "$MEDFLOW_RESTORE_BACKUP_FILE.manifest"
test -f "$MEDFLOW_BACKUP_AGE_IDENTITY_FILE" && test ! -L "$MEDFLOW_BACKUP_AGE_IDENTITY_FILE"
test -s "$MEDFLOW_BACKUP_AGE_IDENTITY_FILE"
test -f "$PGSERVICEFILE" && test ! -L "$PGSERVICEFILE"
test -f "$PGPASSFILE" && test ! -L "$PGPASSFILE"
identity_owner="$(stat -c '%u' "$MEDFLOW_BACKUP_AGE_IDENTITY_FILE")"
identity_mode="$(stat -c '%a' "$MEDFLOW_BACKUP_AGE_IDENTITY_FILE")"
if [ "$identity_owner" != "$(id -u)" ] || (( (8#$identity_mode & 077) != 0 )); then
  echo "Age identity must be owned by the restore process user and inaccessible to group/other" >&2
  exit 1
fi

backup_directory="$(dirname "$MEDFLOW_RESTORE_BACKUP_FILE")"
backup_name="$(basename "$MEDFLOW_RESTORE_BACKUP_FILE")"
[[ "$backup_name" =~ ^medflow-postgres-[0-9T.Z]+\.dump\.age$ ]] || {
  echo "Backup filename does not match the MEDFLOW backup artifact contract" >&2
  exit 1
}
(cd "$backup_directory" && sha256sum --check "$backup_name.sha256")
backup_sha256="$(sha256sum "$MEDFLOW_RESTORE_BACKUP_FILE" | awk '{print $1}')"
node --input-type=module - "$MEDFLOW_RESTORE_BACKUP_FILE.manifest" "$backup_name" "$backup_sha256" <<'NODE'
import { readFile } from "node:fs/promises";
const [manifestPath, expectedArtifact, expectedSha256] = process.argv.slice(2);
const text = await readFile(manifestPath, "utf8");
const manifest = Object.fromEntries(text.split(/\r?\n/).filter(Boolean).map(line => {
  const separator = line.indexOf("=");
  if (separator < 1) throw new Error("Backup manifest contains a malformed line");
  return [line.slice(0, separator), line.slice(separator + 1)];
}));
const expectedKeys = [
  "schema_version", "created_at", "database_service", "release_id",
  "artifact", "scope", "encryption", "sha256"
];
if (
  Object.keys(manifest).length !== expectedKeys.length ||
  expectedKeys.some(key => !Object.hasOwn(manifest, key)) ||
  manifest.schema_version !== "medflow.postgres-backup.v1" ||
  manifest.artifact !== expectedArtifact ||
  manifest.scope !== "postgresql-only" ||
  manifest.encryption !== "age" ||
  manifest.sha256 !== expectedSha256 ||
  !/^\\d{8}T\\d{6}\\.\\d{9}Z$/.test(manifest.created_at) ||
  !/^[A-Za-z0-9_.-]{1,63}$/.test(manifest.database_service) ||
  !(manifest.release_id === "unknown" || /^[a-f0-9]{40}$/.test(manifest.release_id))
) {
  throw new Error("Backup manifest does not match the MEDFLOW PostgreSQL backup artifact");
}
NODE

report_directory="$(dirname "$MEDFLOW_RESTORE_DRILL_REPORT")"
mkdir -p -- "$report_directory"
if [ -L "$report_directory" ] || [ ! -d "$report_directory" ]; then
  echo "Restore report directory must be a real directory, not a symbolic link" >&2
  exit 1
fi
if [ -e "$MEDFLOW_RESTORE_DRILL_REPORT" ] || [ -L "$MEDFLOW_RESTORE_DRILL_REPORT" ]; then
  echo "Restore drill report already exists; refusing to overwrite it" >&2
  exit 1
fi
report_owner="$(stat -c '%u' "$report_directory")"
if [ "$report_owner" != "$(id -u)" ]; then
  echo "Restore report directory must be owned by the restore process user" >&2
  exit 1
fi
chmod 700 "$report_directory"

target_database="$(psql --no-psqlrc --no-password --tuples-only --no-align \
  --dbname="service=$MEDFLOW_RESTORE_TARGET_PGSERVICE" --command="SELECT current_database()")"
case "$target_database" in *_restore_drill) ;; *) echo "Target DB must end in _restore_drill; refusing to touch another database" >&2; exit 1 ;; esac
existing_objects="$(psql --no-psqlrc --no-password --tuples-only --no-align \
  --dbname="service=$MEDFLOW_RESTORE_TARGET_PGSERVICE" \
  --command="SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN ('r','p','v','m','S','f') AND n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%'")"
if [ "$existing_objects" != "0" ]; then
  echo "Restore target is not empty; no objects were modified." >&2
  exit 1
fi
age --decrypt --identity "$MEDFLOW_BACKUP_AGE_IDENTITY_FILE" "$MEDFLOW_RESTORE_BACKUP_FILE" |
  pg_restore --exit-on-error --no-owner --no-acl --single-transaction --dbname="service=$MEDFLOW_RESTORE_TARGET_PGSERVICE"
migration_count="$(psql --no-psqlrc --no-password --tuples-only --no-align \
  --dbname="service=$MEDFLOW_RESTORE_TARGET_PGSERVICE" --command="SELECT count(*) FROM medflow_meta.schema_migrations" | tr -d '[:space:]')"
rls_table_count="$(psql --no-psqlrc --no-password --tuples-only --no-align \
  --dbname="service=$MEDFLOW_RESTORE_TARGET_PGSERVICE" \
  --command="SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE (n.nspname,c.relname) IN (('patient_administration','patients'),('organization','institution_profiles'),('organization','institution_profile_revisions'),('audit','access_events')) AND c.relrowsecurity AND c.relforcerowsecurity" | tr -d '[:space:]')"
if [ "$migration_count" -lt 1 ] || [ "$rls_table_count" -ne 4 ]; then
  echo "Restore drill failed required migration or forced-RLS verification." >&2
  exit 1
fi
node --input-type=module - "$MEDFLOW_RESTORE_DRILL_REPORT" "$backup_sha256" "$target_database" "$migration_count" "$rls_table_count" <<'NODE'
import { writeFile } from "node:fs/promises";
const [reportPath, backupSha256, targetDatabase, migrationCount, rlsTableCount] = process.argv.slice(2);
const report = {
  schema_version: "medflow.restore-drill-report.v1",
  status: "passed",
  completed_at: new Date().toISOString(),
  backup_sha256: backupSha256,
  target_database: targetDatabase,
  migration_count: Number(migrationCount),
  forced_rls_tables_verified: Number(rlsTableCount),
  scope: "postgresql-only"
};
await writeFile(reportPath, JSON.stringify(report, null, 2) + "\n", { mode: 0o600, flag: "wx" });
NODE
echo "PostgreSQL restore drill passed for isolated target: $target_database"
echo "This report does not attest media-object or KMS/HSM key restoration."
