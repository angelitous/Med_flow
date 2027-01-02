const DOMAINS = Object.freeze({
  PATIENT_SAFETY: "patient_safety",
  OPERATIONAL: "operational",
  TECHNICAL: "technical",
  DATA_QUALITY: "data_quality",
  PRIVACY_SECURITY: "privacy_security"
});

const ACTIONS = Object.freeze({
  ACKNOWLEDGE_CASE: "acknowledge_case",
  ASSIGN_CASE: "assign_case",
  NOTIFY_OWNER: "notify_owner",
  MARK_FOR_REVIEW: "mark_for_review",
  CREATE_CORRECTION_DRAFT: "create_correction_draft",
  RETRY_IDEMPOTENT_INTEGRATION: "retry_idempotent_integration",
  REBUILD_NONCLINICAL_PROJECTION: "rebuild_nonclinical_projection",
  RESTART_ISOLATED_NONCLINICAL_WORKER: "restart_isolated_nonclinical_worker",
  ROLLBACK_APPROVED_CONFIGURATION: "rollback_approved_configuration",
  CLOSE_CASE: "close_case",
  MODIFY_CLINICAL_RECORD: "modify_clinical_record",
  CLINICAL_DECISION: "clinical_decision",
  MEDICATION_ORDER: "medication_order",
  TRIAGE_OVERRIDE: "triage_override",
  RESOURCE_ALLOCATION: "resource_allocation",
  PROCUREMENT_COMMIT: "procurement_commit",
  FINANCE_COMMIT: "finance_commit",
  SECURITY_CONTAINMENT: "security_containment",
  DELETE_SOURCE_DATA: "delete_source_data"
});

const SEVERITIES = new Set(["low", "moderate", "high", "critical", "unknown"]);
const MODES = new Set(["manual", "recommend", "adaptive"]);
const KNOWN_DOMAINS = new Set(Object.values(DOMAINS));
const KNOWN_ACTIONS = new Set(Object.values(ACTIONS));
const CASE_MANAGEMENT_ACTIONS = new Set([
  ACTIONS.ACKNOWLEDGE_CASE,
  ACTIONS.ASSIGN_CASE,
  ACTIONS.NOTIFY_OWNER,
  ACTIONS.MARK_FOR_REVIEW
]);
const DOMAIN_WORKFLOW_ACTIONS = new Set([
  ACTIONS.MODIFY_CLINICAL_RECORD,
  ACTIONS.CLINICAL_DECISION,
  ACTIONS.MEDICATION_ORDER,
  ACTIONS.TRIAGE_OVERRIDE,
  ACTIONS.RESOURCE_ALLOCATION,
  ACTIONS.PROCUREMENT_COMMIT,
  ACTIONS.FINANCE_COMMIT,
  ACTIONS.SECURITY_CONTAINMENT,
  ACTIONS.DELETE_SOURCE_DATA
]);
const TECHNICAL_ACTIONS = new Set([
  ACTIONS.RETRY_IDEMPOTENT_INTEGRATION,
  ACTIONS.REBUILD_NONCLINICAL_PROJECTION,
  ACTIONS.RESTART_ISOLATED_NONCLINICAL_WORKER,
  ACTIONS.ROLLBACK_APPROVED_CONFIGURATION,
  ACTIONS.CLOSE_CASE
]);
const MAX_AUTOMATIC_RETRIES = 3;

function decision(input, value, reason, extra = {}) {
  return Object.freeze({
    domain: input.domain,
    action: input.action,
    decision: value,
    commitAllowed: value === "execute",
    requiresHumanApproval: value === "approval_required" || value === "domain_workflow_required",
    requiresIndependentVerification: TECHNICAL_ACTIONS.has(input.action),
    policyVersion: typeof input.policy?.version === "string" ? input.policy.version : null,
    reasons: Object.freeze([reason]),
    ...extra
  });
}

