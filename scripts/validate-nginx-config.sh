#!/usr/bin/env bash
set -Eeuo pipefail
command -v docker >/dev/null 2>&1 || { echo "Docker is required to validate the Nginx reference edge." >&2; exit 1; }
command -v openssl >/dev/null 2>&1 || { echo "OpenSSL is required to generate an ephemeral test certificate." >&2; exit 1; }
root="$(cd "$(dirname "$0")/.." && pwd)"
temporary="$(mktemp -d)"
trap 'rm -rf "$temporary"' EXIT
mkdir -p "$temporary/conf.d" "$temporary/certs"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 \
  -keyout "$temporary/certs/medflow-private-key.pem" \
  -out "$temporary/certs/medflow-fullchain.pem" \
  -subj "/CN=medflow.hospital.example" >/dev/null 2>&1
cp "$root/deployment/nginx/medflow-server.conf.example" "$temporary/conf.d/medflow.conf"
cat > "$temporary/nginx.conf" <<'NGINX'
events {}
http {
    include /etc/nginx/medflow-http-context.conf;
    include /etc/nginx/conf.d/*.conf;
}
NGINX
docker run --rm \
  --volume "$temporary/nginx.conf:/etc/nginx/nginx.conf:ro" \
  --volume "$root/deployment/nginx/medflow-http-context.conf.example:/etc/nginx/medflow-http-context.conf:ro" \
  --volume "$temporary/conf.d:/etc/nginx/conf.d:ro" \
  --volume "$temporary/certs:/etc/ssl/institution:ro" \
  nginx:stable-alpine nginx -t
