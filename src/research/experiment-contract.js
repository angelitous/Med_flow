import { createHash } from "node:crypto";

export const RESEARCH_EXPERIMENT_CONTRACT_SCHEMA = "medflow.research-experiment.v1";

const PURPOSES = new Set([
  "SYNTHETIC_SOFTWARE_VALIDATION",
  "CLINICAL_PREDICTION_RESEARCH"
]);
const OUTCOME_TYPES = new Set(["BINARY", "CONTINUOUS", "TIME_TO_EVENT"]);
const PREDICTOR_KINDS = new Set(["NUMERIC", "CATEGORICAL", "ORDINAL"]);
const ANALYSIS_UNITS = new Set(["PATIENT", "HOSPITAL_ADMISSION", "ICU_STAY", "PATIENT_UNIT_STAY", "EMERGENCY_VISIT"]);
const FORBIDDEN_PREDICTOR_FIELDS = new Set([
  "hospital_expire_flag",
  "deathtime",
  "dod",
  "actualicumortality",
  "actualhospitalmortality",
  "predictedicumortality",
  "predictedhospitalmortality",
  "actualicumortality",
  "actualhospitallos",
  "actualventdays",
  "hospitaldischargestatus",
  "unitdischargestatus",
  "dischtime",
  "dischargeoffset",
  "unitdischargeoffset",
  "disposition"
]);
const BINARY_METRICS = [
  "AUROC",
  "AUPRC",
  "BRIER_SCORE",
  "CALIBRATION_SLOPE",
  "CALIBRATION_INTERCEPT"
];
const TIME_UNITS = new Set(["minutes", "hours", "days", "weeks", "months"]);

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  return "{" + Object.keys(value).sort()
    .map(key => JSON.stringify(key) + ":" + canonicalJson(value[key]))
    .join(",") + "}";
}

function hashJson(value) {
  return createHash("sha256").update(canonicalJson(value)).digest("hex");
}

function addIssue(issues, code, path, message) {
  issues.push({ code, path, message });
}

function requireText(value, path, issues) {
  if (typeof value !== "string" || value.trim().length === 0) {
    addIssue(issues, "REQUIRED_TEXT", path, path + " must be a non-empty string");
    return false;
  }
  return true;
}

function validateWindow(window, path, issues, { allowZero = false } = {}) {
  if (!isObject(window) || !Number.isFinite(window.value) ||
      (allowZero ? window.value < 0 : window.value <= 0) ||
      !TIME_UNITS.has(window.unit)) {
    addIssue(
      issues,
      "INVALID_TEMPORAL_WINDOW",
      path,
      path + " must specify a " + (allowZero ? "non-negative" : "positive") + " value and a supported unit"
    );
  }
}

function getTableMap(datasetManifest, issues) {
  if (!Array.isArray(datasetManifest?.tables)) {
    addIssue(issues, "DATASET_TABLES_MISSING", "datasetManifest.tables", "Dataset manifest must contain its selected table list");
    return new Map();
  }
  return new Map(datasetManifest.tables.map(table => [String(table.key ?? "").toLowerCase(), table]));
}

/**
 * Validates an immutable, source-specific model-research contract against the
 * already versioned dataset manifest. This is a governance preflight, not a
 * cohort builder, trainer, clinical validation, or authorization provider.
 */
