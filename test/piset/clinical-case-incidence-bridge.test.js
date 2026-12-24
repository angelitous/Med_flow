import test from "node:test";
import assert from "node:assert/strict";
import { buildAuthorizedClinicalCaseRateImportCommand, projectAuthorizedClinicalCaseRates } from "../../src/piset/clinical-case-incidence-bridge.js";
import { buildPopulationHealthSignals } from "../../src/piset/population-health-signals.js";

const asOf = "2026-12-23T12:00:00.000Z";
const policy = {
  version: "qro-case-rates-v1",
  approvedBy: "institutional-epidemiology-committee",
  approvedAt: "2026-12-01T00:00:00.000Z",
  purposeCode: "quality",
  minimumCellCount: 5,
  maxSourceAgeDays: 45
};

function aggregate(period, count, denominator = 100000, overrides = {}) {
  const [year, month] = period.split("-");
  const start = year + "-" + month + "-01";
  const end = new Date(Date.UTC(Number(year), Number(month), 0)).toISOString().slice(0, 10);
  return {
    source_code: "INSTITUTION_AGGREGATE",
    dataset_code: "disease_cases",
    source_version: "2026-12-v1",
    denominator_source_code: "INEGI_EIC",
    denominator_source_version: "INEGI-EIC-2025-v1",
    condition_code: "I10",
    geography_level: "municipality",
    geo_code: "QRO-001",
    geo_label: "Municipio de prueba",
    period_start: start,
    period_end: end,
    case_definition_ref: "condition-hypertension",
    case_definition_version: "2",
    case_definition_status: "approved",
    case_definition_approved_by: "institutional-epidemiology-committee",
    case_definition_approved_at: "2026-12-01T00:00:00.000Z",
    incident_case_count: count,
    population_denominator: denominator,
    authorization_purpose: "quality",
    authorization_status: "approved",
    authorization_ref: "auth-chain-qro-v1",
    authorization_expires_at: "2027-12-01T00:00:00.000Z",
    privacy_status: "approved",
    privacy_assessment_ref: "privacy-assessment-qro-v1",
    privacy_expires_at: "2027-06-01T00:00:00.000Z",
    reference_verdict: "confirmed_against_reference",
    reference_standard: "independent_expert_panel",
    source_quality_status: "validated",
    source_watermark_at: "2026-12-22T12:00:00.000Z",
    ...overrides
  };
}

test("projects authorized, adjudicated aggregate case counts into a per-100k incidence rate", () => {
  const result = projectAuthorizedClinicalCaseRates([aggregate("2026-11", 20, 50000)], { policy, asOf });
  assert.equal(result.acceptedCount, 1, JSON.stringify(result.rejected));
  assert.equal(result.rejectedCount, 0);
  assert.equal(result.suppressedCount, 0);
  assert.equal(result.observations[0].measure_code, "incidence_rate_per_100k");
  assert.equal(result.observations[0].unit_code, "cases_per_100k");
  assert.equal(result.observations[0].value, 40);
  assert.equal(result.observations[0].numerator_count, 20);
  assert.equal(result.observations[0].denominator_value, 50000);
  assert.equal(result.observations[0].case_definition_version, "2");
  assert.equal(result.observations[0].denominator_source_version, "INEGI-EIC-2025-v1");
  assert.equal(result.observations[0].dimension_code, "condition_code");
  assert.equal(result.observations[0].dimension_value, "I10");
  assert.equal(result.observations[0].evidence_policy_version, policy.version);
  assert.equal(result.observations[0].reference_verdict, "confirmed_against_reference");
  assert.equal(result.observations[0].evidence_policy_approved_by, policy.approvedBy);
  assert.equal(result.observations[0].evidence_policy_approved_at, policy.approvedAt);
  assert.equal(result.observations[0].authorization_ref, "auth-chain-qro-v1");
  assert.equal(result.observations[0].privacy_assessment_ref, "privacy-assessment-qro-v1");
  assert.equal("patient_id" in result.observations[0], false);
});

test("suppresses small cells before producing a rate or disclosing the numerator", () => {
  const result = projectAuthorizedClinicalCaseRates([aggregate("2026-11", 4)], { policy, asOf });
  assert.equal(result.acceptedCount, 0);
  assert.equal(result.suppressedCount, 1);
  assert.deepEqual(result.observations, []);
  assert.equal(JSON.stringify(result).includes('"numerator_count"'), false);
});

