import { isStrictIsoTimestamp } from "../clinical-intelligence/physiologic-monitoring-contract.js";
import { getDatasetRegistryEntry } from "./dataset-registry.js";

const OPAQUE_REF = /^[a-z][a-z0-9_-]{1,31}:[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/i;
const OUTCOME_STATES = new Set([
  "positive_candidate", "negative_candidate", "censored", "competing_event", "indeterminate"
]);

function isOpaqueRef(value) {
  return typeof value === "string" && OPAQUE_REF.test(value);
}
function nonEmpty(value) {
  return typeof value === "string" && value.trim().length > 0;
}
function isPositiveInteger(value) {
  return Number.isSafeInteger(value) && value > 0;
}
function parseTime(value, label, errors) {
  if (!isStrictIsoTimestamp(value)) {
    errors.push("invalid_timestamp:" + label);
    return null;
  }
  return Date.parse(value);
}

/**
 * Research protocol validator only. Inclusion in this registry does not generate labels,
 * establish clinical validity, authorize data access, or permit model training/release.
 */
export function validatePhysiologicTargetRegistry(registry, datasetRegistry) {
  const errors = [];
  if (!registry || registry.schemaVersion !== "medflow.physiologic-target-registry.v1" ||
      !isOpaqueRef(registry.registryId) || !isPositiveInteger(registry.revision) ||
      !isStrictIsoTimestamp(registry.recordedAt) || registry.status !== "protocol_design_only" ||
      !Array.isArray(registry.targets) || registry.targets.length !== 4 ||
      registry.labelGenerationEnabled !== false || registry.modelTrainingEligible !== false ||
      registry.clinicalUseEligible !== false || registry.releaseAllowed !== false) {
    return { valid: false, errors: ["invalid_physiologic_target_registry_root"] };
  }

  const binding = registry.datasetBinding;
  try {
    const dataset = getDatasetRegistryEntry(datasetRegistry, binding?.datasetId, binding?.datasetVersion);
    if (!dataset.permittedPurposes.includes("scientific_research")) errors.push("dataset_not_permitted_for_scientific_research");
    if (binding.sourceSelectionRequired !== true || binding.acquisitionStatus !== "not_acquired" ||
        binding.mappingStatus !== "unverified") errors.push("dataset_binding_must_remain_blocked");
  } catch {
    errors.push("target_dataset_version_not_registered");
  }

  const cohort = registry.cohortDefinition;
  if (!cohort || !/^[a-z][a-z0-9-]{1,63}$/.test(cohort.cohortId || "") ||
      !nonEmpty(cohort.version) || cohort.status !== "proposed_requires_clinical_review" ||
      cohort.careSetting !== "adult_emergency_department" || cohort.minimumAgeYears !== 18 ||
      cohort.monitoredBedRequired !== true || cohort.roomedAtMappingStatus !== "unverified" ||
      cohort.triageMappingStatus !== "unverified" ||
      cohort.measurementWindowSemanticsStatus !== "unverified" ||
      cohort.cohortExecutionEligible !== false || cohort.assessmentWindowSeconds !== 900 ||
      cohort.predictionHorizonSeconds !== 5400 || cohort.indexTimeDefinition !== "assessment_end" ||
      cohort.featureWindow?.definition !== "[assessmentStartAt,indexAt)" ||
      cohort.outcomeWindow?.definition !== "(indexAt,horizonEndAt]" ||
      cohort.initialStability?.sourceKind !== "Monitor" ||
      cohort.initialStability?.triageValuesRequired !== true ||
      cohort.initialStability?.assessmentWindowMustRemainStable !== true ||
      !Array.isArray(cohort.initialStability?.rules) || cohort.initialStability.rules.length !== 3 ||
      !Array.isArray(cohort.requiredMeasures) || cohort.requiredMeasures.length !== 3 ||
      !Array.isArray(cohort.dataMappingRequirements) || cohort.dataMappingRequirements.length < 3 ||
      cohort.missingnessPolicy?.rowLevelImputationForPrimaryCohort !== false ||
      !Array.isArray(cohort.censoringRules) || cohort.censoringRules.length < 4 ||
      cohort.negativeLabelPolicy !== "complete_horizon_and_approved_coverage_only") {
    errors.push("invalid_physiologic_cohort_definition");
  } else {
    const expected = [
      ["heart_rate", "<=", 110, "beats/min"],
      ["oxygen_saturation", ">=", 90, "%"],
      ["mean_arterial_pressure", ">=", 65, "mmHg"]
    ];
    const actual = cohort.initialStability.rules.map(rule =>
      [rule.measureCode, rule.operator, rule.threshold, rule.unit]
    );
    if (JSON.stringify(actual) !== JSON.stringify(expected)) errors.push("initial_stability_rules_mismatch");
  }

  const profiles = registry.analysisProfiles;
  const numeric = Array.isArray(profiles) ? profiles.find(item => item.profileId === "numeric_baseline") : null;
  const multimodal = Array.isArray(profiles) ? profiles.find(item => item.profileId === "multimodal_waveform_candidate") : null;
  if (!numeric || numeric.status !== "protocol_only" || numeric.trainingEligible !== false ||
      !numeric.requiredModalities?.includes("numeric_vital_signs")) {
    errors.push("numeric_baseline_profile_invalid");
  }
  if (!multimodal || multimodal.status !== "blocked_not_implemented" ||
      multimodal.trainingEligible !== false ||
      !multimodal.requiredModalities?.includes("ECG_waveform") ||
      !multimodal.requiredModalities?.includes("PPG_waveform")) {
    errors.push("multimodal_waveform_profile_must_remain_blocked");
  }

  const seen = new Set();
  const primary = [];
  for (const target of registry.targets) {
    if (!target || !/^[a-z][a-z0-9-]{1,63}$/.test(target.targetId || "") ||
        seen.has(target.targetId) || !nonEmpty(target.version) || !nonEmpty(target.name) ||
        !nonEmpty(target.measureCode) || !nonEmpty(target.unit) ||
        !["<", "<=", ">", ">="].includes(target.operator) ||
        !Number.isFinite(target.threshold) || target.predictionHorizonSeconds !== 5400 ||
        target.sourceKind !== "Monitor" || target.labelGenerationEnabled !== false) {
      errors.push("invalid_physiologic_target:" + String(target?.targetId ?? "unknown"));
      continue;
    }
    seen.add(target.targetId);
    if (target.status === "proposed_research_only") {
      if (target.outcomeKind !== "future_measurement_threshold_crossing" || target.isComposite !== false) {
        errors.push("primary_target_must_be_independent_threshold_event:" + target.targetId);
      }
      primary.push(target);
    } else if (target.status !== "blocked_not_enabled" ||
        target.targetId !== "modified-mews-four-90m" ||
        target.interpretation !== "not_equivalent_to_full_MEWS") {
      errors.push("unsupported_target_status:" + target.targetId);
    }
  }
  const primaryCodes = primary.map(target => target.measureCode).sort().join("|");
  if (primary.length !== 3 ||
      primaryCodes !== ["heart_rate", "mean_arterial_pressure", "oxygen_saturation"].sort().join("|")) {
    errors.push("three_separate_primary_targets_required");
  }

  const reference = registry.methodologicalReference;
  if (!reference || reference.studyId !== "vitalml-2023" ||
      reference.doi !== "10.1038/s41746-023-00803-0" ||
      reference.role !== "methodological_template_not_external_validation") {
    errors.push("vitalml_methodological_reference_missing");
  }
  const split = registry.splitPolicy;
  if (!split || split.patientGrouping !== "hmac_patient_partition_key" ||
      split.rowLevelSplitAllowed !== false || split.crossPatientCalendarTimeHoldoutAllowed !== false ||
      split.allVisitsForOnePatientMustRemainInOneSplit !== true) {
    errors.push("invalid_patient_level_split_policy");
  }

  return { valid: errors.length === 0, errors: [...new Set(errors)].sort() };
}

export function getPhysiologicTargetDefinition(registry, targetId, datasetRegistry) {
  const validation = validatePhysiologicTargetRegistry(registry, datasetRegistry);
  if (!validation.valid) throw new Error("Physiologic target registry invalid: " + validation.errors.join(","));
  const target = registry.targets.find(item => item.targetId === targetId);
  if (!target) throw new Error("Physiologic target is not registered");
  return target;
}

/**
 * Checks index-time, measurement interval and follow-up provenance only.
 * It deliberately never compares values with thresholds or creates a label.
 */
export function validatePhysiologicTargetTimeEnvelope(envelope, cohort, target) {
  const errors = [];
  if (!envelope || !cohort || !target || !OUTCOME_STATES.has(envelope.outcomeState)) {
    return { valid: false, errors: ["invalid_target_time_envelope_root"], label: null, labelGenerationPerformed: false };
  }
  const roomedAt = parseTime(envelope.roomedAt, "roomedAt", errors);
  const assessmentStart = parseTime(envelope.assessmentStartAt, "assessmentStartAt", errors);
  const assessmentEnd = parseTime(envelope.assessmentEndAt, "assessmentEndAt", errors);
  const indexAt = parseTime(envelope.indexAt, "indexAt", errors);
  const horizonEnd = parseTime(envelope.horizonEndAt, "horizonEndAt", errors);
  if ([roomedAt, assessmentStart, assessmentEnd, indexAt, horizonEnd].some(value => value === null)) {
    return { valid: false, errors: [...new Set(errors)].sort(), label: null, labelGenerationPerformed: false };
  }
  if (assessmentStart < roomedAt) errors.push("assessment_starts_before_roomed_time");
  if (assessmentEnd - assessmentStart !== cohort.assessmentWindowSeconds * 1000) errors.push("assessment_window_duration_mismatch");
  if (indexAt !== assessmentEnd) errors.push("index_time_must_equal_assessment_end");
  if (horizonEnd - indexAt !== target.predictionHorizonSeconds * 1000) errors.push("prediction_horizon_duration_mismatch");

  if (!Array.isArray(envelope.featureObservations) || !Array.isArray(envelope.outcomeObservations)) {
    errors.push("feature_and_outcome_observation_arrays_required");
    return { valid: false, errors: [...new Set(errors)].sort(), label: null, labelGenerationPerformed: false };
  }

  for (const [index, item] of envelope.featureObservations.entries()) {
    const observed = parseTime(item?.observedAt, "featureObservations[" + index + "].observedAt", errors);
    const recorded = parseTime(item?.recordedAt, "featureObservations[" + index + "].recordedAt", errors);
    const effectiveStart = parseTime(item?.effectiveWindowStartAt, "featureObservations[" + index + "].effectiveWindowStartAt", errors);
    const effectiveEnd = parseTime(item?.effectiveWindowEndAt, "featureObservations[" + index + "].effectiveWindowEndAt", errors);
    if ([observed, recorded, effectiveStart, effectiveEnd].some(value => value === null)) continue;
    if (observed >= indexAt || recorded > indexAt) errors.push("post_index_feature_leakage:" + index);
    if (effectiveStart >= effectiveEnd || effectiveEnd > indexAt) errors.push("feature_measurement_window_crosses_index:" + index);
  }

  for (const [index, item] of envelope.outcomeObservations.entries()) {
    const observed = parseTime(item?.observedAt, "outcomeObservations[" + index + "].observedAt", errors);
    const recorded = parseTime(item?.recordedAt, "outcomeObservations[" + index + "].recordedAt", errors);
    const effectiveStart = parseTime(item?.effectiveWindowStartAt, "outcomeObservations[" + index + "].effectiveWindowStartAt", errors);
    const effectiveEnd = parseTime(item?.effectiveWindowEndAt, "outcomeObservations[" + index + "].effectiveWindowEndAt", errors);
    if ([observed, recorded, effectiveStart, effectiveEnd].some(value => value === null)) continue;
    if (observed <= indexAt || observed > horizonEnd) errors.push("outcome_observation_outside_prediction_window:" + index);
    if (recorded < observed) errors.push("outcome_recorded_before_observation:" + index);
    if (effectiveStart <= indexAt || effectiveStart >= effectiveEnd || effectiveEnd > horizonEnd) {
      errors.push("outcome_measurement_window_crosses_prediction_boundary:" + index);
    }
  }

  if (envelope.outcomeState === "negative_candidate") {
    const followUp = parseTime(envelope.followUpObservedUntil, "followUpObservedUntil", errors);
    if (followUp === null || followUp < horizonEnd) errors.push("negative_outcome_not_fully_observed");
    if (envelope.outcomeCoverageValidated !== true) errors.push("negative_outcome_coverage_not_validated");
    if (envelope.outcomeObservations.length !== 0) errors.push("negative_candidate_contains_outcome_observations");
  }
  if (envelope.outcomeState === "positive_candidate" && envelope.outcomeObservations.length === 0) {
    errors.push("positive_candidate_missing_post_index_observations");
  }
  if ((envelope.outcomeState === "censored" || envelope.outcomeState === "competing_event") &&
      !nonEmpty(envelope.censoringReason)) {
    errors.push("censored_or_competing_candidate_requires_reason");
  }

  return {
    valid: errors.length === 0,
    errors: [...new Set(errors)].sort(),
    window: {
      assessmentStartAt: new Date(assessmentStart).toISOString(),
      indexAt: new Date(indexAt).toISOString(),
      horizonEndAt: new Date(horizonEnd).toISOString()
    },
    label: null,
    labelGenerationPerformed: false
  };
}
