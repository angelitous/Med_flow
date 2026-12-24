import { createHash } from "node:crypto";

export const DIAGNOSTIC_EVIDENCE_DOMAINS = Object.freeze([
  "history",
  "physical_exam",
  "laboratory",
  "imaging",
  "pathology",
  "microbiology",
  "procedure",
  "longitudinal_follow_up",
  "treatment_response",
  "other"
]);

const DIRECTIONS = new Set(["supports", "opposes", "neutral"]);
const QUALITIES = new Set(["high", "moderate", "low", "unrated"]);
const QUALITY_RANK = Object.freeze({ high: 3, moderate: 2, low: 1, unrated: 0 });
const VERIFICATION_STATES = new Set(["verified", "unverified"]);
const RESULT_STATES = new Set(["final", "preliminary", "corrected", "entered_in_error"]);
const MATURITY_STATES = new Set([
  "not_assessable",
  "evidence_gathering",
  "discordant",
  "review_ready"
]);
const REF = /^[a-z][a-z0-9_-]{1,31}:[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/i;
const SUBJECT_PARTITION_KEY = /^hmac-sha256:[a-f0-9]{64}$/;
const CODE = /^[a-z][a-z0-9_-]{1,63}$/;

function assertObject(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(label + " must be an object");
  }
}

function assertString(value, label, pattern = null) {
  if (typeof value !== "string" || !value.trim() || (pattern && !pattern.test(value))) {
    throw new TypeError(label + " is invalid");
  }
}

function assertInteger(value, label, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new TypeError(label + " must be an integer between " + min + " and " + max);
  }
}

function parseIsoTimestamp(value, label) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value)
  ) {
    throw new TypeError(label + " must be an ISO 8601 timestamp with timezone");
  }
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) throw new TypeError(label + " is not a valid timestamp");
  return timestamp;
}

function validatePolicy(policy, asOfMs) {
  assertObject(policy, "policy");
  assertString(policy.version, "policy.version");
  assertString(policy.approvedBy, "policy.approvedBy");
  const approvedAtMs = parseIsoTimestamp(policy.approvedAt, "policy.approvedAt");
  if (approvedAtMs > asOfMs) throw new TypeError("policy.approvedAt cannot be after asOf");

  assertInteger(policy.minimumSupportiveEvidence, "policy.minimumSupportiveEvidence", 1, 100);
  assertInteger(policy.minimumDistinctSupportDomains, "policy.minimumDistinctSupportDomains", 1, DIAGNOSTIC_EVIDENCE_DOMAINS.length);
  assertInteger(policy.minimumIndependentSupportGroups, "policy.minimumIndependentSupportGroups", 1, 100);

  if (!Array.isArray(policy.requiredDomains) || policy.requiredDomains.length > DIAGNOSTIC_EVIDENCE_DOMAINS.length) {
    throw new TypeError("policy.requiredDomains must be an array of known evidence domains");
  }
  if (new Set(policy.requiredDomains).size !== policy.requiredDomains.length ||
      policy.requiredDomains.some(domain => !DIAGNOSTIC_EVIDENCE_DOMAINS.includes(domain))) {
    throw new TypeError("policy.requiredDomains contains duplicate or unsupported domains");
  }
  if (!["high", "moderate"].includes(policy.conflictQualityFloor)) {
    throw new TypeError("policy.conflictQualityFloor must be high or moderate");
  }

  assertObject(policy.maxAgeHoursByDomain, "policy.maxAgeHoursByDomain");
  for (const [domain, maxAgeHours] of Object.entries(policy.maxAgeHoursByDomain)) {
    if (!DIAGNOSTIC_EVIDENCE_DOMAINS.includes(domain)) {
      throw new TypeError("policy.maxAgeHoursByDomain contains an unknown domain");
    }
    assertInteger(maxAgeHours, "policy.maxAgeHoursByDomain." + domain, 1, 87600);
  }

  return {
    version: policy.version,
    approvedBy: policy.approvedBy,
    approvedAt: policy.approvedAt,
    minimumSupportiveEvidence: policy.minimumSupportiveEvidence,
    minimumDistinctSupportDomains: policy.minimumDistinctSupportDomains,
    minimumIndependentSupportGroups: policy.minimumIndependentSupportGroups,
    requiredDomains: [...policy.requiredDomains],
    conflictQualityFloor: policy.conflictQualityFloor,
    maxAgeHoursByDomain: { ...policy.maxAgeHoursByDomain }
  };
}

