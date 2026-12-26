import test from "node:test";
import assert from "node:assert/strict";
import {
  RESEARCH_EXPERIMENT_CONTRACT_SCHEMA,
  validateResearchExperiment
} from "../../src/research/experiment-contract.js";

function makeManifest(overrides = {}) {
  return {
    schemaVersion: "medflow.versioned-research-dataset.v1",
    datasetVersion: "a".repeat(64),
    classification: "SYNTHETIC_ONLY",
    source: { id: "mimic_iv", version: "3.1" },
    split: {
      algorithm: "SHA256_GROUPED_PATIENT_V1",
      seed: 9917,
      ratios: { train: 0.8, validation: 0.1, test: 0.1 },
      grouping: "subject_id"
    },
    schema: {
      snapshotSha256: { mimic_iv: "b".repeat(64) }
    },
    tables: [
      {
        key: "hosp.admissions",
        timeModel: "SOURCE_TIMESTAMP_WITHOUT_TIME_ZONE",
        splitCounts: { train: 80, validation: 10, test: 10, context: 0 },
        quality: { gate: "STRUCTURAL_PASS_RELATIONAL_VALIDATION_REQUIRED" }
      },
      {
        key: "hosp.patients",
        timeModel: "SOURCE_TIMESTAMP_WITHOUT_TIME_ZONE",
        splitCounts: { train: 80, validation: 10, test: 10, context: 0 },
        quality: { gate: "STRUCTURAL_PASS_RELATIONAL_VALIDATION_REQUIRED" }
      }
    ],
    quality: { status: "STRUCTURAL_PASS_RELATIONAL_VALIDATION_REQUIRED" },
    governance: {
      trainingEligibility: "SOFTWARE_PIPELINE_TEST_ONLY_NOT_CLINICAL_TRAINING",
      modelTrainingStatus: "NOT_ASSESSED",
      clinicalPredictionTrainingAllowed: false
    },
    ...overrides
  };
}

function makeExperiment(manifest = makeManifest(), overrides = {}) {
  return {
    schemaVersion: RESEARCH_EXPERIMENT_CONTRACT_SCHEMA,
    experimentId: "synthetic-admission-pipeline-smoke-v1",
    purpose: "SYNTHETIC_SOFTWARE_VALIDATION",
    clinicalQuestion: "No clinical question; exercise the software training pipeline only.",
    population: "Generator-created synthetic admissions; no real patient data.",
    setting: "Synthetic MIMIC-IV-shaped fixture only.",
    intendedUse: "Verify split, feature extraction, missingness and evaluation mechanics.",
    sourceId: "mimic_iv",
    datasetVersion: manifest.datasetVersion,
    schemaSnapshotSha256: manifest.schema.snapshotSha256,
    analysisUnit: {
      type: "HOSPITAL_ADMISSION",
      table: "hosp.admissions",
      keyField: "hadm_id",
      groupingKeyField: "subject_id"
    },
    outcome: {
      name: "Synthetic fixture endpoint",
      type: "BINARY",
      table: "hosp.admissions",
      field: "hospital_expire_flag",
      positiveLabel: "1",
      negativeLabel: "0",
      missingPolicy: "EXCLUDE_FROM_COHORT",
      definition: "Generator-created binary marker used only to exercise software mechanics; not a clinical endpoint.",
      ascertainment: "Synthetic generator output, not a source-derived clinical label.",
      horizon: { value: 24, unit: "hours" }
    },
    index: {
      table: "hosp.admissions",
      field: "admittime",
      temporalBasis: "SOURCE_TIMESTAMP_WITHOUT_TIME_ZONE",
      featureLookback: { value: 24, unit: "hours" }
    },
    predictors: [
      {
        table: "hosp.patients",
        field: "anchor_age",
        kind: "NUMERIC",
        availability: "AT_OR_BEFORE_INDEX_TIME",
        availabilityEvidenceRef: "synthetic-generator-profile:v1",
        rationale: "Static synthetic demographic field; pipeline fixture only."
      }
    ],
    splitPolicy: {
      unit: "PATIENT",
      algorithm: manifest.split.algorithm,
      seed: manifest.split.seed,
      groupingField: manifest.split.grouping,
      ratios: manifest.split.ratios
    },
    missingnessPolicy: {
      method: "TRAIN_FIT_IMPUTATION_WITH_INDICATORS",
      fitScope: "TRAIN_ONLY",
      rationale: "Fit all imputation values and indicators using training patients only."
    },
    evaluationPlan: {
      metrics: ["AUROC", "AUPRC", "BRIER_SCORE", "CALIBRATION_SLOPE", "CALIBRATION_INTERCEPT"],
      thresholdSelectionSplit: "VALIDATION",
      testSetUsedForModelSelection: false
    },
    governance: {
      clinicalClaimsAllowed: false,
      clinicalDeploymentAllowed: false
    },
    ...overrides
  };
}

