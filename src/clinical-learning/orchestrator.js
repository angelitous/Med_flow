import { randomUUID } from "node:crypto";
import { fitTemperatureScaling, pairedBootstrapLowerBound } from "./metrics.js";
import { evaluateModel, predictLogit, trainBinaryLogisticRegression } from "./binary-logistic.js";
import { canonicalJson, sha256, verifyDatasetManifestSignature } from "./dataset-builder.js";
import { validateDatasetSourceSelection } from "./dataset-registry.js";

function assertAcceptancePolicy(policy) {
  const required = [
    "minimumTestSamples", "minimumPositiveSamples", "minimumNegativeSamples",
    "minimumSensitivity", "minimumAuroc", "maximumBrierScore", "maximumEce",
    "sensitivityNonInferiorityMargin", "brierNonInferiorityMargin"
  ];
  for (const key of required) if (!Number.isFinite(policy?.[key])) throw new Error("Acceptance policy requires numeric " + key);
  if (!["paired_baseline", "absolute_only"].includes(policy.sensitivityComparisonMode)) {
    throw new Error("sensitivityComparisonMode must be paired_baseline or absolute_only");
  }
  if (policy.minimumTestSamples < 1 || policy.minimumPositiveSamples < 1 || policy.minimumNegativeSamples < 1 ||
      policy.minimumSensitivity < 0 || policy.minimumSensitivity > 1 ||
      policy.minimumAuroc < 0 || policy.minimumAuroc > 1 ||
      policy.maximumBrierScore < 0 || policy.maximumBrierScore > 1 ||
      policy.maximumEce < 0 || policy.maximumEce > 1 ||
      policy.sensitivityNonInferiorityMargin < 0 || policy.brierNonInferiorityMargin < 0) {
    throw new Error("Acceptance policy contains out-of-range values");
  }
}
function check(code, passed, observed, threshold) {
  return { code, passed, observed, threshold };
}
export function createZeroBaseline(featureNames, trainingRows) {
  const mean = {}, standardDeviation = {};
  for (const name of featureNames) {
    mean[name] = trainingRows.reduce((sum, row) => sum + row.features[name], 0) / trainingRows.length;
    const variance = trainingRows.reduce((sum, row) => sum + (row.features[name] - mean[name]) ** 2, 0) / trainingRows.length;
    standardDeviation[name] = Math.sqrt(variance) || 1;
  }
  return Object.freeze({
    modelId: "predeclared-zero-baseline", modelVersion: "0.0.0",
    algorithm: "constant-prior-baseline", featureNames: Object.freeze([...featureNames]),
    scaler: Object.freeze({ mean: Object.freeze(mean), standardDeviation: Object.freeze(standardDeviation) }),
    weights: Object.freeze(new Array(featureNames.length).fill(0)), bias: 0,
    calibration: Object.freeze({ temperature: 1, method: "none" })
  });
}
function validateDatasetForTraining(dataset, publicKeyPem) {
  if (!dataset?.manifest || !dataset?.splits?.train || !dataset?.splits?.validation || !dataset?.splits?.test) {
    throw new Error("A frozen dataset snapshot with train/validation/test splits is required");
  }
  if (dataset.manifest.releaseAllowed !== false) throw new Error("Dataset manifest must not authorize release");
  for (const splitName of ["train", "validation", "test"]) {
    const actualDigest = sha256(canonicalJson(dataset.splits[splitName]));
    if (dataset.manifest.splitContentSha256?.[splitName] !== actualDigest) {
      throw new Error("Frozen dataset content hash mismatch: " + splitName);
    }
  }
  if (dataset.manifest.dataClass === "clinical") {
    const sourceSelectionCheck = validateDatasetSourceSelection(dataset.manifest.sourceDatasetSelection);
    if (!sourceSelectionCheck.valid || dataset.manifest.sourceDatasetSelection.purpose !== "scientific_research") {
      throw new Error("Clinical training requires a valid registered scientific-research dataset source selection");
    }
    if (dataset.manifest.modelDevelopmentEligible !== true ||
        dataset.manifest.clinicalUseEligible !== false || !publicKeyPem ||
        !verifyDatasetManifestSignature(dataset.manifest, dataset.manifest.signature, publicKeyPem)) {
      throw new Error("Clinical training requires a valid institution-signed dataset manifest");
    }
  } else if (dataset.manifest.dataClass !== "synthetic" ||
      dataset.manifest.modelDevelopmentEligible !== true || dataset.manifest.clinicalUseEligible !== false) {
    throw new Error("Training data class is not supported");
  }
}
function modelArtifactDigest(model) {
  return sha256(canonicalJson(model));
}

/**
 * Generates an offline candidate only. No production deployment or promotion path exists.
 * Clinical candidates remain blocked pending external validation and governance approval.
 */