function validateEvidence(item, index) {
  assertObject(item, "evidence[" + index + "]");
  assertString(item.ref, "evidence[" + index + "].ref", REF);
  assertString(item.domain, "evidence[" + index + "].domain", CODE);
  if (!DIAGNOSTIC_EVIDENCE_DOMAINS.includes(item.domain)) {
    throw new TypeError("evidence[" + index + "].domain is unsupported");
  }
  if (!DIRECTIONS.has(item.direction)) throw new TypeError("evidence[" + index + "].direction is unsupported");
  if (!QUALITIES.has(item.quality)) throw new TypeError("evidence[" + index + "].quality is unsupported");
  assertString(item.independenceGroup, "evidence[" + index + "].independenceGroup", REF);
  assertString(item.sourceRef, "evidence[" + index + "].sourceRef", REF);
  assertString(item.sourceSystem, "evidence[" + index + "].sourceSystem", REF);
  if (!VERIFICATION_STATES.has(item.verification)) {
    throw new TypeError("evidence[" + index + "].verification is unsupported");
  }
  if (!RESULT_STATES.has(item.resultStatus)) {
    throw new TypeError("evidence[" + index + "].resultStatus is unsupported");
  }
  const observedAtMs = parseIsoTimestamp(item.observedAt, "evidence[" + index + "].observedAt");
  if (item.supersedesEvidenceRef != null) {
    assertString(item.supersedesEvidenceRef, "evidence[" + index + "].supersedesEvidenceRef", REF);
    if (item.supersedesEvidenceRef === item.ref) {
      throw new TypeError("evidence cannot supersede itself");
    }
  }
  if (item.resultStatus === "corrected" && !item.supersedesEvidenceRef) {
    throw new TypeError("corrected evidence requires supersedesEvidenceRef");
  }
  if (item.resultStatus !== "corrected" && item.supersedesEvidenceRef) {
    throw new TypeError("supersedesEvidenceRef is only valid for corrected evidence");
  }

  return { ...item, observedAtMs };
}