function requirePolicy(input) {
  if (input.policy?.approved !== true ||
      typeof input.policy?.version !== "string" ||
      !input.policy.version.trim()) {
    return "POLICY_NOT_APPROVED";
  }
  if (!Array.isArray(input.policy.allowedActions) ||
      !input.policy.allowedActions.includes(input.action)) {
    return "ACTION_NOT_ALLOWLISTED";
  }
  return null;
}

function requireServiceAndSource(input) {
  if (input.actor?.serviceAuthorized !== true) return "SERVICE_IDENTITY_NOT_AUTHORIZED";
  if (input.source?.verified !== true || input.source?.fresh !== true) {
    return "SOURCE_NOT_FRESH_OR_VERIFIED";
  }
  if (typeof input.idempotencyKey !== "string" ||
      !input.idempotencyKey.trim() ||
      input.idempotencyKey.length > 128) {
    return "IDEMPOTENCY_KEY_REQUIRED";
  }
  return null;
}

/**
 * Deterministic authority gate for internal resolution actions.
 *
 * Call this only with server-resolved actor, policy and source facts.
 * Model confidence, prompt text and client-supplied permission claims are
 * intentionally not inputs to an authorization decision.
 *
 * The function does not execute an action. A caller must still invoke the
 * owning domain command inside an authorized transaction and persist audit,
 * idempotency and outbox records atomically.
 */
