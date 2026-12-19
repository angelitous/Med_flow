-- Run as a database administrator before applying migration 0024.
-- This is a NOLOGIN, non-superuser, BYPASSRLS role with column-limited SELECT
-- grants supplied by migration 0024. It owns only the narrow SECURITY DEFINER
-- recipient-eligibility function; it is never granted to an application login.
DO $roles$
DECLARE
  existing_role record;
BEGIN
  SELECT rolsuper, rolbypassrls, rolcanlogin, rolcreatedb, rolcreaterole, rolinherit
    INTO existing_role
    FROM pg_roles
   WHERE rolname = 'medflow_resolution_target_checker';

  IF NOT FOUND THEN
    EXECUTE 'CREATE ROLE medflow_resolution_target_checker NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE BYPASSRLS NOINHERIT';
  ELSIF existing_role.rolsuper OR NOT existing_role.rolbypassrls
     OR existing_role.rolcanlogin OR existing_role.rolcreatedb
     OR existing_role.rolcreaterole OR existing_role.rolinherit THEN
    RAISE EXCEPTION 'Existing medflow_resolution_target_checker role has unsafe or insufficient attributes';
  END IF;
END;
$roles$;

CREATE SCHEMA IF NOT EXISTS identity_private;
ALTER SCHEMA identity_private OWNER TO medflow_resolution_target_checker;
REVOKE ALL ON SCHEMA identity_private FROM PUBLIC;

-- Before running migration 0024, grant membership to the exact non-superuser
-- migration login so migration 0024 can SET LOCAL ROLE to this role while creating the recipient-check function:
--   GRANT medflow_resolution_target_checker TO medflow_migration_owner;
-- Replace medflow_migration_owner with the actual MEDFLOW_MIGRATION_DATABASE_URL role.
-- Do not grant this role to medflow_runtime or any other application login.