test("accepts a version-pinned synthetic software-validation contract", () => {
  const manifest = makeManifest();
  const result = validateResearchExperiment({
    experiment: makeExperiment(manifest),
    datasetManifest: manifest
  });
  assert.equal(result.status, "READY_FOR_SYNTHETIC_SOFTWARE_VALIDATION");
  assert.equal(result.trainingAllowed, true);
  assert.equal(result.clinicalPredictionTrainingAllowed, false);
  assert.equal(result.clinicalClaimsAllowed, false);
  assert.match(result.contractSha256, /^[a-f0-9]{64}$/);
  assert.deepEqual(result.issues, []);
});

test("blocks clinical research on a synthetic-only dataset", () => {
  const manifest = makeManifest();
  const experiment = makeExperiment(manifest, {
    purpose: "CLINICAL_PREDICTION_RESEARCH"
  });
  const result = validateResearchExperiment({ experiment, datasetManifest: manifest });
  assert.equal(result.status, "BLOCKED");
  assert.equal(result.trainingAllowed, false);
  assert.ok(result.issues.some(issue => issue.code === "SYNTHETIC_DATA_NOT_CLINICAL_EVIDENCE"));
  assert.ok(result.issues.some(issue => issue.code === "CLINICAL_TRAINING_NOT_APPROVED"));
});

test("blocks target leakage and fields known only after the outcome", () => {
  const manifest = makeManifest();
  const experiment = makeExperiment(manifest, {
    predictors: [
      {
        table: "hosp.admissions",
        field: "hospital_expire_flag",
        kind: "NUMERIC",
        availability: "AT_OR_BEFORE_INDEX_TIME",
        availabilityEvidenceRef: "review:1",
        rationale: "Invalid leakage fixture."
      }
    ]
  });
  const result = validateResearchExperiment({ experiment, datasetManifest: manifest });
  assert.equal(result.status, "BLOCKED");
  assert.ok(result.issues.some(issue => issue.code === "POST_OUTCOME_FIELD_PROHIBITED"));
  assert.ok(result.issues.some(issue => issue.code === "TARGET_AS_PREDICTOR"));
});

test("blocks predictors without an explicit at-index availability review", () => {
  const manifest = makeManifest();
  const experiment = makeExperiment(manifest, {
    predictors: [{
      table: "hosp.patients",
      field: "anchor_age",
      kind: "NUMERIC",
      availability: "UNKNOWN",
      availabilityEvidenceRef: "",
      rationale: "Unreviewed temporal availability."
    }]
  });
  const result = validateResearchExperiment({ experiment, datasetManifest: manifest });
  assert.equal(result.status, "BLOCKED");
  assert.ok(result.issues.some(issue => issue.code === "PREDICTOR_TEMPORAL_LEAKAGE"));
  assert.ok(result.issues.some(issue => issue.code === "REQUIRED_TEXT" && issue.path.endsWith("availabilityEvidenceRef")));
});

test("blocks any experiment that changes the immutable patient split", () => {
  const manifest = makeManifest();
  const experiment = makeExperiment(manifest, {
    splitPolicy: {
      unit: "ROW",
      algorithm: "RANDOM_ROWS",
      seed: 1,
      groupingField: "hadm_id",
      ratios: { train: 0.7, validation: 0.15, test: 0.15 }
    }
  });
  const result = validateResearchExperiment({ experiment, datasetManifest: manifest });
  assert.equal(result.status, "BLOCKED");
  for (const code of [
    "PATIENT_LEVEL_SPLIT_REQUIRED",
    "SPLIT_ALGORITHM_MISMATCH",
    "SPLIT_SEED_MISMATCH",
    "SPLIT_GROUPING_MISMATCH",
    "SPLIT_RATIOS_MISMATCH"
  ]) assert.ok(result.issues.some(issue => issue.code === code), code);
});

test("blocks test-set threshold tuning and imputation fitted outside train", () => {
  const manifest = makeManifest();
  const experiment = makeExperiment(manifest, {
    missingnessPolicy: {
      method: "GLOBAL_MEAN_IMPUTATION",
      fitScope: "ALL_DATA",
      rationale: "Invalid fixture."
    },
    evaluationPlan: {
      metrics: ["AUROC", "AUPRC", "BRIER_SCORE", "CALIBRATION_SLOPE", "CALIBRATION_INTERCEPT"],
      thresholdSelectionSplit: "TEST",
      testSetUsedForModelSelection: true
    }
  });
  const result = validateResearchExperiment({ experiment, datasetManifest: manifest });
  assert.equal(result.status, "BLOCKED");
  assert.ok(result.issues.some(issue => issue.code === "MISSINGNESS_POLICY_INVALID"));
  assert.ok(result.issues.some(issue => issue.code === "TEST_SET_CONTAMINATION"));
});

