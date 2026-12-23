const SHA256 = /^[a-f0-9]{64}$/;
const SUBJECT_PARTITION_KEY = /^hmac-sha256:[a-f0-9]{64}$/;

function parsedTime(value) {
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

function hasSafeDecisionSupportBoundary(value) {
  return value.clinicalConclusion === null &&
    value.probability === null &&
    value.probabilityStatus === "not_calibrated" &&
    value.diagnosisMutationPermitted === false &&
    value.autonomousClinicalActionPermitted === false &&
    value.eligibleForModelTraining === false;
}

/**
 * Reduce a complete diagnostic-evidence assessment to the minimum provenance
 * needed by the learning pipeline. Raw clinical evidence and source payloads
 * never enter the training record.
 */
export function projectDiagnosticEvidenceMaturity(assessment, { snapshotAt, expectedSubjectPartitionKey } = {}) {
  if (!assessment || typeof assessment !== "object" || Array.isArray(assessment)) {
    return { eligible: false, reasons: ["diagnostic_evidence_assessment_missing"], provenance: null };
  }
  if (assessment.maturityStatus !== "review_ready") {
    return { eligible: false, reasons: ["diagnostic_evidence_not_review_ready"], provenance: null };
  }
  if (!hasSafeDecisionSupportBoundary(assessment)) {
    return { eligible: false, reasons: ["diagnostic_evidence_boundary_invalid"], provenance: null };
  }
  if (!SUBJECT_PARTITION_KEY.test(assessment.subjectPartitionKey || "") ||
      !SUBJECT_PARTITION_KEY.test(expectedSubjectPartitionKey || "") ||
      assessment.subjectPartitionKey !== expectedSubjectPartitionKey) {
    return { eligible: false, reasons: ["diagnostic_evidence_subject_binding_invalid"], provenance: null };
  }
  const assessedAt = parsedTime(assessment.assessedAt);
  const approvedAt = parsedTime(assessment.policy?.approvedAt);
  const snapshotTime = parsedTime(snapshotAt);
  if (assessedAt === null || approvedAt === null || snapshotTime === null ||
      approvedAt > assessedAt || assessedAt > snapshotTime) {
    return { eligible: false, reasons: ["diagnostic_evidence_temporal_lineage_invalid"], provenance: null };
  }
  if (!SHA256.test(assessment.evidenceDigest || "") ||
      typeof assessment.policy?.version !== "string" || !assessment.policy.version.trim() ||
      typeof assessment.policy?.approvedBy !== "string" || !assessment.policy.approvedBy.trim()) {
    return { eligible: false, reasons: ["diagnostic_evidence_provenance_invalid"], provenance: null };
  }

  const provenance = Object.freeze({
    maturityStatus: "review_ready",
    subjectPartitionKey: assessment.subjectPartitionKey,
    evidenceDigest: assessment.evidenceDigest,
    policyVersion: assessment.policy.version,
    policyApprovedBy: assessment.policy.approvedBy,
    policyApprovedAt: assessment.policy.approvedAt,
    assessedAt: assessment.assessedAt,
    clinicalConclusion: null,
    probability: null,
    probabilityStatus: "not_calibrated",
    diagnosisMutationPermitted: false,
    autonomousClinicalActionPermitted: false,
    eligibleForModelTraining: false
  });
  return { eligible: true, reasons: [], provenance };
}

/** Revalidate the minimized, signed-manifest-bound provenance at dataset curation. */
export function validateDiagnosticEvidenceMaturityProjection(value, { snapshotAt, expectedSubjectPartitionKey } = {}) {
  const reasons = [];
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { eligible: false, reasons: ["diagnostic_evidence_maturity_missing"] };
  }
  if (value.maturityStatus !== "review_ready") reasons.push("diagnostic_evidence_not_review_ready");
  if (!SUBJECT_PARTITION_KEY.test(value.subjectPartitionKey || "") ||
      !SUBJECT_PARTITION_KEY.test(expectedSubjectPartitionKey || "") ||
      value.subjectPartitionKey !== expectedSubjectPartitionKey) {
    reasons.push("diagnostic_evidence_subject_binding_invalid");
  }
  if (!SHA256.test(value.evidenceDigest || "")) reasons.push("diagnostic_evidence_digest_invalid");
  if (typeof value.policyVersion !== "string" || !value.policyVersion.trim() ||
      typeof value.policyApprovedBy !== "string" || !value.policyApprovedBy.trim()) {
    reasons.push("diagnostic_evidence_policy_provenance_missing");
  }
  if (!hasSafeDecisionSupportBoundary(value)) reasons.push("diagnostic_evidence_boundary_invalid");

  const assessedAt = parsedTime(value.assessedAt);
  const approvedAt = parsedTime(value.policyApprovedAt);
  const snapshotTime = parsedTime(snapshotAt);
  if (assessedAt === null || approvedAt === null || snapshotTime === null ||
      approvedAt > assessedAt || assessedAt > snapshotTime) {
    reasons.push("diagnostic_evidence_temporal_lineage_invalid");
  }
  return { eligible: reasons.length === 0, reasons: [...new Set(reasons)].sort() };
}
