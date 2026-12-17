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

/** Deterministic guardrail; not a clinical decision engine. */
export function evaluateAutomation(input = {}) {
  const {action, automationMode = "adaptive", policy = {}, actor = {}, source = {}, idempotencyKey, humanApproval} = input;
  if (!KNOWN_ACTIONS.has(action)) throw new TypeError(`Unknown automation action: ${action}`);
  if (!["manual", "recommend", "adaptive"].includes(automationMode)) throw new TypeError(`Invalid automation mode: ${automationMode}`);

  const reasons = [];
  const result = (decision, extra = {}) => ({
    action, automationMode, decision,
    requiresHumanApproval: ["approval_required", "recommend_only"].includes(decision),
    reasons, ...extra
  });

  if (automationMode === "manual") {
    reasons.push("Institution is configured for manual execution.");
    return result("approval_required");
  }
  if (action === ACTIONS.READ) {
    reasons.push("Read-only operations may be automated within the caller's access scope.");
    return result("execute");
  }
  if (action === ACTIONS.CLINICAL_DRAFT) {
    reasons.push("Clinical content may be generated only as an unapproved draft.");
    return result("draft_only", {requiresHumanApproval: true, commitAllowed: false});
  }
  if (action === ACTIONS.CLINICAL_DECISION) {
    reasons.push("Clinical decisions are recommendations for an authorized clinician, never autonomous commands.");
    return result("recommend_only", {commitAllowed: false});
  }
  if (action === ACTIONS.CLINICAL_RECORD_COMMIT || action === ACTIONS.MEDICATION_ORDER) {
    if (humanApproval?.approved === true && humanApproval?.authorizedClinician === true && humanApproval?.attestationId && actor?.identity) {
      reasons.push("An authorized clinician explicitly attested to this consequential clinical action.");
      return result("human_approved", {approvalRef: humanApproval.attestationId, commitAllowed: true});
    }
    reasons.push("An authorized clinician's explicit attestation is required.");
    return result("approval_required", {commitAllowed: false});
  }
  if (action === ACTIONS.ADMIN_REVERSIBLE) {
    const checks = [
      [policy.allowReversibleAdmin === true, "Institution policy does not permit this reversible administrative automation."],
      [actor.serviceAuthorized === true && Boolean(actor.identity), "An authorized service identity is required."],
      [source.fresh === true, "Source data is missing, stale or unverified."],
      [Boolean(idempotencyKey), "An idempotency key is required."]
    ];
    const failed = checks.filter(([ok]) => !ok).map(([, reason]) => reason);
    if (failed.length) {
      reasons.push(...failed);
      return result("approval_required", {commitAllowed: false});
    }
    reasons.push("Reversible administrative action passed policy, identity, freshness and idempotency checks.");
    return result("execute", {commitAllowed: true});
  }
  if (action === ACTIONS.TASK_ROUTING) {
    if (policy.approvedWorkflow === true && actor.serviceAuthorized === true && actor.identity && source.fresh === true && idempotencyKey) {
      reasons.push("Approved workflow routing passed service identity, freshness and idempotency checks.");
      return result("execute", {commitAllowed: true});
    }
    reasons.push("Task routing requires an approved workflow, authorized service identity, fresh source and idempotency.");
    return result("approval_required", {commitAllowed: false});
  }
  if ([ACTIONS.RESOURCE_ALLOCATION, ACTIONS.PROCUREMENT_COMMIT, ACTIONS.FINANCE_COMMIT].includes(action)) {
    if (humanApproval?.approved === true && humanApproval?.authorizedOwner === true && humanApproval?.attestationId && actor?.identity) {
      reasons.push("An authorized institutional owner explicitly approved this consequential action.");
      return result("human_approved", {approvalRef: humanApproval.attestationId, commitAllowed: true});
    }
    reasons.push("Resource, procurement and finance commitments require explicit approval by an authorized institutional owner.");
    return result("approval_required", {commitAllowed: false});
  }
  return result("deny");
}
export { ACTIONS as AUTOMATION_ACTIONS };