export async function runCandidateTrainingCycle({
  dataset, baselineModel = null, acceptancePolicy, trainingOptions = {},
  institutionalDatasetPublicKeyPem = null, evaluateBootstrapReplicates = 1000, onCandidate = null
}) {
  validateDatasetForTraining(dataset, institutionalDatasetPublicKeyPem);
  assertAcceptancePolicy(acceptancePolicy);
  if (dataset.manifest.dataClass === "clinical" &&
      (acceptancePolicy.sensitivityComparisonMode !== "paired_baseline" || !baselineModel)) {
    throw new Error("Clinical candidate evaluation requires a predeclared baseline and paired sensitivity non-inferiority");
  }
  const { train, validation, test } = dataset.splits;
  const featureNames = dataset.manifest.featureNames;
  if (train.length < 20 || validation.length < 10 || test.length < acceptancePolicy.minimumTestSamples) {
    throw new Error("Dataset is too small for configured training and evaluation");
  }
  if (new Set([...train, ...validation, ...test].map(row => row.label)).size !== 2) {
    throw new Error("Frozen dataset must contain both binary classes");
  }
  const candidateBase = trainBinaryLogisticRegression({ ...trainingOptions, rows: train, featureNames });
  const validationLogits = validation.map(row => predictLogit(candidateBase, row.features));
  const calibration = fitTemperatureScaling(validationLogits, validation.map(row => row.label));
  const candidate = Object.freeze({
    ...candidateBase,
    calibration: Object.freeze({
      ...calibration, status: "offline_candidate_only",
      validationManifestHash: dataset.manifest.manifestHash
    })
  });
  const candidateEvaluation = evaluateModel(candidate, test);
  const baseline = baselineModel ?? createZeroBaseline(featureNames, train);
  if (baseline.featureNames.join("|") !== featureNames.join("|")) {
    throw new Error("Baseline feature schema differs from candidate feature schema");
  }
  const baselineEvaluation = evaluateModel(baseline, test);
  const labels = test.map(row => row.label);
  const sensitivityDelta = acceptancePolicy.sensitivityComparisonMode === "paired_baseline"
    ? pairedBootstrapLowerBound(
      candidateEvaluation.probabilities, baselineEvaluation.probabilities, labels, "sensitivity",
      { replicates: evaluateBootstrapReplicates, seed: 20261223 }
    )
    : null;
  const brierDelta = pairedBootstrapLowerBound(
    baselineEvaluation.probabilities, candidateEvaluation.probabilities, labels, "brierScore",
    { replicates: evaluateBootstrapReplicates, seed: 20261224 }
  );
  const metrics = candidateEvaluation.metrics;
  const checks = [
    check("minimum_test_samples", metrics.sampleCount >= acceptancePolicy.minimumTestSamples, metrics.sampleCount, acceptancePolicy.minimumTestSamples),
    check("minimum_positive_samples", metrics.positiveCount >= acceptancePolicy.minimumPositiveSamples, metrics.positiveCount, acceptancePolicy.minimumPositiveSamples),
    check("minimum_negative_samples", metrics.negativeCount >= acceptancePolicy.minimumNegativeSamples, metrics.negativeCount, acceptancePolicy.minimumNegativeSamples),
    check("minimum_sensitivity", metrics.sensitivity !== null && metrics.sensitivity >= acceptancePolicy.minimumSensitivity, metrics.sensitivity, acceptancePolicy.minimumSensitivity),
    check("minimum_auroc", metrics.auroc !== null && metrics.auroc >= acceptancePolicy.minimumAuroc, metrics.auroc, acceptancePolicy.minimumAuroc),
    check("maximum_brier_score", metrics.brierScore <= acceptancePolicy.maximumBrierScore, metrics.brierScore, acceptancePolicy.maximumBrierScore),
    check("maximum_ece", metrics.expectedCalibrationError <= acceptancePolicy.maximumEce, metrics.expectedCalibrationError, acceptancePolicy.maximumEce),
    check(
      "sensitivity_non_inferiority",
      acceptancePolicy.sensitivityComparisonMode === "absolute_only" ||
        (sensitivityDelta !== null &&
         sensitivityDelta.lowerBound > -acceptancePolicy.sensitivityNonInferiorityMargin),
      sensitivityDelta?.lowerBound ?? "not_applicable",
      acceptancePolicy.sensitivityComparisonMode === "absolute_only"
        ? "absolute_sensitivity_gate_only"
        : -acceptancePolicy.sensitivityNonInferiorityMargin
    ),
    check("brier_non_inferiority", brierDelta.lowerBound > -acceptancePolicy.brierNonInferiorityMargin,
      brierDelta.lowerBound, -acceptancePolicy.brierNonInferiorityMargin)
  ];
  const passed = checks.every(item => item.passed);
  const candidateRecord = Object.freeze({
    candidateId: randomUUID(), candidateVersion: "0.1.0-candidate",
    status: passed ? "offline_evaluation_passed_review_required" : "rejected",
    model: candidate, artifactSha256: modelArtifactDigest(candidate),
    datasetManifestHash: dataset.manifest.manifestHash, dataClass: dataset.manifest.dataClass,
    metrics, baselineMetrics: baselineEvaluation.metrics, pairedComparisons: { sensitivityDelta, brierDelta },
    acceptancePolicy: { ...acceptancePolicy }, checks, training: candidate.training,
    requiresIndependentReview: true, requiresClinicalGovernanceApproval: dataset.manifest.dataClass === "clinical",
    eligibleForClinicalUse: false, releaseAllowed: false, deploymentPerformed: false,
    createdAt: new Date().toISOString()
  });
  if (onCandidate) await onCandidate(candidateRecord);
  return candidateRecord;
}
