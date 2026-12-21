import test from "node:test";
import assert from "node:assert/strict";
import { Pool } from "pg";

const adminUrl = process.env.MEDFLOW_TEST_ADMIN_DATABASE_URL;
const checks = [
  { schema:"intelligence", table:"piset_import_batches", column:"coverage_note", constraint:"piset_batch_metadata_no_identifiers_check" },
  { schema:"intelligence", table:"piset_import_batches", column:"methodology_ref", constraint:"piset_batch_methodology_no_identifiers_check" },
  { schema:"intelligence", table:"piset_observations", column:"geography_label", constraint:"piset_observations_geography_label_no_identifiers_check" },
  { schema:"intelligence", table:"piset_alert_reviews", column:"notes", constraint:"piset_alert_review_notes_no_identifiers_check" }
];

test("PISET database privacy constraints match the columns present and store literal-dot email patterns", {
  skip: !adminUrl ? "requires the disposable PostgreSQL database configured by CI" : false
}, async t => {
  const admin = new Pool({
    connectionString: adminUrl,
    max: 1,
    application_name: "medflow-piset-privacy-regex-test"
  });
  t.after(async () => admin.end());

  const columns = await admin.query(
    "SELECT table_schema, table_name, column_name " +
    "FROM information_schema.columns WHERE table_schema='intelligence' " +
    "AND (table_name,column_name) IN (('piset_import_batches','coverage_note')," +
    "('piset_import_batches','methodology_ref'),('piset_observations','geography_label')," +
    "('piset_alert_reviews','notes'))"
  );
  const present = new Set(columns.rows.map(row => row.table_name + "." + row.column_name));
  const applicable = checks.filter(item => present.has(item.table + "." + item.column));

  assert.ok(
    present.has("piset_observations.geography_label") &&
    present.has("piset_alert_reviews.notes"),
    "the baseline PISET migration must contain at least geography labels and review notes"
  );
  assert.ok(applicable.length >= 2, "at least the baseline PISET free-text fields must be guarded");

  const constraintNames = applicable.map(item => item.constraint);
  const constraints = await admin.query(
    "SELECT conname, pg_get_constraintdef(oid) AS definition, convalidated " +
    "FROM pg_constraint WHERE connamespace='intelligence'::regnamespace " +
    "AND conname = ANY($1::text[]) ORDER BY conname",
    [constraintNames]
  );
  assert.equal(constraints.rowCount, applicable.length,
    "each present PISET free-text column must have its corresponding privacy constraint");

  for (const constraint of constraints.rows) {
    assert.equal(constraint.convalidated, true, constraint.conname + " must validate existing rows");
    assert.ok(constraint.definition.includes("@"), constraint.conname + " must check email-shaped values");
    assert.ok(constraint.definition.includes("\\."),
      constraint.conname + " must use a literal-dot escape in its persisted regex");
  }

  const malformedPattern = String.raw`[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}`;
  const correctedPattern = String.raw`[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}`;
  const probe = await admin.query(
    "SELECT $1 ~* $2 AS malformed_pattern_matches, $1 ~* $3 AS corrected_pattern_matches",
    ["personal.contact@example.org", malformedPattern, correctedPattern]
  );
  assert.equal(probe.rows[0].malformed_pattern_matches, false,
    "the historical double-escaped pattern must not be treated as the valid email detector");
  assert.equal(probe.rows[0].corrected_pattern_matches, true,
    "the corrected pattern must recognize a synthetic email-shaped value");
});
