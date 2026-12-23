#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"
if [ -n "$(git status --porcelain)" ]; then
  echo "Release builds require a clean Git working tree." >&2
  exit 1
fi
release_id="$(git rev-parse HEAD)"
[[ "$release_id" =~ ^[a-f0-9]{40}$ ]] || { echo "Could not resolve a full Git commit SHA." >&2; exit 1; }
platform="${MEDFLOW_BUILD_PLATFORM:-linux/amd64}"
output_directory="${MEDFLOW_RELEASE_OUTPUT_DIR:-$root/artifacts/releases}"
mkdir -p "$output_directory"
image="medflow:$release_id"
docker build --pull --platform "$platform" \
  --label "org.opencontainers.image.source=https://github.com/angelitous/Med_flow" \
  --label "org.opencontainers.image.revision=$release_id" --tag "$image" .
docker save "$image" --output "$output_directory/medflow-$release_id.tar"
npm sbom --omit=dev --sbom-format cyclonedx > "$output_directory/medflow-$release_id.npm-sbom.cdx.json"
(
  cd "$output_directory"
  sha256sum "medflow-$release_id.tar" > "medflow-$release_id.tar.sha256"
  sha256sum "medflow-$release_id.npm-sbom.cdx.json" > "medflow-$release_id.npm-sbom.cdx.json.sha256"
)
printf 'release_id=%s\nimage=%s\nplatform=%s\n' "$release_id" "$image" "$platform" \
  > "$output_directory/medflow-$release_id.release-manifest.txt"
chmod 600 "$output_directory/medflow-$release_id.release-manifest.txt"
echo "Release image and npm dependency SBOM created for $release_id."
echo "SBOM excludes base-image OS packages; sign the release through the institution's approved signing system before production."