export function evaluateResolutionAction(input = {}) {
  if (!KNOWN_DOMAINS.has(input.domain)) {
    throw new TypeError("Unknown resolution domain");
  }
  if (!KNOWN_ACTIONS.has(input.action)) {
    throw new TypeError("Unknown resolution action");
  }

  const automationMode = input.automationMode ?? "manual";
  if (!MODES.has(automationMode)) {
    throw new TypeError("Invalid resolution automation mode");
  }

  const severity = input.severity ?? "unknown";
  if (!SEVERITIES.has(severity)) {
    throw new TypeError("Invalid resolution severity");
  }

  if (input.actor?.authorizationVerified !== true ||
      typeof input.actor.identity !== "string" ||
      !input.actor.identity.trim()) {
    return decision(input, "deny", "ACTOR_NOT_AUTHORIZED");
  }

  if (DOMAIN_WORKFLOW_ACTIONS.has(input.action)) {
    return decision(input, "domain_workflow_required", "ACTION_OUTSIDE_RESOLUTION_AUTHORITY");
  }

  if (CASE_MANAGEMENT_ACTIONS.has(input.action)) {
    if (input.domain === DOMAINS.PATIENT_SAFETY ||
        input.domain === DOMAINS.OPERATIONAL ||
        input.domain === DOMAINS.TECHNICAL ||
        input.domain === DOMAINS.DATA_QUALITY ||
        input.domain === DOMAINS.PRIVACY_SECURITY) {
      return decision(input, "execute", "AUTHORIZED_CASE_MANAGEMENT_ACTION", {
        requiresIndependentVerification: false
      });
    }
  }

  if (input.action === ACTIONS.CREATE_CORRECTION_DRAFT) {
    if (input.domain !== DOMAINS.DATA_QUALITY) {
      return decision(input, "deny", "CORRECTION_DRAFT_REQUIRES_DATA_QUALITY_DOMAIN");
    }
    return decision(input, "draft_only", "SOURCE_OF_TRUTH_MUTATION_NOT_PERMITTED", {
      commitAllowed: false,
      requiresHumanApproval: true,
      requiresIndependentVerification: false
    });
  }

  if (input.domain === DOMAINS.PATIENT_SAFETY) {
    return decision(input, "approval_required", "PATIENT_SAFETY_REQUIRES_HUMAN_LED_REVIEW");
  }
  if (input.domain === DOMAINS.PRIVACY_SECURITY) {
    return decision(input, "approval_required", "SECURITY_RESPONSE_REQUIRES_AUTHORIZED_HUMAN_OWNER");
  }
  if (input.domain === DOMAINS.DATA_QUALITY) {
    return decision(input, "deny", "DATA_QUALITY_CANNOT_MUTATE_AUTHORITATIVE_SOURCE");
  }
  if (input.domain !== DOMAINS.TECHNICAL) {
    return decision(input, "deny", "ACTION_NOT_SUPPORTED_FOR_DOMAIN");
  }

  if (!TECHNICAL_ACTIONS.has(input.action)) {
    return decision(input, "deny", "ACTION_NOT_SUPPORTED_FOR_DOMAIN");
  }

  if (input.action === ACTIONS.CLOSE_CASE) {
    if (input.caseStatus !== "awaiting_verification" ||
        input.policy?.allowAutomaticCaseClosure !== true ||
        input.verification?.verified !== true ||
        input.verification?.independent !== true ||
        typeof input.verification.evidenceRef !== "string" ||
        !input.verification.evidenceRef.trim() ||
        !Number.isInteger(input.verification.consecutiveHealthyChecks) ||
        input.verification.consecutiveHealthyChecks < 2) {
      return decision(input, "approval_required", "INDEPENDENT_VERIFICATION_AND_TWO_HEALTHY_CHECKS_REQUIRED");
    }
  }

  if (automationMode === "manual") {
    return decision(input, "approval_required", "MANUAL_MODE_REQUIRES_HUMAN_EXECUTION");
  }
  if (automationMode === "recommend") {
    return decision(input, "recommend_only", "RECOMMEND_MODE_PROHIBITS_AUTOMATED_EXECUTION");
  }
  if (severity === "high" || severity === "critical" || severity === "unknown") {
    return decision(input, "approval_required", "SEVERITY_REQUIRES_HUMAN_APPROVAL");
  }

  const policyReason = requirePolicy(input);
  if (policyReason) return decision(input, "deny", policyReason);

  const sourceReason = requireServiceAndSource(input);
  if (sourceReason) {
    const value = sourceReason === "SOURCE_NOT_FRESH_OR_VERIFIED" ? "defer" : "deny";
    return decision(input, value, sourceReason);
  }

  if (input.action === ACTIONS.RETRY_IDEMPOTENT_INTEGRATION) {
    if (input.source.idempotent !== true) {
      return decision(input, "deny", "RETRY_TARGET_NOT_VERIFIED_IDEMPOTENT");
    }
    const retryCount = input.source.retryCount;
    const configuredMaximum = input.policy.maxAutomaticRetries;
    if (!Number.isInteger(retryCount) || retryCount < 0 ||
        !Number.isInteger(configuredMaximum) || configuredMaximum < 1 ||
        configuredMaximum > MAX_AUTOMATIC_RETRIES) {
      return decision(input, "deny", "RETRY_POLICY_OR_COUNTER_INVALID");
    }
    if (retryCount >= configuredMaximum) {
      return decision(input, "defer", "AUTOMATIC_RETRY_LIMIT_REACHED");
    }
  }

  if (input.action === ACTIONS.REBUILD_NONCLINICAL_PROJECTION &&
      input.source.projectionKind !== "non_clinical") {
    return decision(input, "deny", "PROJECTION_MUST_BE_NONCLINICAL");
  }

  if (input.action === ACTIONS.RESTART_ISOLATED_NONCLINICAL_WORKER &&
      input.source.workloadClass !== "non_clinical_isolated") {
    return decision(input, "deny", "WORKER_MUST_BE_ISOLATED_AND_NONCLINICAL");
  }

  if (input.action === ACTIONS.ROLLBACK_APPROVED_CONFIGURATION &&
      input.source.rollbackTargetApproved !== true) {
    return decision(input, "deny", "ROLLBACK_TARGET_NOT_APPROVED");
  }

  return decision(input, "execute", "APPROVED_BOUNDED_TECHNICAL_ACTION", {
    commitAllowed: true
  });
}

export const RESOLUTION_DOMAINS = DOMAINS;
export const RESOLUTION_ACTIONS = ACTIONS;
