import { createHash } from "node:crypto";
import { validateDiagnosticEvidenceMaturityProjection } from "./diagnostic-maturity-gate.js";

const ALLOWED_REFERENCE_STANDARDS = Object.freeze([
  "histopathology", "microbiology", "validated_imaging_criteria", "operative_finding",
  "independent_expert_panel", "longitudinal_follow_up", "predefined_clinical_criteria"
]);
const OPAQUE_PATIENT_KEY = /^hmac-sha256:[a-f0-9]{64}$/;
const OPAQUE_REF = /^[a-z][a-z0-9_-]{1,31}:[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/i;
const SAFE_FEATURE_NAME = /^[a-z][a-z0-9_]{0,63}$/;
const IDENTIFIER_FEATURE = /(^|_)(patient|person|subject|member|medical_record|mrn|curp|nss|name|address|phone|email|birth_date|date_of_birth|encounter|record|account|document|insurance|policy)_?(id|number|key|ref)?$/i;

function validOpaqueRef(value) {
  return typeof value === "string" && OPAQUE_REF.test(value);
}

function sha256(value) {
  return createHash("sha256").update(String(value)).digest("hex");
}

function validDate(value) {
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}
function activeAt(record, instant) {
  const from = record.validFrom ? validDate(record.validFrom) : null;
  const until = record.validUntil ? validDate(record.validUntil) : null;
  if (record.validFrom && from === null) return false;
  if (record.validUntil && until === null) return false;
  return (from === null || from <= instant) && (until === null || until > instant);
}
function validFeatures(features) {
  if (!features || typeof features !== "object" || Array.isArray(features)) return false;
  const entries = Object.entries(features);
  return entries.length > 0 && entries.length <= 256 &&
    entries.every(([name, value]) =>
      SAFE_FEATURE_NAME.test(name) && !IDENTIFIER_FEATURE.test(name) && Number.isFinite(value)
    );
}

/**
 * Strict supervised-learning eligibility. A prediction, acceptance click, discharge
 * code or treating-team conclusion is not by itself an independently confirmed label.
 */
export function evaluateClinicalLearningEligibility(record, { snapshotAt = new Date().toISOString() } = {}) {
  const reasons = [];
  const snapshotTime = validDate(snapshotAt);
  if (snapshotTime === null) reasons.push("invalid_snapshot_time");
  if (!record || typeof record !== "object") return { eligible: false, reasons: ["invalid_record"] };

  if (record.dataClass !== "clinical") reasons.push("not_clinical_record");
  if (!validOpaqueRef(record.recordRef)) reasons.push("missing_opaque_record_reference");
  if (!validOpaqueRef(record.tenantRef)) reasons.push("invalid_tenant_reference");
  if (!validOpaqueRef(record.facilityRef)) reasons.push("invalid_facility_reference");
  if (!OPAQUE_PATIENT_KEY.test(record.patientPartitionKey ?? "")) reasons.push("invalid_patient_partition_key");
  if (!Array.isArray(record.sourceManifestRefs) || record.sourceManifestRefs.length === 0 ||
      record.sourceManifestRefs.some(ref => !validOpaqueRef(ref))) {
    reasons.push("source_manifest_provenance_missing_or_invalid");
  }

  const eligibility = record.learningEligibility ?? {};
  if (eligibility.status !== "eligible") reasons.push("learning_eligibility_not_approved");
  if (eligibility.useType !== "model_development") reasons.push("wrong_learning_use_type");

  const authorization = record.dataUseAuthorization ?? {};
  if (authorization.status !== "approved") reasons.push("data_use_not_approved");
  if (authorization.purpose !== "research") reasons.push("wrong_data_use_purpose");
  if (!validOpaqueRef(authorization.authorizationRef)) reasons.push("missing_data_use_authorization_reference");
  if (authorization.revokedAt && snapshotTime !== null) {
    const revokedAt = validDate(authorization.revokedAt);
    if (revokedAt === null || revokedAt <= snapshotTime) reasons.push("data_use_authorization_revoked");
  }
  if (snapshotTime !== null && !activeAt(authorization, snapshotTime)) {
    reasons.push("data_use_authorization_not_active_at_snapshot");
  }

  const privacy = record.privacyAssessment ?? {};
  if (privacy.status !== "approved") reasons.push("privacy_assessment_not_approved");
  if (!validOpaqueRef(privacy.assessmentRef)) reasons.push("missing_privacy_assessment_reference");
  if (!privacy.expiresAt) reasons.push("missing_privacy_assessment_expiry");
  if (snapshotTime !== null && privacy.expiresAt) {
    const expiresAt = validDate(privacy.expiresAt);
    if (expiresAt === null || expiresAt <= snapshotTime) reasons.push("privacy_assessment_expired");
  }

  const diagnosticMaturity = validateDiagnosticEvidenceMaturityProjection(
    record.diagnosticEvidenceMaturity, {
      snapshotAt, expectedSubjectPartitionKey: record.patientPartitionKey
    }
  );
  reasons.push(...diagnosticMaturity.reasons);

  const adjudication = record.adjudication ?? {};
  if (adjudication.verdict !== "confirmed_against_reference") reasons.push("label_not_reference_confirmed");
  if (!ALLOWED_REFERENCE_STANDARDS.includes(adjudication.referenceStandard)) {
    reasons.push("reference_standard_not_accepted");
  }
  if (adjudication.independentReviewer !== true) reasons.push("independent_review_missing");
  if (!validOpaqueRef(adjudication.adjudicationRef)) reasons.push("missing_adjudication_reference");

  if (!validFeatures(record.features)) reasons.push("invalid_feature_vector");
  if (!Number.isInteger(record.label) || ![0, 1].includes(record.label)) reasons.push("invalid_binary_label");
  if (!Number.isInteger(adjudication.referenceLabel) || ![0, 1].includes(adjudication.referenceLabel) ||
      adjudication.referenceLabel !== record.label) {
    reasons.push("training_label_does_not_match_adjudicated_reference");
  }

  const predictionTime = validDate(record.predictionAt);
  const featureTime = validDate(record.featuresAsOf);
  const outcomeTime = validDate(record.outcomeObservedAt);
  const adjudicationTime = validDate(adjudication.adjudicatedAt);
  if (predictionTime === null) reasons.push("invalid_prediction_timestamp");
  if (featureTime === null || (predictionTime !== null && featureTime > predictionTime)) {
    reasons.push("post_index_feature_leakage");
  }
  if (outcomeTime === null || (predictionTime !== null && outcomeTime <= predictionTime)) {
    reasons.push("outcome_not_observed_after_prediction");
  }
  if (adjudicationTime === null || (outcomeTime !== null && adjudicationTime < outcomeTime) ||
      (snapshotTime !== null && adjudicationTime > snapshotTime)) {
    reasons.push("adjudication_temporal_lineage_invalid");
  }
  if (snapshotTime !== null && outcomeTime !== null && outcomeTime > snapshotTime) {
    reasons.push("outcome_occurs_after_snapshot");
  }

  return {
    eligible: reasons.length === 0,
    reasons: [...new Set(reasons)].sort(),
    recordRefHash: validOpaqueRef(record.recordRef) ? sha256(record.recordRef) : null
  };
}

export function assertEligibleClinicalRecord(record, options) {
  const result = evaluateClinicalLearningEligibility(record, options);
  if (!result.eligible) {
    const error = new Error("Clinical record is not eligible for supervised model development");
    error.code = "CLINICAL_LEARNING_RECORD_INELIGIBLE";
    error.reasons = result.reasons;
    throw error;
  }
  return result;
}
