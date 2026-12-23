#!/usr/bin/env bash
set -Eeuo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
env_file="${MEDFLOW_ENV_FILE:-$root/deployment/onprem.env}"
compose_file="$root/deployment/compose.onprem.yaml"
: "${PREVIOUS_RELEASE_ID:?Set PREVIOUS_RELEASE_ID to the previous full release commit SHA}"
[[ "$PREVIOUS_RELEASE_ID" =~ ^[a-f0-9]{40}$ ]] || { echo "PREVIOUS_RELEASE_ID must be a full Git SHA" >&2; exit 1; }
test -f "$env_file"
docker image inspect "medflow:$PREVIOUS_RELEASE_ID" >/dev/null
compose=(docker compose --env-file "$env_file" --project-directory "$root" -f "$compose_file")
"${compose[@]}" config --quiet
MEDFLOW_RELEASE_ID="$PREVIOUS_RELEASE_ID" "${compose[@]}" up -d --no-deps medflow
container_id="$(MEDFLOW_RELEASE_ID="$PREVIOUS_RELEASE_ID" "${compose[@]}" ps -q medflow)"
test -n "$container_id"
healthy=false
for attempt in $(seq 1 45); do
  state="$(docker inspect --format '{{.State.Health.Status}}' "$container_id" 2>/dev/null || true)"
  if [ "$state" = "healthy" ]; then healthy=true; break; fi
  if [ "$state" = "unhealthy" ]; then break; fi
  sleep 2
done
if [ "$healthy" != true ]; then
  echo "Previous binary did not become healthy. Database state was not changed by this rollback script." >&2
  exit 1
fi
echo "Application binary rolled back to $PREVIOUS_RELEASE_ID."
echo "No SQL down-migrations were run. Restore the pre-upgrade backup to an isolated database and arrange an approved cutover if schema compatibility is not established."