export function validateResearchExperiment({ experiment, datasetManifest } = {}) {
  const issues = [];
  if (!isObject(experiment)) {
    addIssue(issues, "EXPERIMENT_REQUIRED", "experiment", "An experiment contract object is required");
  }
  if (!isObject(datasetManifest)) {
    addIssue(issues, "DATASET_MANIFEST_REQUIRED", "datasetManifest", "A versioned dataset manifest object is required");
  }
  if (issues.length) return blockedResult(experiment, datasetManifest, issues);

  if (experiment.schemaVersion !== RESEARCH_EXPERIMENT_CONTRACT_SCHEMA) {
    addIssue(issues, "EXPERIMENT_SCHEMA_UNSUPPORTED", "schemaVersion", "Unsupported experiment contract schema");
  }
  for (const field of ["experimentId", "clinicalQuestion", "population", "setting", "intendedUse"]) {
    requireText(experiment[field], field, issues);
  }
  if (!PURPOSES.has(experiment.purpose)) {
    addIssue(issues, "EXPERIMENT_PURPOSE_UNSUPPORTED", "purpose", "purpose must be SYNTHETIC_SOFTWARE_VALIDATION or CLINICAL_PREDICTION_RESEARCH");
  }
  if (experiment.datasetVersion !== datasetManifest.datasetVersion) {
    addIssue(issues, "DATASET_VERSION_MISMATCH", "datasetVersion", "Experiment must pin the exact immutable datasetVersion");
  }
  if (experiment.sourceId !== datasetManifest.source?.id) {
    addIssue(issues, "DATASET_SOURCE_MISMATCH", "sourceId", "Experiment sourceId must match the dataset source");
  }
  if (datasetManifest.quality?.status === "REQUIRES_REVIEW") {
    addIssue(issues, "DATASET_QUALITY_GATE_BLOCKED", "datasetManifest.quality.status", "Dataset has unresolved structural quality issues");
  }

  const tables = getTableMap(datasetManifest, issues);
  const tableFor = (key, path) => {
    const normalized = String(key ?? "").toLowerCase();
    const table = tables.get(normalized);
    if (!table) addIssue(issues, "TABLE_NOT_IN_DATASET_VERSION", path, normalized + " is not selected in this immutable dataset version");
    else if (table.quality?.gate === "REQUIRES_REVIEW") {
      addIssue(issues, "TABLE_QUALITY_GATE_BLOCKED", path, normalized + " has unresolved structural quality issues");
    }
    return table;
  };

  const outcome = experiment.outcome;
  if (!isObject(outcome)) {
    addIssue(issues, "OUTCOME_REQUIRED", "outcome", "A source-defined outcome contract is required");
  } else {
    for (const field of ["name", "table", "field", "definition", "ascertainment", "missingPolicy"]) {
      requireText(outcome[field], "outcome." + field, issues);
    }
    if (!["EXCLUDE_FROM_COHORT", "BLOCK"].includes(outcome.missingPolicy)) {
      addIssue(issues, "OUTCOME_MISSING_POLICY_INVALID", "outcome.missingPolicy", "Missing outcome policy must be EXCLUDE_FROM_COHORT or BLOCK");
    }
    if (outcome.type === "BINARY") {
      requireText(outcome.positiveLabel, "outcome.positiveLabel", issues);
      requireText(outcome.negativeLabel, "outcome.negativeLabel", issues);
      if (typeof outcome.positiveLabel === "string" && typeof outcome.negativeLabel === "string" &&
          outcome.positiveLabel.trim() === outcome.negativeLabel.trim()) {
        addIssue(issues, "BINARY_LABELS_NOT_DISTINCT", "outcome", "Positive and negative labels must be distinct source values");
      }
    }
    if (!OUTCOME_TYPES.has(outcome.type)) {
      addIssue(issues, "OUTCOME_TYPE_UNSUPPORTED", "outcome.type", "Outcome type must be BINARY, CONTINUOUS or TIME_TO_EVENT");
    }
    tableFor(outcome.table, "outcome.table");
    validateWindow(outcome.horizon, "outcome.horizon", issues);
  }

  const index = experiment.index;
  let indexTable = null;
  if (!isObject(index)) {
    addIssue(issues, "INDEX_TIME_REQUIRED", "index", "A prediction index-time definition is required");
  } else {
    requireText(index.table, "index.table", issues);
    requireText(index.field, "index.field", issues);
    requireText(index.temporalBasis, "index.temporalBasis", issues);
    indexTable = tableFor(index.table, "index.table");
    if (indexTable && index.temporalBasis !== indexTable.timeModel) {
      addIssue(
        issues,
        "TEMPORAL_BASIS_MISMATCH",
        "index.temporalBasis",
        "Index-time semantics must exactly match the source table's versioned timeModel"
      );
    }
    validateWindow(index.featureLookback, "index.featureLookback", issues, { allowZero: true });
  }

  const analysisUnit = experiment.analysisUnit;
  if (!isObject(analysisUnit)) {
    addIssue(issues, "ANALYSIS_UNIT_REQUIRED", "analysisUnit", "The observational unit and its source keys must be explicit");
  } else {
    for (const field of ["type", "table", "keyField", "groupingKeyField"]) {
      requireText(analysisUnit[field], "analysisUnit." + field, issues);
    }
    if (!ANALYSIS_UNITS.has(analysisUnit.type)) {
      addIssue(issues, "ANALYSIS_UNIT_UNSUPPORTED", "analysisUnit.type", "Unsupported analysis unit");
    }
    tableFor(analysisUnit.table, "analysisUnit.table");
  }

  if (!Array.isArray(experiment.predictors) || experiment.predictors.length === 0) {
    addIssue(issues, "PREDICTORS_REQUIRED", "predictors", "At least one explicitly reviewed predictor is required");
  } else {
    const seen = new Set();
    for (let i = 0; i < experiment.predictors.length; i += 1) {
      const predictor = experiment.predictors[i];
      const path = "predictors[" + i + "]";
      if (!isObject(predictor)) {
        addIssue(issues, "PREDICTOR_INVALID", path, "Predictor must be an object");
        continue;
      }
      for (const field of ["table", "field", "availabilityEvidenceRef", "rationale"]) {
        requireText(predictor[field], path + "." + field, issues);
      }
      if (!PREDICTOR_KINDS.has(predictor.kind)) {
        addIssue(issues, "PREDICTOR_KIND_UNSUPPORTED", path + ".kind", "Predictor kind must be NUMERIC, CATEGORICAL or ORDINAL");
      }
      if (predictor.availability !== "AT_OR_BEFORE_INDEX_TIME") {
        addIssue(issues, "PREDICTOR_TEMPORAL_LEAKAGE", path + ".availability", "Every predictor must be explicitly documented as available at or before index time");
      }
      tableFor(predictor.table, path + ".table");
      const fieldKey = String(predictor.field ?? "").trim().toLowerCase();
      const predictorKey = String(predictor.table ?? "").trim().toLowerCase() + "." + fieldKey;
      if (seen.has(predictorKey)) {
        addIssue(issues, "DUPLICATE_PREDICTOR", path, predictorKey + " is declared more than once");
      }
      seen.add(predictorKey);
      if (FORBIDDEN_PREDICTOR_FIELDS.has(fieldKey)) {
        addIssue(issues, "POST_OUTCOME_FIELD_PROHIBITED", path + ".field", fieldKey + " is a post-outcome or target-like field and cannot be a predictor");
      }
      if (outcome && fieldKey === String(outcome.field ?? "").toLowerCase() &&
          String(predictor.table ?? "").toLowerCase() === String(outcome.table ?? "").toLowerCase()) {
        addIssue(issues, "TARGET_AS_PREDICTOR", path, "The target field cannot also be used as a predictor");
      }
    }
  }

  const split = experiment.splitPolicy;
  const manifestSplit = datasetManifest.split;
  if (!isObject(split)) {
    addIssue(issues, "SPLIT_POLICY_REQUIRED", "splitPolicy", "The experiment must pin the immutable dataset split policy");
  } else {
    if (split.unit !== "PATIENT") {
      addIssue(issues, "PATIENT_LEVEL_SPLIT_REQUIRED", "splitPolicy.unit", "Splits must be grouped at the person/patient level");
    }
    if (split.algorithm !== manifestSplit?.algorithm || split.algorithm !== "SHA256_GROUPED_PATIENT_V1") {
      addIssue(issues, "SPLIT_ALGORITHM_MISMATCH", "splitPolicy.algorithm", "Experiment split algorithm must match the dataset's grouped-patient algorithm");
    }
    if (split.seed !== manifestSplit?.seed) {
      addIssue(issues, "SPLIT_SEED_MISMATCH", "splitPolicy.seed", "Experiment split seed must match the immutable dataset manifest");
    }
    if (split.groupingField !== manifestSplit?.grouping) {
      addIssue(issues, "SPLIT_GROUPING_MISMATCH", "splitPolicy.groupingField", "Experiment grouping field must match the dataset's resolved person key");
    }
    if (!isObject(split.ratios) || !isObject(manifestSplit?.ratios) ||
        ["train", "validation", "test"].some(key => split.ratios[key] !== manifestSplit.ratios[key])) {
      addIssue(issues, "SPLIT_RATIOS_MISMATCH", "splitPolicy.ratios", "Experiment ratios must exactly match the dataset manifest");
    }
    if (analysisUnit && String(analysisUnit.groupingKeyField ?? "").toLowerCase() !== String(manifestSplit?.grouping ?? "").toLowerCase()) {
      addIssue(issues, "ANALYSIS_GROUPING_FIELD_MISMATCH", "analysisUnit.groupingKeyField", "Analysis-unit person grouping key must match the immutable patient split key");
    }
  }

  const missingness = experiment.missingnessPolicy;
  if (!isObject(missingness) || missingness.fitScope !== "TRAIN_ONLY" ||
      typeof missingness.method !== "string" || missingness.method.trim() === "" ||
      typeof missingness.rationale !== "string" || missingness.rationale.trim() === "") {
    addIssue(
      issues,
      "MISSINGNESS_POLICY_INVALID",
      "missingnessPolicy",
      "Missingness handling and rationale are required; learned imputation parameters must be fit on train only"
    );
  }

  const evaluation = experiment.evaluationPlan;
  if (!isObject(evaluation) || !Array.isArray(evaluation.metrics)) {
    addIssue(issues, "EVALUATION_PLAN_REQUIRED", "evaluationPlan", "A prespecified evaluation plan and metrics are required");
  } else {
    const metrics = new Set(evaluation.metrics);
    const requiredMetrics = outcome?.type === "BINARY" ? BINARY_METRICS
      : outcome?.type === "TIME_TO_EVENT" ? ["C_INDEX", "TIME_DEPENDENT_AUROC", "INTEGRATED_BRIER_SCORE"]
        : ["MAE", "RMSE"];
    for (const metric of requiredMetrics) {
      if (!metrics.has(metric)) addIssue(issues, "EVALUATION_METRIC_MISSING", "evaluationPlan.metrics", "Required metric is missing: " + metric);
    }
    if (evaluation.thresholdSelectionSplit !== "VALIDATION" ||
        evaluation.testSetUsedForModelSelection !== false) {
      addIssue(issues, "TEST_SET_CONTAMINATION", "evaluationPlan", "Threshold selection must use validation only and test data must remain untouched until final evaluation");
    }
  }

  const governance = experiment.governance;
  if (!isObject(governance) || governance.clinicalClaimsAllowed !== false ||
      governance.clinicalDeploymentAllowed !== false) {
    addIssue(issues, "CLINICAL_USE_PROHIBITED", "governance", "This research increment requires clinicalClaimsAllowed=false and clinicalDeploymentAllowed=false");
  }

  if (experiment.schemaSnapshotSha256 !== undefined &&
      canonicalJson(experiment.schemaSnapshotSha256) !== canonicalJson(datasetManifest.schema?.snapshotSha256)) {
    addIssue(issues, "SCHEMA_SNAPSHOT_MISMATCH", "schemaSnapshotSha256", "Experiment schema snapshot hashes must match the immutable dataset version");
  } else if (experiment.schemaSnapshotSha256 === undefined) {
    addIssue(issues, "SCHEMA_SNAPSHOT_REQUIRED", "schemaSnapshotSha256", "Pin the exact source DDL snapshot hashes used by this dataset version");
  }

  const approvals = governance?.clinicalApprovals;
  if (experiment.purpose === "CLINICAL_PREDICTION_RESEARCH") {
    if (datasetManifest.classification === "SYNTHETIC_ONLY") {
      addIssue(issues, "SYNTHETIC_DATA_NOT_CLINICAL_EVIDENCE", "purpose", "Synthetic data may test software mechanics but cannot support clinical prediction research");
    }
    if (datasetManifest.governance?.clinicalPredictionTrainingAllowed !== true ||
        datasetManifest.governance?.modelTrainingStatus !== "APPROVED") {
      addIssue(issues, "CLINICAL_TRAINING_NOT_APPROVED", "datasetManifest.governance", "Dataset governance has not approved clinical prediction training");
    }
    const requiredApprovals = [
      "researchProtocolId",
      "ethicsApprovalRef",
      "dataUseApprovalRef",
      "clinicalLabelReviewRef",
      "temporalLeakageReviewRef",
      "fairnessReviewRef",
      "statisticalAnalysisPlanRef",
      "approvedBy",
      "approvedAt"
    ];
    for (const field of requiredApprovals) {
      requireText(approvals?.[field], "governance.clinicalApprovals." + field, issues);
    }
    if (approvals && approvals.approvedAt && Number.isNaN(Date.parse(approvals.approvedAt))) {
      addIssue(issues, "APPROVAL_TIMESTAMP_INVALID", "governance.clinicalApprovals.approvedAt", "approvedAt must be an ISO-compatible timestamp");
    }
  } else if (experiment.purpose === "SYNTHETIC_SOFTWARE_VALIDATION") {
    if (datasetManifest.classification !== "SYNTHETIC_ONLY" ||
        datasetManifest.governance?.trainingEligibility !== "SOFTWARE_PIPELINE_TEST_ONLY_NOT_CLINICAL_TRAINING") {
      addIssue(issues, "SYNTHETIC_ONLY_DATA_REQUIRED", "datasetManifest.classification", "Software-validation training requires the generator's explicitly synthetic-only dataset");
    }
  }

  const digest = hashJson({ experiment, datasetVersion: datasetManifest.datasetVersion });
  if (issues.length) {
    return {
      status: "BLOCKED",
      experimentId: experiment.experimentId ?? null,
      datasetVersion: datasetManifest.datasetVersion ?? null,
      contractSha256: digest,
      trainingAllowed: false,
      clinicalPredictionTrainingAllowed: false,
      clinicalClaimsAllowed: false,
      clinicalDeploymentAllowed: false,
      issues
    };
  }

  const clinicalMode = experiment.purpose === "CLINICAL_PREDICTION_RESEARCH";
  return {
    status: clinicalMode ? "READY_FOR_APPROVED_CLINICAL_RESEARCH" : "READY_FOR_SYNTHETIC_SOFTWARE_VALIDATION",
    experimentId: experiment.experimentId,
    datasetVersion: datasetManifest.datasetVersion,
    contractSha256: digest,
    trainingAllowed: true,
    clinicalPredictionTrainingAllowed: clinicalMode,
    clinicalClaimsAllowed: false,
    clinicalDeploymentAllowed: false,
    issues: []
  };
}

function blockedResult(experiment, datasetManifest, issues) {
  return {
    status: "BLOCKED",
    experimentId: isObject(experiment) ? experiment.experimentId ?? null : null,
    datasetVersion: isObject(datasetManifest) ? datasetManifest.datasetVersion ?? null : null,
    contractSha256: null,
    trainingAllowed: false,
    clinicalPredictionTrainingAllowed: false,
    clinicalClaimsAllowed: false,
    clinicalDeploymentAllowed: false,
    issues
  };
}
