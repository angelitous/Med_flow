import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import {
  getPhysiologicTargetDefinition,
  validatePhysiologicTargetRegistry,
  validatePhysiologicTargetTimeEnvelope
} from "../../src/clinical-learning/physiologic-target-registry.js";

const datasetRegistry = JSON.parse(await readFile(new URL("../../data/datasets/registry.v1.json", import.meta.url), "utf8"));
const targetRegistry = JSON.parse(await readFile(new URL("../../data/datasets/targets/physiologic-derangement.v1.json", import.meta.url), "utf8"));
const cohort = targetRegistry.cohortDefinition;
const tachycardia = targetRegistry.targets.find(item => item.targetId === "new-tachycardia-90m");
const origin = Date.parse("2026-01-01T00:00:00.000Z");
const iso = milliseconds => new Date(origin + milliseconds).toISOString();
const indexAt = iso(15 * 60 * 1000);
const horizonEndAt = iso(105 * 60 * 1000);

function baseEnvelope(overrides = {}) {
  return {
    roomedAt: iso(0),
    assessmentStartAt: iso(0),
    assessmentEndAt: indexAt,
    indexAt,
    horizonEndAt,
    featureObservations: [{
      measureCode: "heart_rate",
      observedAt: iso(5 * 60 * 1000),
      recordedAt: iso(5 * 60 * 1000),
      effectiveWindowStartAt: iso(4 * 60 * 1000),
      effectiveWindowEndAt: iso(5 * 60 * 1000)
    }],
    outcomeObservations: [{
      measureCode: "heart_rate",
      observedAt: iso(30 * 60 * 1000),
      recordedAt: iso(30 * 60 * 1000),
      effectiveWindowStartAt: iso(29 * 60 * 1000),
      effectiveWindowEndAt: iso(30 * 60 * 1000)
    }],
    outcomeState: "positive_candidate",
    outcomeCoverageValidated: false,
    ...overrides
  };
}

test("target registry conforms to its versioned JSON Schema", async () => {
  const schema = JSON.parse(await readFile(new URL("../../contracts/clinical-intelligence/physiologic-target-registry.v1.schema.json", import.meta.url), "utf8"));
  const ajv = new Ajv2020({ allErrors: true, strict: true });
  addFormats(ajv);
  const validate = ajv.compile(schema);
  assert.equal(validate(targetRegistry), true, JSON.stringify(validate.errors));
  const unsafe = { ...targetRegistry, labelGenerationEnabled: true };
  assert.equal(validate(unsafe), false);
});

test("target registry contains three separate VitalML-style endpoints and keeps MEWS blocked", () => {
  const result = validatePhysiologicTargetRegistry(targetRegistry, datasetRegistry);
  assert.equal(result.valid, true, result.errors.join(","));
  const primary = targetRegistry.targets.filter(item => item.status === "proposed_research_only");
  assert.equal(primary.length, 3);
  assert.deepEqual(primary.map(item => [item.measureCode, item.operator, item.threshold]).sort(), [
    ["heart_rate", ">", 110],
    ["mean_arterial_pressure", "<", 65],
    ["oxygen_saturation", "<", 90]
  ]);
  const mews = getPhysiologicTargetDefinition(targetRegistry, "modified-mews-four-90m", datasetRegistry);
  assert.equal(mews.status, "blocked_not_enabled");
  assert.equal(mews.interpretation, "not_equivalent_to_full_MEWS");
});

test("protocol remains blocked for execution, labels, training and clinical use", () => {
  assert.equal(targetRegistry.cohortDefinition.cohortExecutionEligible, false);
  assert.equal(targetRegistry.datasetBinding.acquisitionStatus, "not_acquired");
  assert.equal(targetRegistry.datasetBinding.mappingStatus, "unverified");
  assert.equal(targetRegistry.labelGenerationEnabled, false);
  assert.equal(targetRegistry.modelTrainingEligible, false);
  assert.equal(targetRegistry.clinicalUseEligible, false);
  assert.equal(targetRegistry.releaseAllowed, false);
});

test("target registry rejects mixed/composite primary outcomes and enables no label generation", () => {
  const changed = JSON.parse(JSON.stringify(targetRegistry));
  changed.targets[0].isComposite = true;
  assert.equal(validatePhysiologicTargetRegistry(changed, datasetRegistry).valid, false);
  changed.targets[0].isComposite = false;
  changed.targets[0].labelGenerationEnabled = true;
  assert.equal(validatePhysiologicTargetRegistry(changed, datasetRegistry).valid, false);
});

test("target registry rejects unregistered dataset versions and non-patient-level splits", () => {
  const changedDataset = JSON.parse(JSON.stringify(targetRegistry));
  changedDataset.datasetBinding.datasetVersion = "9.9.9";
  assert.equal(validatePhysiologicTargetRegistry(changedDataset, datasetRegistry).valid, false);
  const changedSplit = JSON.parse(JSON.stringify(targetRegistry));
  changedSplit.splitPolicy.rowLevelSplitAllowed = true;
  assert.equal(validatePhysiologicTargetRegistry(changedSplit, datasetRegistry).valid, false);
});

