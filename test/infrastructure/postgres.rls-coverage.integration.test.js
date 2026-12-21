import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";

const adminUrl = process.env.MEDFLOW_TEST_ADMIN_DATABASE_URL;

async function readRegistry() {
  return JSON.parse(await readFile(
    new URL("../../docs/architecture/rls-coverage.v1.json", import.meta.url), "utf8"
  ));
}

test("PostgreSQL catalog enforces registered RLS coverage on every table in protected schemas", {
  skip: !adminUrl ? "requires the disposable PostgreSQL admin URL configured by CI" : false
}, async t => {
  const registry = await readRegistry();
  const admin = new Pool({
    connectionString: adminUrl,
    max: 1,
    application_name: "medflow-rls-coverage-catalog-test"
  });
  t.after(async () => admin.end());

  const catalog = await admin.query(
    "SELECT n.nspname AS schema_name, c.relname AS table_name, " +
    "c.relrowsecurity AS rls_enabled, c.relforcerowsecurity AS rls_forced, " +
    "pg_get_userbyid(c.relowner) AS table_owner, COUNT(p.policyname)::integer AS policy_count " +
    "FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace " +
    "LEFT JOIN pg_policies p ON p.schemaname = n.nspname AND p.tablename = c.relname " +
    "WHERE c.relkind IN ('r','p') AND n.nspname = ANY($1::text[]) " +
    "GROUP BY n.nspname, c.relname, c.relrowsecurity, c.relforcerowsecurity, c.relowner " +
    "ORDER BY n.nspname, c.relname",
    [registry.protected_schemas]
  );

  const expected = new Map(registry.tables.map(item => [
    item.schema + "." + item.table, item
  ]));
  const actual = new Map(catalog.rows.map(row => [
    row.schema_name + "." + row.table_name, row
  ]));

  const missing = [...expected.keys()].filter(name => !actual.has(name));
  const unregistered = [...actual.keys()].filter(name => !expected.has(name));
  assert.deepEqual(missing, [], "registered RLS tables are missing from the migrated database");
  assert.deepEqual(unregistered, [], "new tables in protected schemas must be registered in the same change");

  for (const [name, row] of actual) {
    assert.equal(row.rls_enabled, registry.expected_security.row_level_security_enabled,
      name + " must have ENABLE ROW LEVEL SECURITY");
    assert.equal(row.rls_forced, registry.expected_security.row_level_security_forced,
      name + " must have FORCE ROW LEVEL SECURITY");
    assert.ok(row.policy_count >= registry.expected_security.minimum_policy_count,
      name + " must have at least one explicit row-security policy");
    assert.notEqual(row.table_owner, "medflow_app",
      name + " must not be owned by the runtime group role");
  }

  const roles = await admin.query(
    "SELECT rolname, rolsuper, rolbypassrls, rolcanlogin " +
    "FROM pg_roles WHERE rolname = ANY($1::text[]) ORDER BY rolname",
    [["medflow_app","medflow_relay","medflow_consumer"]]
  );
  const roleMap = new Map(roles.rows.map(role => [role.rolname, role]));
  for (const roleName of ["medflow_app","medflow_relay","medflow_consumer"]) {
    assert.ok(roleMap.has(roleName), "required restricted group role must exist: " + roleName);
    const role = roleMap.get(roleName);
    assert.equal(role.rolsuper, false, roleName + " must not be SUPERUSER");
    assert.equal(role.rolbypassrls, false, roleName + " must not have BYPASSRLS");
    assert.equal(role.rolcanlogin, false, roleName + " must be a NOLOGIN group role");
  }
});
