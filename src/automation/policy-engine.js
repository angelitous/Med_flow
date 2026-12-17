const ACTIONS = Object.freeze({
  READ: "read",
  ADMIN_REVERSIBLE: "admin_reversible",
  TASK_ROUTING: "task_routing",
  CLINICAL_DRAFT: "clinical_draft",
  CLINICAL_RECORD_COMMIT: "clinical_record_commit",
  CLINICAL_DECISION: "clinical_decision",
  MEDICATION_ORDER: "medication_order",
  RESOURCE_ALLOCATION: "resource_allocation",
  PROCUREMENT_COMMIT: "procurement_commit",
  FINANCE_COMMIT: "finance_commit"
});

const KNOWN_ACTIONS = new Set(Object.values(ACTIONS));

/**
 * Deterministic guardrail; not an authentication or clinical decision engine.
 * Build input only from server-verified identity, policy, source and attestation
 * records. Never pass raw client-supplied authorization flags to this function.
 *
 * "defer" is intentionally distinct from "approval_required": a human signature
 * cannot repair stale source data, missing idempotency or an unauthorized actor.
 */
export function evaluateAutomation(input = {}) {
  const {
    action,
    automationMode = "adaptive",
    policy = {},
    actor = {},
    source = {},
    idempotencyKey,
    humanApproval
  } = input;

  if (!KNOWN_ACTIONS.has(action)) {
    throw new TypeError(`Unknown automation action: ${action}`);
  }
  if (!["manual", "recommend", "adaptive"].includes(automationMode)) {
    throw new TypeError(`Invalid automation mode: ${automationMode}`);
  }

  const reasons = [];
  const result = (decision, extra = {}) => ({
    action,
    automationMode,
    decision,
    requiresHumanApproval: decision === "approval_required" ||
      decision === "recommend_only" ||
      decision === "draft_only",
    commitAllowed: false,
    reasons,
    ...extra
  });

  if (actor.authorizationVerified !== true || typeof actor.identity !== "string" || !actor.identity) {
    reasons.push("A server-verified actor identity and authorization context are required.");
    return result("deny");
  }

  if (action === ACTIONS.READ) {
    reasons.push("Read-only operation is within a verified caller access scope.");
    return result("execute");
  }

  if (automationMode === "manual") {
    reasons.push("Institution is configured for manual execution.");
    return result("approval_required");
  }

  if (action === ACTIONS.CLINICAL_DRAFT) {
    reasons.push("Clinical content may be generated only as an unapproved draft.");
    return result("draft_only");
  }

  if (action === ACTIONS.CLINICAL_DECISION || automationMode === "recommend") {
    reasons.push("This mode permits recommendations but not automated execution of the proposed action.");
    return result("recommend_only");
  }

  if (action === ACTIONS.CLINICAL_RECORD_COMMIT || action === ACTIONS.MEDICATION_ORDER) {
    if (
      humanApproval?.verified === true &&
      humanApproval?.approved === true &&
      humanApproval?.authorizedClinician === true &&
      typeof humanApproval?.attestationId === "string" &&
      humanApproval.attestationId
    ) {
      reasons.push("An authorized clinician explicitly attested to this consequential clinical action.");
      return result("human_approved", {
        approvalRef: humanApproval.attestationId,
        commitAllowed: true
      });
    }
    reasons.push("An authorized clinician's explicit attestation is required.");
    return result("approval_required");
  }

  if (action === ACTIONS.ADMIN_REVERSIBLE) {
    if (policy.allowReversibleAdmin !== true) {
      reasons.push("Institution policy does not permit this reversible administrative automation.");
      return result("deny");
    }
    if (actor.serviceAuthorized !== true) {
      reasons.push("An authorized service identity is required.");
      return result("deny");
    }
    if (source.fresh !== true) {
      reasons.push("Source data is missing, stale or unverified; execution is deferred.");
      return result("defer");
    }
    if (typeof idempotencyKey !== "string" || !idempotencyKey.trim()) {
      reasons.push("A valid idempotency key is required.");
      return result("deny");
    }
    reasons.push("Reversible administrative action passed policy, identity, freshness and idempotency checks.");
    return result("execute", { commitAllowed: true });
  }

  if (action === ACTIONS.TASK_ROUTING) {
    if (policy.approvedWorkflow !== true) {
      reasons.push("Task routing requires an institution-approved workflow definition.");
      return result("deny");
    }
    if (actor.serviceAuthorized !== true) {
      reasons.push("Task routing requires an authorized service identity.");
      return result("deny");
    }
    if (source.fresh !== true) {
      reasons.push("Task routing is deferred because its source is missing, stale or unverified.");
      return result("defer");
    }
    if (typeof idempotencyKey !== "string" || !idempotencyKey.trim()) {
      reasons.push("Task routing requires a valid idempotency key.");
      return result("deny");
    }
    reasons.push("Approved workflow routing passed service identity, freshness and idempotency checks.");
    return result("execute", { commitAllowed: true });
  }

  if ([
    ACTIONS.RESOURCE_ALLOCATION,
    ACTIONS.PROCUREMENT_COMMIT,
    ACTIONS.FINANCE_COMMIT
  ].includes(action)) {
    if (
      humanApproval?.verified === true &&
      humanApproval?.approved === true &&
      humanApproval?.authorizedOwner === true &&
      typeof humanApproval?.attestationId === "string" &&
      humanApproval.attestationId
    ) {
      reasons.push("An authorized institutional owner explicitly approved this consequential action.");
      return result("human_approved", {
        approvalRef: humanApproval.attestationId,
        commitAllowed: true
      });
    }
    reasons.push("Resource, procurement and finance commitments require explicit approval by an authorized institutional owner.");
    return result("approval_required");
  }

  return result("deny");
}

export { ACTIONS as AUTOMATION_ACTIONS };