test("time envelope accepts strictly pre-index features and post-index outcomes without emitting labels", () => {
  const result = validatePhysiologicTargetTimeEnvelope(baseEnvelope(), cohort, tachycardia);
  assert.equal(result.valid, true, result.errors.join(","));
  assert.equal(result.label, null);
  assert.equal(result.labelGenerationPerformed, false);
  assert.equal(result.window.indexAt, indexAt);
  assert.equal(result.window.horizonEndAt, horizonEndAt);
});

test("time envelope rejects feature data whose effective averaging window crosses the index", () => {
  const envelope = baseEnvelope({
    featureObservations: [{
      measureCode: "heart_rate",
      observedAt: iso(15 * 60 * 1000),
      recordedAt: iso(15 * 60 * 1000),
      effectiveWindowStartAt: iso(14 * 60 * 1000),
      effectiveWindowEndAt: iso(15 * 60 * 1000 + 1)
    }]
  });
  const result = validatePhysiologicTargetTimeEnvelope(envelope, cohort, tachycardia);
  assert.equal(result.valid, false);
  assert.ok(result.errors.includes("post_index_feature_leakage:0"));
  assert.ok(result.errors.includes("feature_measurement_window_crosses_index:0"));
});

test("time envelope rejects outcome averages that begin before or at the index", () => {
  const envelope = baseEnvelope({
    outcomeObservations: [{
      measureCode: "heart_rate",
      observedAt: iso(16 * 60 * 1000),
      recordedAt: iso(16 * 60 * 1000),
      effectiveWindowStartAt: iso(14 * 60 * 1000),
      effectiveWindowEndAt: iso(16 * 60 * 1000)
    }]
  });
  const result = validatePhysiologicTargetTimeEnvelope(envelope, cohort, tachycardia);
  assert.equal(result.valid, false);
  assert.ok(result.errors.includes("outcome_measurement_window_crosses_prediction_boundary:0"));
});

test("time envelope rejects outcome observations at the index and after the horizon", () => {
  const atIndex = validatePhysiologicTargetTimeEnvelope(baseEnvelope({
    outcomeObservations: [{
      measureCode: "heart_rate", observedAt: indexAt, recordedAt: indexAt,
      effectiveWindowStartAt: iso(16 * 60 * 1000), effectiveWindowEndAt: iso(17 * 60 * 1000)
    }]
  }), cohort, tachycardia);
  assert.ok(atIndex.errors.includes("outcome_observation_outside_prediction_window:0"));
  const afterHorizon = validatePhysiologicTargetTimeEnvelope(baseEnvelope({
    outcomeObservations: [{
      measureCode: "heart_rate", observedAt: iso(106 * 60 * 1000), recordedAt: iso(106 * 60 * 1000),
      effectiveWindowStartAt: iso(105 * 60 * 1000 + 1), effectiveWindowEndAt: iso(106 * 60 * 1000)
    }]
  }), cohort, tachycardia);
  assert.ok(afterHorizon.errors.includes("outcome_observation_outside_prediction_window:0"));
});

test("negative candidates require full horizon follow-up, validated coverage and no event observations", () => {
  const incomplete = validatePhysiologicTargetTimeEnvelope(baseEnvelope({
    outcomeState: "negative_candidate",
    outcomeObservations: [],
    followUpObservedUntil: iso(90 * 60 * 1000),
    outcomeCoverageValidated: false
  }), cohort, tachycardia);
  assert.ok(incomplete.errors.includes("negative_outcome_not_fully_observed"));
  assert.ok(incomplete.errors.includes("negative_outcome_coverage_not_validated"));
  const complete = validatePhysiologicTargetTimeEnvelope(baseEnvelope({
    outcomeState: "negative_candidate",
    outcomeObservations: [],
    followUpObservedUntil: horizonEndAt,
    outcomeCoverageValidated: true
  }), cohort, tachycardia);
  assert.equal(complete.valid, true, complete.errors.join(","));
  assert.equal(complete.label, null);
  assert.equal(complete.labelGenerationPerformed, false);
});

test("censored and competing-event candidates are not negative labels", () => {
  for (const outcomeState of ["censored", "competing_event"]) {
    const result = validatePhysiologicTargetTimeEnvelope(baseEnvelope({
      outcomeState, censoringReason: "synthetic_test_reason"
    }), cohort, tachycardia);
    assert.equal(result.valid, true, result.errors.join(","));
    assert.equal(result.label, null);
    assert.equal(result.labelGenerationPerformed, false);
  }
  const missingReason = validatePhysiologicTargetTimeEnvelope(baseEnvelope({
    outcomeState: "competing_event", censoringReason: ""
  }), cohort, tachycardia);
  assert.ok(missingReason.errors.includes("censored_or_competing_candidate_requires_reason"));
});
