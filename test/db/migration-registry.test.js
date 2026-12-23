import test from "node:test";
import assert from "node:assert/strict";
import { inspectMigrationNames } from "../../scripts/check-migration-registry.js";

test("accepts valid migrations with unique prefixes", () => {
  const result = inspectMigrationNames([
    "0001_organization_identity.sql",
    "0002_patient_administration.sql",
    "README.md"
  ]);

  assert.equal(result.valid, true);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.migrations.map(item => item.prefix), [1, 2]);
});

test("rejects duplicate numeric prefixes even when descriptions differ", () => {
  const result = inspectMigrationNames([
    "0019_internal_resolution_case_registry.sql",
    "0019_clinical_documentation_runtime.sql"
  ]);

  assert.equal(result.valid, false);
  assert.match(result.errors.join("\n"), /Duplicate migration prefix 0019/);
});

test("rejects malformed SQL migration filenames", () => {
  const result = inspectMigrationNames([
    "19_missing_zero_padding.sql",
    "0020_Uppercase_Description.sql",
    "not-a-version.sql"
  ]);

  assert.equal(result.valid, false);
  assert.equal(result.errors.length, 3);
  assert.ok(result.errors.every(error => error.includes("Invalid migration filename")));
});

test("reserves prefix 0000", () => {
  const result = inspectMigrationNames(["0000_bootstrap.sql"]);

  assert.equal(result.valid, false);
  assert.match(result.errors.join("\n"), /0000 is reserved/);
});

test("allows gaps so released migration numbers are never renumbered just to be contiguous", () => {
  const result = inspectMigrationNames([
    "0001_organization_identity.sql",
    "0003_durable_outbox_inbox.sql"
  ]);

  assert.equal(result.valid, true);
  assert.deepEqual(result.migrations.map(item => item.prefix), [1, 3]);
});

test("orders migrations by numeric prefix rather than locale sorting", () => {
  const result = inspectMigrationNames([
    "0010_workflow_runtime.sql",
    "0009_patient_identity.sql",
    "0002_patient_administration.sql"
  ]);

  assert.deepEqual(result.migrations.map(item => item.prefix), [2, 9, 10]);
});
