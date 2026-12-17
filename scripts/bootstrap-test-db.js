import { Pool } from "pg";

const connectionString = process.env.MEDFLOW_TEST_ADMIN_DATABASE_URL;
if (!connectionString) {
  throw new Error("MEDFLOW_TEST_ADMIN_DATABASE_URL is required for disposable integration-test database setup");
}

const pool = new Pool({ connectionString, max: 1, application_name: "medflow-test-bootstrap" });
try {
  await pool.query(
    "DO $$ BEGIN " +
    "IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'medflow_app') THEN " +
    "EXECUTE 'CREATE ROLE medflow_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS INHERIT'; " +
    "ELSIF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'medflow_app' " +
    "AND (rolsuper OR rolbypassrls OR rolcanlogin)) THEN " +
    "RAISE EXCEPTION 'medflow_app has unsafe role attributes'; END IF; " +
    "IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'medflow_runtime') THEN " +
    "EXECUTE 'CREATE ROLE medflow_runtime LOGIN PASSWORD ''medflow_test_password'' " +
    "NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS INHERIT'; " +
    "ELSIF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'medflow_runtime' " +
    "AND (rolsuper OR rolbypassrls)) THEN " +
    "RAISE EXCEPTION 'medflow_runtime has unsafe role attributes'; END IF; END $$"
  );
  await pool.query("GRANT medflow_app TO medflow_runtime");
  const check = await pool.query(
    "SELECT rolsuper, rolbypassrls, rolcanlogin FROM pg_roles WHERE rolname = 'medflow_runtime'"
  );
  if (
    check.rowCount !== 1 ||
    check.rows[0].rolsuper !== false ||
    check.rows[0].rolbypassrls !== false ||
    check.rows[0].rolcanlogin !== true
  ) throw new Error("Test runtime role is privileged or cannot log in; refusing to run RLS integration tests");

  process.stdout.write("Disposable PostgreSQL runtime role created and privilege-checked.\n");
} finally {
  await pool.end();
}
