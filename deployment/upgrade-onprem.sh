#!/usr/bin/env bash
set -Eeuo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"
env_file="${MEDFLOW_ENV_FILE:-$root/deployment/onprem.env}"
compose_file="$root/deployment/compose.onprem.yaml"
: "${MEDFLOW_RELEASE_ID:?Set MEDFLOW_RELEASE_ID to the full release commit SHA}"
: "${MEDFLOW_UPGRADE_BACKUP_FILE:?Set MEDFLOW_UPGRADE_BACKUP_FILE to the encrypted PostgreSQL backup}"
: "${MEDFLOW_RESTORE_DRILL_REPORT:?Set MEDFLOW_RESTORE_DRILL_REPORT to the successful restore report for this backup}"
[[ "$MEDFLOW_RELEASE_ID" =~ ^[a-f0-9]{40}$ ]] || { echo "MEDFLOW_RELEASE_ID must be a full Git SHA" >&2; exit 1; }
test -f "$MEDFLOW_UPGRADE_BACKUP_FILE" && test -f "$MEDFLOW_UPGRADE_BACKUP_FILE.sha256"
test -f "$MEDFLOW_RESTORE_DRILL_REPORT"
(
  cd "$(dirname "$MEDFLOW_UPGRADE_BACKUP_FILE")"
  sha256sum --check "$(basename "$MEDFLOW_UPGRADE_BACKUP_FILE").sha256"
)
backup_sha256="$(sha256sum "$MEDFLOW_UPGRADE_BACKUP_FILE" | awk '{print $1}')"
node --input-type=module - "$MEDFLOW_RESTORE_DRILL_REPORT" "$backup_sha256" <<'NODE'
import { readFile } from "node:fs/promises";
const [path, expectedSha] = process.argv.slice(2);
const report = JSON.parse(await readFile(path, "utf8"));
if (
  report.schema_version !== "medflow.restore-drill-report.v1" ||
  report.status !== "passed" ||
  report.backup_sha256 !== expectedSha ||
  typeof report.completed_at !== "string" ||
  !report.target_database?.endsWith("_restore_drill") ||
  report.forced_rls_tables_verified !== 4
) {
  throw new Error("A successful PostgreSQL restore drill for this exact backup is required before upgrade");
}
NODE
test -f "$env_file" || { echo "Environment file not found: $env_file" >&2; exit 1; }
docker image inspect "medflow:$MEDFLOW_RELEASE_ID" >/dev/null
compose=(docker compose --env-file "$env_file" --project-directory "$root" -f "$compose_file")
"${compose[@]}" config --quiet
"${compose[@]}" --profile maintenance run --rm medflow-migrate
"${compose[@]}" up -d --no-deps medflow
container_id="$("${compose[@]}" ps -q medflow)"
test -n "$container_id"
healthy=false
for attempt in $(seq 1 45); do
  state="$(docker inspect --format '{{.State.Health.Status}}' "$container_id" 2>/dev/null || true)"
  if [ "$state" = "healthy" ]; then healthy=true; break; fi
  if [ "$state" = "unhealthy" ]; then break; fi
  sleep 2
done
if [ "$healthy" != true ]; then
  echo "New MEDFLOW container did not become healthy. SQL migrations are forward-only; binary rollback may not be safe." >&2
  exit 1
fi
"${compose[@]}" --profile maintenance run --rm medflow-preflight
echo "MEDFLOW release $MEDFLOW_RELEASE_ID is healthy and technical preflight passed."
echo "Retain the pre-upgrade backup, restore report and previous image until institutional acceptance."