test("fails closed on a non-reference-confirmed case numerator", () => {
  const result = projectAuthorizedClinicalCaseRates([
    aggregate("2026-11", 20, 100000, { reference_verdict: "provisional" })
  ], { policy, asOf });
  assert.equal(result.acceptedCount, 0);
  assert.equal(result.rejectedCount, 1);
});

test("fails closed on unsupported reference standards, expired authorization and expired privacy", () => {
  const rows = [
    aggregate("2026-11", 20, 100000, { reference_standard: "administrative_coding_only" }),
    aggregate("2026-11", 21, 100000, { authorization_expires_at: "2026-12-22T00:00:00.000Z" }),
    aggregate("2026-11", 22, 100000, { privacy_expires_at: "2026-12-22T00:00:00.000Z" })
  ];
  const result = projectAuthorizedClinicalCaseRates(rows, { policy, asOf });
  assert.equal(result.acceptedCount, 0);
  assert.equal(result.rejectedCount, 3);
});

test("fails closed on stale data, unapproved case definitions and invalid denominators", () => {
  const rows = [
    aggregate("2026-11", 20, 100000, { source_watermark_at: "2026-08-01T00:00:00.000Z" }),
    aggregate("2026-11", 21, 100000, { case_definition_status: "draft" }),
    aggregate("2026-11", 22, 0)
  ];
  const result = projectAuthorizedClinicalCaseRates(rows, { policy, asOf });
  assert.equal(result.acceptedCount, 0);
  assert.equal(result.rejectedCount, 3);
});

test("rejects patient-level identifiers and non-allowlisted fields", () => {
  const row = aggregate("2026-11", 20);
  row.patient_id = "patient-123";
  const result = projectAuthorizedClinicalCaseRates([row], { policy, asOf });
  assert.equal(result.acceptedCount, 0);
  assert.equal(result.rejectedCount, 1);
});

test("requires an approved policy and purpose-specific authorization", () => {
  assert.throws(() => projectAuthorizedClinicalCaseRates([], { policy: { ...policy, purposeCode: "treatment" }, asOf }), /quality or research/);
  assert.throws(() => projectAuthorizedClinicalCaseRates([], { policy: { ...policy, approvedAt: "2027-01-01T00:00:00.000Z" }, asOf }), /approvedAt/);
  const result = projectAuthorizedClinicalCaseRates([
    aggregate("2026-11", 20, 100000, { authorization_purpose: "research" })
  ], { policy, asOf });
  assert.equal(result.rejectedCount, 1);
});

function rateRow(period, numerator, denominator = 100000, overrides = {}) {
  const source = aggregate(period, numerator, denominator, overrides);
  return {
    source_code: source.source_code,
    dataset_code: source.dataset_code,
    source_version: source.source_version,
    denominator_source_code: source.denominator_source_code,
    denominator_source_version: "INEGI-EIC-2025-v1",
    evidence_policy_version: "qro-case-rates-v1",
    geography_level: source.geography_level,
    geo_code: source.geo_code,
    geo_label: source.geo_label,
    measure_code: "incidence_rate_per_100k",
    period_start: source.period_start,
    period_end: source.period_end,
    value: Number(((numerator / denominator) * 100000).toFixed(6)),
    numerator_count: numerator,
    denominator_value: denominator,
    case_definition_ref: source.case_definition_ref,
    case_definition_version: source.case_definition_version,
    unit_code: "cases_per_100k",
    ...overrides
  };
}

test("temporal anomaly screen supports incidence rates and retains denominator provenance", () => {
  const baseline = [10, 11, 9, 10, 12, 9, 11, 10]
    .map((count, index) => rateRow("2025-" + String(index + 1).padStart(2, "0"), count));
  const [signal] = buildPopulationHealthSignals([...baseline, rateRow("2025-09", 35)]);
  assert.equal(signal.alert_code, "POP_TEMPORAL_INCIDENCE_RATE_ANOMALY_CANDIDATE");
  assert.equal(signal.measure_code, "incidence_rate_per_100k");
  assert.equal(signal.evidence.current_rate_per_100k, 35);
  assert.equal(signal.evidence.numerator_count, 35);
  assert.equal(signal.evidence.denominator_value, 100000);
  assert.equal(signal.evidence.denominator_source_code, "INEGI_EIC");
  assert.equal(signal.evidence.case_definition_version, "2");
  assert.equal(signal.evidence.evidence_policy_version, "qro-case-rates-v1");
});

