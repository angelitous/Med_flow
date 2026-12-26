import test from "node:test";
import assert from "node:assert/strict";
import { runCriticalCarePostgresStaging, parseCsvText } from "../../scripts/validate-critical-care-postgres-staging.js";

test("CSV parser handles quoted commas, escaped quotes, embedded newlines and empty SQL-null fields", () => {
  assert.deepEqual(parseCsvText('a,b,c\r\n1,"value, with comma","say ""hi"""\r\n2,"line one\nline two",\r\n'), [
    ["a", "b", "c"],
    ["1", "value, with comma", 'say "hi"'],
    ["2", "line one\nline two", ""]
  ]);
});

test("synthetic critical-care packages import under pinned PostgreSQL DDL in rollback-only schemas", {
  skip: !process.env.MEDFLOW_TEST_ADMIN_DATABASE_URL
}, async () => {
  const report = await runCriticalCarePostgresStaging({
    connectionString: process.env.MEDFLOW_TEST_ADMIN_DATABASE_URL,
    patients: 20
  });
  assert.equal(report.classification, "SYNTHETIC_ONLY");
  assert.equal(report.noClinicalCoreWrite, true);
  assert.equal(report.noRestrictedRows, true);
  assert.equal(report.rollbackVerified, true);
  assert.equal(report.schemaInventory.reduce((sum, row) => sum + row.tables, 0), 68);
  assert.equal(report.importedTableFiles, 66);
  assert.ok(report.importedRows > 0);
});
