import { Pool } from "pg";

const connectionString = process.env.MEDFLOW_TEST_ADMIN_DATABASE_URL;
if (!connectionString) {
  throw new Error("MEDFLOW_TEST_ADMIN_DATABASE_URL is required for disposable integration-test database setup");
}

const pool = new Pool({ connectionString, max: 1, application_name: "medflow-test-bootstrap" });
try {
  await pool.query(
    "DO $$ DECLARE role_name text; existing_role record; BEGIN " +
    "FOREACH role_name IN ARRAY ARRAY['medflow_app', 'medflow_relay', 'medflow_consumer', 'medflow_piset_aggregator'] LOOP " +
    "SELECT rolsuper, rolbypassrls, rolcanlogin INTO existing_role FROM pg_roles WHERE rolname = role_name; " +
    "IF NOT FOUND THEN EXECUTE format('CREATE ROLE %I NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS INHERIT', role_name); " +
    "ELSIF existing_role.rolsuper OR existing_role.rolbypassrls OR existing_role.rolcanlogin THEN " +
    "RAISE EXCEPTION 'MEDFLOW service role % has unsafe attributes', role_name; END IF; END LOOP; " +
    "IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'medflow_runtime') THEN " +
    "EXECUTE 'CREATE ROLE medflow_runtime LOGIN PASSWORD ''medflow_test_password'' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS INHERIT'; END IF; " +
    "IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'medflow_relay_runtime') THEN " +
    "EXECUTE 'CREATE ROLE medflow_relay_runtime LOGIN PASSWORD ''medflow_relay_test_password'' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS INHERIT'; END IF; " +
    "IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'medflow_consumer_runtime') THEN " +
    "EXECUTE 'CREATE ROLE medflow_consumer_runtime LOGIN PASSWORD ''medflow_consumer_test_password'' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS INHERIT'; END IF; " +
    "IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('medflow_runtime', 'medflow_relay_runtime', 'medflow_consumer_runtime') " +
    "AND (rolsuper OR rolbypassrls OR NOT rolcanlogin)) THEN " +
    "RAISE EXCEPTION 'One or more MEDFLOW runtime logins have unsafe attributes'; END IF; END $$"
  );

  await pool.query("GRANT medflow_app TO medflow_runtime");
  const appAggregatorMembership=await pool.query("SELECT pg_has_role('medflow_app','medflow_piset_aggregator','MEMBER') AS is_member");
  if(appAggregatorMembership.rows[0].is_member)throw new Error("medflow_app must not inherit medflow_piset_aggregator");
  await pool.query("GRANT medflow_relay TO medflow_relay_runtime");
  await pool.query("GRANT medflow_consumer TO medflow_consumer_runtime");

  const checks = await pool.query(
    "SELECT rolname, rolsuper, rolbypassrls, rolcanlogin FROM pg_roles " +
    "WHERE rolname IN ('medflow_runtime', 'medflow_relay_runtime', 'medflow_consumer_runtime')"
  );
  const byName = new Map(checks.rows.map(row => [row.rolname, row]));
  for (const roleName of ["medflow_runtime", "medflow_relay_runtime", "medflow_consumer_runtime"]) {
    const role = byName.get(roleName);
    if (!role || role.rolsuper !== false || role.rolbypassrls !== false || role.rolcanlogin !== true) {
      throw new Error("Test runtime role " + roleName + " is privileged or cannot log in; refusing to run integration tests");
    }
  }

  await pool.query(
    "DO $$ BEGIN " +
    "IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='medflow_synthetic_demo_owner') THEN CREATE ROLE medflow_synthetic_demo_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS; END IF; " +
    "IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='medflow_synthetic_demo_runtime') THEN CREATE ROLE medflow_synthetic_demo_runtime LOGIN PASSWORD 'medflow_synthetic_demo_password' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS; END IF; " +
    "END $$"
  );
  await pool.query("GRANT CREATE ON DATABASE medflow TO medflow_synthetic_demo_owner");
  const syntheticRole = await pool.query("SELECT rolsuper,rolbypassrls,rolcanlogin FROM pg_roles WHERE rolname='medflow_synthetic_demo_runtime'");
  if (syntheticRole.rowCount !== 1 || syntheticRole.rows[0].rolsuper || syntheticRole.rows[0].rolbypassrls || !syntheticRole.rows[0].rolcanlogin) {
    throw new Error("Synthetic demo runtime role has unsafe attributes");
  }

  process.stdout.write("Disposable application, relay, consumer and PISET aggregate roles created and privilege-checked.\n");
} finally {
  await pool.end();
}
