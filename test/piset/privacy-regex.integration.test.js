import test from "node:test";
import assert from "node:assert/strict";
import { Pool } from "pg";

const adminUrl = process.env.MEDFLOW_TEST_ADMIN_DATABASE_URL;
const constraintNames = [
  "piset_batch_metadata_no_identifiers_check",
  "piset_batch_methodology_no_identifiers_check",
  "piset_observations_geography_label_no_identifiers_check",
  "piset_alert_review_notes_no_identifiers_check"
];

test("PISET database privacy constraints store a literal-dot email pattern", {
  skip: !adminUrl ? "requires the disposable PostgreSQL database configured by CI" : false
}, async t => {
  const admin = new Pool({
    connectionString: adminUrl,
    max: 1,
    application_name: "medflow-piset-privacy-regex-test"
  });
  t.after(async () => admin.end());

  const constraints = await admin.query(
    "SELECT conname, pg_get_constraintdef(oid) AS definition, convalidated " +
    "FROM pg_constraint WHERE conname = ANY($1::text[]) ORDER BY conname",
    [constraintNames]
  );
  assert.equal(constraints.rowCount, constraintNames.length,
    "all PISET free-text privacy constraints must be present after migrations");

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