test("blocks a dataset table with unresolved structural quality issues", () => {
  const manifest = makeManifest({
    tables: [
      {
        key: "hosp.admissions",
        timeModel: "SOURCE_TIMESTAMP_WITHOUT_TIME_ZONE",
        quality: { gate: "REQUIRES_REVIEW" }
      },
      {
        key: "hosp.patients",
        timeModel: "SOURCE_TIMESTAMP_WITHOUT_TIME_ZONE",
        quality: { gate: "STRUCTURAL_PASS_RELATIONAL_VALIDATION_REQUIRED" }
      }
    ]
  });
  const result = validateResearchExperiment({
    experiment: makeExperiment(manifest),
    datasetManifest: manifest
  });
  assert.equal(result.status, "BLOCKED");
  assert.ok(result.issues.some(issue => issue.code === "TABLE_QUALITY_GATE_BLOCKED"));
});

test("blocks index-time semantics that disagree with the source table", () => {
  const manifest = makeManifest();
  const experiment = makeExperiment(manifest, {
    index: {
      table: "hosp.admissions",
      field: "admittime",
      temporalBasis: "UTC",
      featureLookback: { value: 24, unit: "hours" }
    }
  });
  const result = validateResearchExperiment({ experiment, datasetManifest: manifest });
  assert.equal(result.status, "BLOCKED");
  assert.ok(result.issues.some(issue => issue.code === "TEMPORAL_BASIS_MISMATCH"));
});

test("clinical research stays blocked until dataset approval, protocol, ethics, labels and leakage reviews exist", () => {
  const manifest = makeManifest({
    classification: "CREDENTIALLED_RESEARCH",
    governance: {
      trainingEligibility: "RESEARCH_TRAINING_SUBJECT_TO_DUA_PROTOCOL_AND_INSTITUTIONAL_REVIEW",
      modelTrainingStatus: "NOT_ASSESSED",
      clinicalPredictionTrainingAllowed: false
    }
  });
  const experiment = makeExperiment(manifest, {
    purpose: "CLINICAL_PREDICTION_RESEARCH",
    governance: {
      clinicalClaimsAllowed: false,
      clinicalDeploymentAllowed: false,
      clinicalApprovals: {
        researchProtocolId: "PROTO-1",
        ethicsApprovalRef: "IRB-1",
        dataUseApprovalRef: "DUA-1",
        clinicalLabelReviewRef: "LABEL-1",
        temporalLeakageReviewRef: "LEAKAGE-1",
        fairnessReviewRef: "FAIRNESS-1",
        statisticalAnalysisPlanRef: "SAP-1",
        approvedBy: "authorized committee",
        approvedAt: "2026-12-26T12:00:00Z"
      }
    }
  });
  const result = validateResearchExperiment({ experiment, datasetManifest: manifest });
  assert.equal(result.status, "BLOCKED");
  assert.equal(result.trainingAllowed, false);
  assert.ok(result.issues.some(issue => issue.code === "CLINICAL_TRAINING_NOT_APPROVED"));
});

test("requires dataset schema snapshot hash and dataset content identity to remain pinned", () => {
  const manifest = makeManifest();
  const experiment = makeExperiment(manifest, {
    datasetVersion: "c".repeat(64),
    schemaSnapshotSha256: { mimic_iv: "d".repeat(64) }
  });
  const result = validateResearchExperiment({ experiment, datasetManifest: manifest });
  assert.equal(result.status, "BLOCKED");
  assert.ok(result.issues.some(issue => issue.code === "DATASET_VERSION_MISMATCH"));
  assert.ok(result.issues.some(issue => issue.code === "SCHEMA_SNAPSHOT_MISMATCH"));
});

test("rejects malformed input without throwing", () => {
  const result = validateResearchExperiment({ experiment: null, datasetManifest: null });
  assert.equal(result.status, "BLOCKED");
  assert.equal(result.trainingAllowed, false);
  assert.equal(result.clinicalDeploymentAllowed, false);
});


