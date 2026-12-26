#!/bin/sh
set -eu

if [ "${#MEDFLOW_SYNTHETIC_DEMO_PASSWORD}" -lt 32 ]; then
  echo "MEDFLOW_SYNTHETIC_DEMO_PASSWORD must contain at least 32 characters." >&2
  exit 1
fi
case "$MEDFLOW_SYNTHETIC_DEMO_PASSWORD" in
  *[!a-f0-9]*) echo "Use a lowercase hexadecimal synthetic runtime password." >&2; exit 1 ;;
esac
case "$POSTGRES_PASSWORD" in
  *[!a-f0-9]*) echo "Use a lowercase hexadecimal admin password." >&2; exit 1 ;;
esac

psql --set=ON_ERROR_STOP=1 --set=runtime_password="$MEDFLOW_SYNTHETIC_DEMO_PASSWORD" \
  --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'SQL'
CREATE ROLE medflow_synthetic_demo_owner
  NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE ROLE medflow_synthetic_demo_runtime
  LOGIN PASSWORD :'runtime_password'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
GRANT CREATE ON DATABASE medflow_synthetic_demo TO medflow_synthetic_demo_owner;
GRANT CONNECT ON DATABASE medflow_synthetic_demo TO medflow_synthetic_demo_runtime;
SQL