function digestEvidence(items, { subjectPartitionKey = null, policy, asOf } = {}) {
  const canonical = items
    .map(item => ({
      ref: item.ref,
      domain: item.domain,
      direction: item.direction,
      quality: item.quality,
      independenceGroup: item.independenceGroup,
      sourceRef: item.sourceRef,
      sourceSystem: item.sourceSystem,
      observedAt: item.observedAt,
      resultStatus: item.resultStatus,
      supersedesEvidenceRef: item.supersedesEvidenceRef ?? null
    }))
    .sort((a, b) => a.ref.localeCompare(b.ref));
  const policyPayload = policy ? {
    ...policy,
    requiredDomains: [...policy.requiredDomains].sort(),
    maxAgeHoursByDomain: Object.fromEntries(
      Object.entries(policy.maxAgeHoursByDomain).sort(([left], [right]) => left.localeCompare(right))
    )
  } : null;
  const payload = {
    schemaVersion: "medflow.diagnostic-evidence-maturity-digest.v1",
    subjectPartitionKey,
    assessedAt: asOf,
    policy: policyPayload,
    evidence: canonical
  };
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

/**
 * Evaluates the maturity and completeness of evidence around a clinician-owned
 * diagnostic hypothesis. This function never diagnoses, confirms, rules out,
 * calculates disease probability, orders tests, or authorizes model training.
 *
 * Policy thresholds are institution-approved governance parameters, not
 * universal clinical cut-offs. Evidence must be source-linked, verified,
 * final/corrected, temporally valid, and assessed under an approved policy.
 */
export function assessDiagnosticEvidenceMaturity({ evidence, policy, asOf, subjectPartitionKey = null }) {
  const asOfMs = parseIsoTimestamp(asOf, "asOf");
  const approvedPolicy = validatePolicy(policy, asOfMs);
  if (subjectPartitionKey !== null &&
      (typeof subjectPartitionKey !== "string" || !SUBJECT_PARTITION_KEY.test(subjectPartitionKey))) {
    throw new TypeError("subjectPartitionKey must be a bounded HMAC-SHA256 partition key");
  }
  if (!Array.isArray(evidence) || evidence.length > 500) {
    throw new TypeError("evidence must be an array containing at most 500 items");
  }

  const normalized = evidence.map(validateEvidence);
  const refs = normalized.map(item => item.ref);
  if (new Set(refs).size !== refs.length) throw new TypeError("evidence refs must be unique");

  const evidenceByRef = new Map(normalized.map(item => [item.ref, item]));
  const supersededBy = new Map();
  for (const item of normalized.filter(candidate => candidate.resultStatus === "corrected")) {
    const superseded = evidenceByRef.get(item.supersedesEvidenceRef);
    if (!superseded) {
      throw new TypeError("corrected evidence must reference an item in the same assessment");
    }
    if (
      item.domain !== superseded.domain ||
      item.sourceSystem !== superseded.sourceSystem ||
      item.independenceGroup !== superseded.independenceGroup
    ) {
      throw new TypeError("corrected evidence must preserve the source system, independence group and evidence domain");
    }
    if (item.observedAtMs <= superseded.observedAtMs) {
      throw new TypeError("corrected evidence must be later than the superseded evidence");
    }
    if (supersededBy.has(superseded.ref)) {
      throw new TypeError("evidence cannot have multiple corrections in the same assessment");
    }
    supersededBy.set(superseded.ref, item.ref);
  }
  const correctedRefs = new Set(supersededBy.keys());

  const excludedEvidence = [];
  const usable = [];
  for (const item of normalized) {
    let reason = null;
    if (correctedRefs.has(item.ref)) reason = "superseded_by_correction";
    else if (item.resultStatus === "entered_in_error") reason = "source_marked_entered_in_error";
    else if (item.verification !== "verified") reason = "source_not_verified";
    else if (item.resultStatus === "preliminary") reason = "result_not_final";
    else if (item.observedAtMs > asOfMs) reason = "evidence_after_assessment_time";
    else {
      const maximumAgeHours = approvedPolicy.maxAgeHoursByDomain[item.domain];
      if (maximumAgeHours != null &&
          asOfMs - item.observedAtMs > maximumAgeHours * 60 * 60 * 1000) {
        reason = "evidence_outside_policy_freshness_window";
      }
    }
    if (reason) excludedEvidence.push({ ref: item.ref, reason });
    else usable.push(item);
  }

  const supporting = usable.filter(item => item.direction === "supports");
  const opposing = usable.filter(item => item.direction === "opposes");
  const neutral = usable.filter(item => item.direction === "neutral");
  const requiredDomainsPresent = new Set(usable.map(item => item.domain));
  const missingDomains = approvedPolicy.requiredDomains.filter(domain => !requiredDomainsPresent.has(domain));
  const supportiveDomains = new Set(supporting.map(item => item.domain));
  const supportiveGroups = new Set(supporting.map(item => item.independenceGroup));
  const floor = QUALITY_RANK[approvedPolicy.conflictQualityFloor];
  const highQualitySupporting = supporting.filter(item => QUALITY_RANK[item.quality] >= floor);
  const highQualityOpposing = opposing.filter(item => QUALITY_RANK[item.quality] >= floor);
  const hasCrossGroupConflict = highQualitySupporting.some(support =>
    highQualityOpposing.some(oppose => support.independenceGroup !== oppose.independenceGroup)
  );
  const hasWithinGroupConflict = !hasCrossGroupConflict && highQualitySupporting.some(support =>
    highQualityOpposing.some(oppose => support.independenceGroup === oppose.independenceGroup)
  );

  const hasConflict = hasCrossGroupConflict || hasWithinGroupConflict;
  const supportThresholdMet =
    supporting.length >= approvedPolicy.minimumSupportiveEvidence &&
    supportiveDomains.size >= approvedPolicy.minimumDistinctSupportDomains &&
    supportiveGroups.size >= approvedPolicy.minimumIndependentSupportGroups;
  let maturityStatus;
  if (usable.length === 0) maturityStatus = "not_assessable";
  else if (hasConflict) maturityStatus = "discordant";
  else if (missingDomains.length > 0 || !supportThresholdMet) maturityStatus = "evidence_gathering";
  else maturityStatus = "review_ready";

  const nextAction = maturityStatus === "not_assessable"
    ? "verify_source_records"
    : maturityStatus === "discordant"
      ? "reconcile_discordant_evidence"
      : maturityStatus === "evidence_gathering"
        ? "collect_missing_evidence"
        : "clinician_review";

  return {
    schemaVersion: "1.0.0",
    assessedAt: asOf,
    subjectPartitionKey,
    policy: {
      version: approvedPolicy.version,
      approvedBy: approvedPolicy.approvedBy,
      approvedAt: approvedPolicy.approvedAt
    },
    maturityStatus,
    nextAction,
    reasonCodes: [
      ...(usable.length === 0 ? ["NO_VERIFIED_FINAL_EVIDENCE"] : []),
      ...(missingDomains.length ? ["REQUIRED_EVIDENCE_DOMAINS_MISSING"] : []),
      ...(!supportThresholdMet ? ["SUPPORT_EVIDENCE_THRESHOLD_NOT_MET"] : []),
      ...(hasCrossGroupConflict ? ["INDEPENDENT_EVIDENCE_DISCORDANCE"] : []),
      ...(hasWithinGroupConflict ? ["WITHIN_SOURCE_EVIDENCE_DISCORDANCE"] : [])
    ],
    evidenceSummary: {
      supplied: normalized.length,
      usable: usable.length,
      excluded: excludedEvidence.length,
      supporting: supporting.length,
      opposing: opposing.length,
      neutral: neutral.length,
      distinctSupportDomains: supportiveDomains.size,
      independentSupportGroups: supportiveGroups.size,
      highQualitySupporting: highQualitySupporting.length,
      highQualityOpposing: highQualityOpposing.length
    },
    missingDomains,
    usableEvidenceRefs: usable.map(item => item.ref).sort(),
    excludedEvidence: excludedEvidence.sort((a, b) => a.ref.localeCompare(b.ref)),
    evidenceDigest: digestEvidence(usable, { subjectPartitionKey, policy: approvedPolicy, asOf }),
    discordanceType: hasCrossGroupConflict
      ? "independent_sources"
      : hasWithinGroupConflict
        ? "within_source_group"
        : null,
    clinicalConclusion: null,
    probability: null,
    probabilityStatus: "not_calibrated",
    diagnosisMutationPermitted: false,
    autonomousClinicalActionPermitted: false,
    eligibleForModelTraining: false,
    requiresClinicianReview: maturityStatus === "discordant" || maturityStatus === "review_ready"
  };
}

export function compareDiagnosticEvidenceMaturity(previous, current) {
  assertObject(previous, "previous assessment");
  assertObject(current, "current assessment");
  if (!MATURITY_STATES.has(previous.maturityStatus) || !MATURITY_STATES.has(current.maturityStatus)) {
    throw new TypeError("both assessments must contain a supported maturityStatus");
  }
  if (!Array.isArray(previous.usableEvidenceRefs) || !Array.isArray(current.usableEvidenceRefs)) {
    throw new TypeError("both assessments must contain usableEvidenceRefs arrays");
  }
  const previousSubject = previous.subjectPartitionKey ?? null;
  const currentSubject = current.subjectPartitionKey ?? null;
  if (!SUBJECT_PARTITION_KEY.test(previousSubject || "") ||
      !SUBJECT_PARTITION_KEY.test(currentSubject || "") ||
      previousSubject !== currentSubject) {
    throw new TypeError("longitudinal assessments must refer to the same subject partition");
  }

  const previousRefs = new Set(previous.usableEvidenceRefs);
  const currentRefs = new Set(current.usableEvidenceRefs);
  const newlyIncludedEvidenceRefs = [...currentRefs].filter(ref => !previousRefs.has(ref)).sort();
  const noLongerIncludedEvidenceRefs = [...previousRefs].filter(ref => !currentRefs.has(ref)).sort();
  const statusChanged = previous.maturityStatus !== current.maturityStatus;
  const requiresClinicianReview =
    current.maturityStatus === "discordant" ||
    (statusChanged && current.maturityStatus === "review_ready") ||
    (noLongerIncludedEvidenceRefs.length > 0 && current.maturityStatus !== "review_ready");

  return {
    subjectPartitionKey: currentSubject,
    previousMaturityStatus: previous.maturityStatus,
    currentMaturityStatus: current.maturityStatus,
    statusChanged,
    newlyIncludedEvidenceRefs,
    noLongerIncludedEvidenceRefs,
    requiresClinicianReview,
    diagnosisMutationPermitted: false,
    eligibleForModelTraining: false
  };
}