test("accepts eICU offset semantics without coercing unit-relative minutes to UTC", () => {
  const manifest = makeManifest({
    classification: "SYNTHETIC_ONLY",
    source: { id: "eicu_crd", version: "2.0" },
    split: {
      algorithm: "SHA256_GROUPED_PATIENT_V1",
      seed: 9917,
      ratios: { train: 0.8, validation: 0.1, test: 0.1 },
      grouping: "uniquePid"
    },
    schema: {
      snapshotSha256: { eicu_crd: "e".repeat(64) }
    },
    tables: [
      {
        key: "eicu.vitalperiodic",
        timeModel: "SOURCE_RELATIVE_MINUTES_FROM_PATIENT_UNIT_STAY_ADMISSION",
        splitCounts: { train: 80, validation: 10, test: 10, context: 0 },
        quality: { gate: "STRUCTURAL_PASS_RELATIONAL_VALIDATION_REQUIRED" }
      },
      {
        key: "eicu.apachepatientresult",
        timeModel: "SOURCE_RELATIVE_MINUTES_FROM_PATIENT_UNIT_STAY_ADMISSION",
        splitCounts: { train: 80, validation: 10, test: 10, context: 0 },
        quality: { gate: "STRUCTURAL_PASS_RELATIONAL_VALIDATION_REQUIRED" }
      }
    ]
  });
  const experiment = makeExperiment(manifest, {
    experimentId: "synthetic-eicu-offset-pipeline-smoke-v1",
    sourceId: "eicu_crd",
    analysisUnit: {
      type: "PATIENT_UNIT_STAY",
      table: "eicu.vitalperiodic",
      keyField: "patientUnitStayID",
      groupingKeyField: "uniquePid"
    },
    outcome: {
      name: "Synthetic fixture endpoint",
      type: "BINARY",
      table: "eicu.apachepatientresult",
      field: "actualICUMortality",
      positiveLabel: "1",
      negativeLabel: "0",
      missingPolicy: "EXCLUDE_FROM_COHORT",
      definition: "Generator-created binary marker used only to exercise software mechanics; not clinical evidence.",
      ascertainment: "Synthetic generator output only.",
      horizon: { value: 24, unit: "hours" }
    },
    index: {
      table: "eicu.vitalperiodic",
      field: "observationOffset",
      temporalBasis: "SOURCE_RELATIVE_MINUTES_FROM_PATIENT_UNIT_STAY_ADMISSION",
      featureLookback: { value: 360, unit: "minutes" }
    },
    predictors: [{
      table: "eicu.vitalperiodic",
      field: "heartRate",
      kind: "NUMERIC",
      availability: "AT_OR_BEFORE_INDEX_TIME",
      availabilityEvidenceRef: "synthetic-generator-profile:v1",
      rationale: "Synthetic monitor field used only to verify source-relative time handling."
    }],
    splitPolicy: {
      unit: "PATIENT",
      algorithm: manifest.split.algorithm,
      seed: manifest.split.seed,
      groupingField: "uniquePid",
      ratios: manifest.split.ratios
    }
  });
  const result = validateResearchExperiment({ experiment, datasetManifest: manifest });
  assert.equal(result.status, "READY_FOR_SYNTHETIC_SOFTWARE_VALIDATION");
  assert.equal(result.trainingAllowed, true);
  assert.equal(result.clinicalPredictionTrainingAllowed, false);
});


test("blocks binary outcomes without distinct explicit positive and negative source labels", () => {
  const manifest = makeManifest();
  const experiment = makeExperiment(manifest, {
    outcome: {
      ...makeExperiment(manifest).outcome,
      positiveLabel: "Expired",
      negativeLabel: "Expired"
    }
  });
  const result = validateResearchExperiment({ experiment, datasetManifest: manifest });
  assert.equal(result.status, "BLOCKED");
  assert.ok(result.issues.some(issue => issue.code === "BINARY_LABELS_NOT_DISTINCT"));
});

test("requires the analysis-unit grouping key to equal the immutable patient split key", () => {
  const manifest = makeManifest();
  const experiment = makeExperiment(manifest, {
    analysisUnit: {
      type: "HOSPITAL_ADMISSION",
      table: "hosp.admissions",
      keyField: "hadm_id",
      groupingKeyField: "hadm_id"
    }
  });
  const result = validateResearchExperiment({ experiment, datasetManifest: manifest });
  assert.equal(result.status, "BLOCKED");
  assert.ok(result.issues.some(issue => issue.code === "ANALYSIS_GROUPING_FIELD_MISMATCH"));
});

test("requires an explicit missing-outcome policy", () => {
  const manifest = makeManifest();
  const experiment = makeExperiment(manifest, {
    outcome: { ...makeExperiment(manifest).outcome, missingPolicy: "IMPUTE_TARGET" }
  });
  const result = validateResearchExperiment({ experiment, datasetManifest: manifest });
  assert.equal(result.status, "BLOCKED");
  assert.ok(result.issues.some(issue => issue.code === "OUTCOME_MISSING_POLICY_INVALID"));
});
