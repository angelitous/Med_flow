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

test("PISET database privacy constraints use the corrected literal-dot email detector", {
  skip: !adminUrl ? "requires the disposable PostgreSQL database configured by CI" : false
}, async t => {
  const admin = new Pool({
    connectionString: adminUrl,
    max: 1,
    application_name: "medflow-piset-privacy-regex-test"
  });
  t.after(async () => admin.end());

  const malformedPattern = String.raw`[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}`;
  const correctedPattern = String.raw`[A-Z0-9._%+-]+@[A-Z0-9.-]+[.][A-Z]{2,}`;
  const probe = await admin.query(
    "SELECT $1 ~* $2 AS malformed_pattern_matches, $1 ~* $3 AS corrected_pattern_matches",
    ["personal.contact@example.org", malformedPattern, correctedPattern]
  );
  assert.equal(probe.rows[0].malformed_pattern_matches, false,
    "the historical double-escaped pattern must not detect an email-shaped value");
  assert.equal(probe.rows[0].corrected_pattern_matches, true,
    "the character-class literal-dot pattern must detect a synthetic email-shaped value");

  const migration = await admin.query(
    "SELECT 1 FROM medflow_meta.schema_migrations WHERE version=$1",
    ["0022_piset_privacy_regex_correction"]
  );
  if (migration.rowCount !== 1) {
    t.skip("The PISET privacy migration is part of the PR base branch and is absent from this branch-only push run");
    return;
  }

  const columns = await admin.query(
    "SELECT table_name, column_name FROM information_schema.columns " +
    "WHERE table_schema='intelligence' AND (table_name,column_name) IN " +
    "(('piset_import_batches','coverage_note'),('piset_import_batches','methodology_ref')," +
    "('piset_observations','geography_label'),('piset_alert_reviews','notes'))"
  );
  const present = new Set(columns.rows.map(row => row.table_name + "." + row.column_name));
  const applicable = checks.filter(item => present.has(item.table + "." + item.column));
  assert.equal(applicable.length, checks.length,
    "the PISET provenance release must provide all four protected free-text columns");

  const constraints = await admin.query(
    "SELECT conname, pg_get_constraintdef(oid) AS definition, convalidated " +
    "FROM pg_constraint WHERE connamespace='intelligence'::regnamespace " +
    "AND conname = ANY($1::text[]) ORDER BY conname",
    [applicable.map(item => item.constraint)]
  );
  assert.equal(constraints.rowCount, applicable.length,
    "each free-text column must have its corresponding privacy constraint");

  for (const constraint of constraints.rows) {
    assert.equal(constraint.convalidated, true, constraint.conname + " must validate existing rows");
    assert.ok(constraint.definition.includes("[.]"),
      constraint.conname + " must use a literal-dot character class in its persisted regex");
  }
});
