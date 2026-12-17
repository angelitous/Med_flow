-- Run as a database administrator before applying migrations.
-- The runtime role is intentionally NOLOGIN. Grant it to a separate LOGIN role.
DO $$
DECLARE
  existing_role record;
BEGIN
  SELECT rolsuper, rolbypassrls, rolcanlogin
    INTO existing_role
    FROM pg_roles
   WHERE rolname = 'medflow_app';

  IF NOT FOUND THEN
    EXECUTE 'CREATE ROLE medflow_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS INHERIT';
  ELSIF existing_role.rolsuper OR existing_role.rolbypassrls OR existing_role.rolcanlogin THEN
    RAISE EXCEPTION 'Existing medflow_app role has unsafe attributes; reconcile it manually';
  END IF;
END
$$;
