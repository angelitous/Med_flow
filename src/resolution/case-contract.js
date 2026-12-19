const DOMAIN_EVENT_TYPES = Object.freeze({
  patient_safety: new Set(["adverse_event", "near_miss", "unsafe_condition"]),
  operational: new Set(["operational_issue", "handoff_failure", "service_delay"]),
  technical: new Set(["technical_incident", "integration_failure", "service_outage"]),
  data_quality: new Set(["data_quality_exception", "duplicate_record", "incomplete_record", "stale_record"]),
  privacy_security: new Set(["security_incident", "suspected_unauthorized_access", "data_disclosure"])
});

const DOMAINS = new Set(Object.keys(DOMAIN_EVENT_TYPES));
const SEVERITIES = new Set(["low", "moderate", "high", "critical", "unknown"]);
const VISIBILITY_MODES = new Set(["identified", "confidential"]);
const SOURCE_CHANNELS = new Set(["staff_ui", "authorized_monitor", "institutional_integration", "workflow_handoff"]);
const REPORT_KEYS = new Set([
  "domain", "event_type", "category_code", "summary", "reported_severity",
  "observed_at", "evidence_refs", "reporter_visibility", "source_channel"
]);
const CASE_STATUSES = new Set([
  "reported", "acknowledged", "triage_required", "triaged", "assigned",
  "in_progress", "awaiting_verification", "resolved", "closed",
  "blocked", "reopened", "cancelled", "superseded"
]);

const TRANSITIONS = Object.freeze({
  reported: new Set(["acknowledged", "triage_required", "cancelled"]),
  acknowledged: new Set(["triage_required", "triaged", "cancelled"]),
  triage_required: new Set(["triaged", "blocked"]),
  triaged: new Set(["assigned", "blocked", "cancelled"]),
  assigned: new Set(["assigned", "in_progress", "blocked"]),
  in_progress: new Set(["awaiting_verification", "blocked"]),
  awaiting_verification: new Set(["resolved", "reopened", "blocked"]),
  resolved: new Set(["closed", "reopened"]),
  closed: new Set(["reopened"]),
  blocked: new Set(["assigned", "in_progress", "cancelled"]),
  reopened: new Set(["triage_required", "triaged", "assigned"]),
  cancelled: new Set(["reopened"]),
  superseded: new Set()
});

function fail(code, message) {
  throw Object.assign(new TypeError(message), { code });
}

