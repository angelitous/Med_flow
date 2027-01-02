import test from "node:test";
import assert from "node:assert/strict";
import { buildPisetAlertFingerprint } from "../../src/piset/repository.js";

const candidate = {
  alert_code: "POP_TEMPORAL_COUNT_ANOMALY_CANDIDATE",
  geography_code: "QRO-001",
  geography_level: "municipality",
  measure_code: "incident_cases",
  as_of: "2025-09-30",
  evidence: {
    source_code: "DGIS_SINBA",
    dataset_code: "disease_cases",
    source_version: "2026-01",
    denominator_source_code: "CONAPO",
    geography_level: "municipality",
    unit_code: "case",
    period_start: "2025-09-01",
    period_end: "2025-09-30",
    dimension_code: "condition_code",
    dimension_value: "I10",
    case_definition_ref: "I10-v1"
  }
};

test("alert fingerprint is deterministic for identical provenance", () => {
  assert.equal(buildPisetAlertFingerprint(candidate), buildPisetAlertFingerprint(structuredClone(candidate)));
});

test("different datasets and source versions cannot collide by alert identity", () => {
  const dataset = structuredClone(candidate);
  dataset.evidence.dataset_code = "alternate_dataset";
  const version = structuredClone(candidate);
  version.evidence.source_version = "2026-02";
  assert.notEqual(buildPisetAlertFingerprint(candidate), buildPisetAlertFingerprint(dataset));
  assert.notEqual(buildPisetAlertFingerprint(candidate), buildPisetAlertFingerprint(version));
});

test("different denominator lineages and strata cannot collide by alert identity", () => {
  const denominator = structuredClone(candidate);
  denominator.evidence.denominator_source_code = "INEGI_EIC";
  const stratum = structuredClone(candidate);
  stratum.evidence.dimension_value = "I11";
  assert.notEqual(buildPisetAlertFingerprint(candidate), buildPisetAlertFingerprint(denominator));
  assert.notEqual(buildPisetAlertFingerprint(candidate), buildPisetAlertFingerprint(stratum));
});