test("incidence rate series are not pooled across denominator or case-definition versions", () => {
  const baseline = [10, 11, 9, 10, 12, 9, 11, 10]
    .map((count, index) => rateRow("2025-" + String(index + 1).padStart(2, "0"), count));
  const wrongDenominator = [...baseline, rateRow("2025-09", 35, 100000, { denominator_source_code: "CONAPO" })];
  assert.deepEqual(buildPopulationHealthSignals(wrongDenominator), []);
  const wrongDefinitionVersion = [...baseline, rateRow("2025-09", 35, 100000, { case_definition_version: "3" })];
  assert.deepEqual(buildPopulationHealthSignals(wrongDefinitionVersion), []);
  const wrongPolicyVersion = [...baseline, rateRow("2025-09", 35, 100000, { evidence_policy_version: "qro-case-rates-v2" })];
  assert.deepEqual(buildPopulationHealthSignals(wrongPolicyVersion), []);
});

test("rate inputs fail closed when numerator, denominator or rate disagree", () => {
  const invalid = [
    rateRow("2025-01", 20, 100000, { numerator_count: 4 }),
    rateRow("2025-02", 20, 0),
    rateRow("2025-03", 20, 100000, { value: 99 })
  ];
  assert.deepEqual(buildPopulationHealthSignals(invalid), []);
});


const sourceMetadata = {
  source_version: "2026-12-v1",
  published_at: "2026-12-22T00:00:00.000Z",
  extracted_at: "2026-12-23T12:00:00.000Z",
  license_code: "INSTITUTIONAL_AUTHORIZED",
  methodology_ref: "SESEQ-AGGREGATE:reference-confirmed-v1",
  coverage_note: "Municipal aggregate with approved denominator and reference adjudication."
};

test("builds a canonical PISET import command from a homogeneous authorized rate projection", () => {
  const built = buildAuthorizedClinicalCaseRateImportCommand(
    [aggregate("2026-11", 20, 50000)],
    { policy, asOf, sourceMetadata }
  );
  assert.equal(built.projection.acceptedCount, 1);
  assert.equal(built.command.source_code, "INSTITUTION_AGGREGATE");
  assert.equal(built.command.dataset_code, "disease_cases");
  assert.equal(built.command.source_metadata.source_version, "2026-12-v1");
  assert.equal(built.command.period_start, "2026-11-01");
  assert.equal(built.command.period_end, "2026-11-30");
  assert.equal(built.command.rows[0].value, 40);
  assert.equal(built.command.rows[0].numerator_count, 20);
  assert.equal(built.command.rows[0].denominator_value, 50000);
  assert.equal(built.command.rows[0].reference_verdict, "confirmed_against_reference");
  assert.equal(built.command.rows[0].evidence_policy_approved_by, policy.approvedBy);
});

test("does not create a canonical import from mixed periods or rejected evidence", () => {
  assert.throws(() => buildAuthorizedClinicalCaseRateImportCommand(
    [aggregate("2026-10", 20), aggregate("2026-11", 21)],
    { policy, asOf, sourceMetadata }
  ), /one source\/version, geography level and reporting period/);

  assert.throws(() => buildAuthorizedClinicalCaseRateImportCommand(
    [aggregate("2026-11", 20, 50000, { reference_verdict: "provisional" })],
    { policy, asOf, sourceMetadata }
  ), error => error.code === "CLINICAL_CASE_RATE_SOURCE_REJECTED");
});

test("requires source metadata to match the numerator source version before PISET import", () => {
  assert.throws(() => buildAuthorizedClinicalCaseRateImportCommand(
    [aggregate("2026-11", 20, 50000)],
    { policy, asOf, sourceMetadata: { ...sourceMetadata, source_version: "different-v2" } }
  ), /sourceMetadata.source_version must match/);
});