function isIsoDateTime(value) {
  if (typeof value !== "string") return false;
  const match = value.match(/^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(?:\.\d{1,3})?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [
    31, leapYear ? 29 : 28, 31, 30, 31, 30,
    31, 31, 30, 31, 30, 31
  ];
  if (day > daysInMonth[month - 1]) return false;
  return Number.isFinite(Date.parse(value));
}

function assertOpaqueEvidenceRef(value) {
  return typeof value === "string" &&
    /^urn:medflow:evidence:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

/**
 * Validates the minimum report envelope. Reporter identity, tenant, facility,
 * permissions and timestamps are resolved by the server, never trusted from
 * the report body. Free-text summaries must be screened and must not be sent
 * to general-purpose logs, event headers or model traces.
 */
export function validateResolutionReport(input = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    fail("INVALID_REPORT", "Resolution report must be an object");
  }

  for (const key of Object.keys(input)) {
    if (!REPORT_KEYS.has(key)) fail("UNKNOWN_REPORT_FIELD", "Unsupported report field: " + key);
  }
  for (const key of REPORT_KEYS) {
    if (!(key in input)) fail("MISSING_REPORT_FIELD", "Missing report field: " + key);
  }

  if (!DOMAINS.has(input.domain)) fail("INVALID_DOMAIN", "Unsupported resolution domain");
  if (!DOMAIN_EVENT_TYPES[input.domain].has(input.event_type)) {
    fail("EVENT_TYPE_DOMAIN_MISMATCH", "Event type is not valid for the selected domain");
  }
  if (typeof input.category_code !== "string" || !/^[a-z][a-z0-9_.-]{1,63}$/.test(input.category_code)) {
    fail("INVALID_CATEGORY_CODE", "Category code must be a normalized non-identifying code");
  }
  if (typeof input.summary !== "string" || input.summary.trim().length < 8 || input.summary.length > 280) {
    fail("INVALID_SUMMARY", "Summary must contain 8 to 280 characters");
  }
  if (!SEVERITIES.has(input.reported_severity)) {
    fail("INVALID_REPORTED_SEVERITY", "Reported severity is invalid");
  }
  if (!isIsoDateTime(input.observed_at)) {
    fail("INVALID_OBSERVED_AT", "observed_at must be an ISO 8601 timestamp with timezone");
  }
  if (!Array.isArray(input.evidence_refs) || input.evidence_refs.length > 20 ||
      input.evidence_refs.some(ref => !assertOpaqueEvidenceRef(ref))) {
    fail("INVALID_EVIDENCE_REFS", "Evidence must use at most 20 opaque MEDFLOW evidence references");
  }
  if (!VISIBILITY_MODES.has(input.reporter_visibility)) {
    fail("INVALID_REPORTER_VISIBILITY", "Reporter visibility must be identified or confidential");
  }
  if (!SOURCE_CHANNELS.has(input.source_channel)) {
    fail("INVALID_SOURCE_CHANNEL", "Unsupported report source channel");
  }

  return Object.freeze({
    domain: input.domain,
    event_type: input.event_type,
    category_code: input.category_code,
    summary: input.summary.trim(),
    reported_severity: input.reported_severity,
    observed_at: input.observed_at,
    evidence_refs: Object.freeze([...input.evidence_refs]),
    reporter_visibility: input.reporter_visibility,
    source_channel: input.source_channel,
    schema_version: "medflow.resolution-report.v1"
  });
}

/**
 * Determines whether a state transition is valid. Authorization is an input
 * from the server-side permission resolver; this function is not an IAM
 * substitute and never performs a database mutation.
 */
export function evaluateResolutionTransition(input = {}) {
  const {
    domain, currentStatus, targetStatus, expectedVersion, currentVersion,
    authorizationVerified, reasonCode, resolutionEvidenceRef,
    verification, safetyReview, actorType = "human"
  } = input;

  if (!DOMAINS.has(domain)) fail("INVALID_DOMAIN", "Unsupported resolution domain");
  if (!CASE_STATUSES.has(currentStatus) || !CASE_STATUSES.has(targetStatus)) {
    fail("INVALID_CASE_STATUS", "Unsupported case status");
  }
  if (authorizationVerified !== true) {
    return Object.freeze({ allowed: false, reason: "ACTOR_NOT_AUTHORIZED", nextVersion: null });
  }
  if (!Number.isInteger(expectedVersion) || !Number.isInteger(currentVersion) ||
      expectedVersion < 1 || currentVersion < 1 || expectedVersion !== currentVersion) {
    return Object.freeze({ allowed: false, reason: "STALE_CASE_VERSION", nextVersion: currentVersion });
  }
  if (typeof reasonCode !== "string" || !/^[a-z][a-z0-9_.-]{1,63}$/.test(reasonCode)) {
    return Object.freeze({ allowed: false, reason: "REASON_CODE_REQUIRED", nextVersion: null });
  }
  if (!TRANSITIONS[currentStatus].has(targetStatus)) {
    return Object.freeze({ allowed: false, reason: "INVALID_STATE_TRANSITION", nextVersion: null });
  }

  if (targetStatus === "resolved") {
    if (!assertOpaqueEvidenceRef(resolutionEvidenceRef) ||
        verification?.verified !== true ||
        verification?.independent !== true) {
      return Object.freeze({
        allowed: false,
        reason: "INDEPENDENT_RESOLUTION_VERIFICATION_REQUIRED",
        nextVersion: null
      });
    }
  }

  if (targetStatus === "closed" && domain === "patient_safety") {
    if (actorType !== "human" ||
        safetyReview?.authorizedReviewer !== true ||
        safetyReview?.independent !== true ||
        safetyReview?.effectivenessVerified !== true ||
        !assertOpaqueEvidenceRef(safetyReview?.evidenceRef)) {
      return Object.freeze({
        allowed: false,
        reason: "PATIENT_SAFETY_CLOSURE_REQUIRES_INDEPENDENT_SAFETY_REVIEW",
        nextVersion: null
      });
    }
  }

  if (targetStatus === "closed" && actorType !== "human") {
    if (domain !== "technical" || actorType !== "system" ||
        verification?.automaticClosureApproved !== true ||
        verification?.verified !== true ||
        verification?.independent !== true ||
        !assertOpaqueEvidenceRef(verification?.evidenceRef) ||
        !Number.isInteger(verification?.consecutiveHealthyChecks) ||
        verification.consecutiveHealthyChecks < 2) {
      return Object.freeze({
        allowed: false,
        reason: "AUTOMATIC_CLOSURE_NOT_APPROVED_OR_VERIFIED",
        nextVersion: null
      });
    }
  }

  return Object.freeze({
    allowed: true,
    reason: "TRANSITION_ALLOWED",
    fromStatus: currentStatus,
    toStatus: targetStatus,
    nextVersion: currentVersion + 1
  });
}

export const RESOLUTION_CASE_STATUSES = Object.freeze([...CASE_STATUSES]);
export const RESOLUTION_CASE_DOMAINS = Object.freeze([...DOMAINS]);
