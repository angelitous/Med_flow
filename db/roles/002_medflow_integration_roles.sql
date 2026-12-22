-- Run as a database administrator before applying migration 0004.
-- Each role is NOLOGIN; create a distinct runtime login that inherits only its required role.
DO $$
DECLARE
  role_name text;
  existing_role record;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['medflow_relay', 'medflow_consumer'] LOOP
    SELECT rolsuper, rolbypassrls, rolcanlogin
      INTO existing_role
      FROM pg_roles
     WHERE rolname = role_name;

    IF NOT FOUND THEN
      EXECUTE format(
        'CREATE ROLE %I NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS INHERIT',
        role_name
      );
    ELSIF existing_role.rolsuper OR existing_role.rolbypassrls OR existing_role.rolcanlogin THEN
      RAISE EXCEPTION 'Existing role % has unsafe attributes; reconcile it manually', role_name;
    END IF;
  END LOOP;
END
$$;
