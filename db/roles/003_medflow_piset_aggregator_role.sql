-- Run as a database administrator before applying migration 0023.
-- This non-login role is the narrowly scoped owner of the aggregate-only capacity function.
DO $$
DECLARE existing_role record;
BEGIN
  SELECT rolsuper, rolbypassrls, rolcanlogin
    INTO existing_role
    FROM pg_roles
   WHERE rolname = 'medflow_piset_aggregator';

  IF NOT FOUND THEN
    EXECUTE 'CREATE ROLE medflow_piset_aggregator
      NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS INHERIT';
  ELSIF existing_role.rolsuper OR existing_role.rolbypassrls OR existing_role.rolcanlogin THEN
    RAISE EXCEPTION 'Existing medflow_piset_aggregator role has unsafe attributes; reconcile it manually';
  END IF;

  IF pg_has_role('medflow_app','medflow_piset_aggregator','MEMBER') THEN
    RAISE EXCEPTION 'medflow_app must not be a member of medflow_piset_aggregator';
  END IF;
END
$$;
