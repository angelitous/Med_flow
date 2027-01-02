import test from "node:test";
import assert from "node:assert/strict";
import {
  evaluateResolutionAction,
  RESOLUTION_ACTIONS as A,
  RESOLUTION_DOMAINS as D
} from "../../src/resolution/resolution-policy.js";

const actor = {
  identity: "svc-resolution-test",
  authorizationVerified: true,
  serviceAuthorized: true
};

function technicalInput(overrides = {}) {
  return {
    domain: D.TECHNICAL,
    action: A.RETRY_IDEMPOTENT_INTEGRATION,
    severity: "low",
    automationMode: "adaptive",
    actor,
    policy: {
      approved: true,
      version: "policy-test-v1",
      allowedActions: [A.RETRY_IDEMPOTENT_INTEGRATION],
      maxAutomaticRetries: 3
    },
    source: {
      verified: true,
      fresh: true,
      idempotent: true,
      retryCount: 0
    },
    idempotencyKey: "resolution-test-001",
    ...overrides
  };
}

test("requires a server-verified actor identity", () => {
  const result = evaluateResolutionAction(technicalInput({
    actor: { identity: "unverified", authorizationVerified: false, serviceAuthorized: true }
  }));
  assert.equal(result.decision, "deny");
  assert.equal(result.commitAllowed, false);
  assert.equal(result.reasons[0], "ACTOR_NOT_AUTHORIZED");
});

test("rejects unknown domains, actions, modes and severity values", () => {
  assert.throws(() => evaluateResolutionAction({ domain: "other", action: A.ACKNOWLEDGE_CASE }), /Unknown resolution domain/);
  assert.throws(() => evaluateResolutionAction({ domain: D.TECHNICAL, action: "shell" }), /Unknown resolution action/);
  assert.throws(() => evaluateResolutionAction(technicalInput({ automationMode: "autonomous" })), /Invalid resolution automation mode/);
  assert.throws(() => evaluateResolutionAction(technicalInput({ severity: "extreme" })), /Invalid resolution severity/);
});

test("authenticated case-management operations are bounded to the requested case", () => {
  for (const domain of Object.values(D)) {
    const result = evaluateResolutionAction({
      domain,
      action: A.ACKNOWLEDGE_CASE,
      actor
    });
    assert.equal(result.decision, "execute");
    assert.equal(result.requiresIndependentVerification, false);
  }
});

test("patient-safety cases cannot enter the technical remediation executor", () => {
  const result = evaluateResolutionAction({
    domain: D.PATIENT_SAFETY,
    action: A.RETRY_IDEMPOTENT_INTEGRATION,
    severity: "low",
    automationMode: "adaptive",
    actor
  });
  assert.equal(result.decision, "approval_required");
  assert.equal(result.commitAllowed, false);
  assert.equal(result.reasons[0], "PATIENT_SAFETY_REQUIRES_HUMAN_LED_REVIEW");
});

test("patient-safety cases cannot be automatically closed", () => {
  const result = evaluateResolutionAction({
    domain: D.PATIENT_SAFETY,
    action: A.CLOSE_CASE,
    severity: "low",
    automationMode: "adaptive",
    actor,
    caseStatus: "awaiting_verification",
    policy: { approved: true, version: "p1", allowedActions: [A.CLOSE_CASE], allowAutomaticCaseClosure: true },
    source: { verified: true, fresh: true },
    verification: { verified: true, independent: true, evidenceRef: "urn:test:verification", consecutiveHealthyChecks: 4 },
    idempotencyKey: "close-1"
  });
  assert.notEqual(result.decision, "execute");
  assert.equal(result.commitAllowed, false);
});

test("clinical, triage, medication, resource and security actions leave this engine", () => {
  const actions = [
    A.MODIFY_CLINICAL_RECORD,
    A.CLINICAL_DECISION,
    A.MEDICATION_ORDER,
    A.TRIAGE_OVERRIDE,
    A.RESOURCE_ALLOCATION,
    A.PROCUREMENT_COMMIT,
    A.FINANCE_COMMIT,
    A.SECURITY_CONTAINMENT,
    A.DELETE_SOURCE_DATA
  ];
  for (const action of actions) {
    const result = evaluateResolutionAction({
      domain: D.TECHNICAL,
      action,
      severity: "low",
      automationMode: "adaptive",
      actor
    });
    assert.equal(result.decision, "domain_workflow_required", action);
    assert.equal(result.commitAllowed, false, action);
  }
});

test("data-quality correction can only be drafted, never committed", () => {
  const result = evaluateResolutionAction({
    domain: D.DATA_QUALITY,
    action: A.CREATE_CORRECTION_DRAFT,
    actor
  });
  assert.equal(result.decision, "draft_only");
  assert.equal(result.commitAllowed, false);
  assert.equal(result.requiresHumanApproval, true);
});

test("data-quality cases cannot mutate an authoritative source", () => {
  const result = evaluateResolutionAction({
    domain: D.DATA_QUALITY,
    action: A.RETRY_IDEMPOTENT_INTEGRATION,
    severity: "low",
    automationMode: "adaptive",
    actor
  });
  assert.equal(result.decision, "deny");
  assert.equal(result.reasons[0], "DATA_QUALITY_CANNOT_MUTATE_AUTHORITATIVE_SOURCE");
});

test("privacy and security cases require an authorized human response owner", () => {
  const result = evaluateResolutionAction({
    domain: D.PRIVACY_SECURITY,
    action: A.SECURITY_CONTAINMENT,
    severity: "low",
    automationMode: "adaptive",
    actor
  });
  assert.equal(result.decision, "domain_workflow_required");
  assert.equal(result.commitAllowed, false);
});

test("technical retry requires a fresh verified idempotent source and scoped service identity", () => {
  const success = evaluateResolutionAction(technicalInput());
  assert.equal(success.decision, "execute");
  assert.equal(success.commitAllowed, true);

  const stale = evaluateResolutionAction(technicalInput({
    source: { verified: true, fresh: false, idempotent: true, retryCount: 0 }
  }));
  assert.equal(stale.decision, "defer");

  const notIdempotent = evaluateResolutionAction(technicalInput({
    source: { verified: true, fresh: true, idempotent: false, retryCount: 0 }
  }));
  assert.equal(notIdempotent.decision, "deny");

  const unauthorizedService = evaluateResolutionAction(technicalInput({
    actor: { identity: actor.identity, authorizationVerified: true, serviceAuthorized: false }
  }));
  assert.equal(unauthorizedService.decision, "deny");
});

test("automatic retries stop at the institution-approved maximum, capped at three", () => {
  const exhausted = evaluateResolutionAction(technicalInput({
    source: { verified: true, fresh: true, idempotent: true, retryCount: 3 }
  }));
  assert.equal(exhausted.decision, "defer");
  assert.equal(exhausted.reasons[0], "AUTOMATIC_RETRY_LIMIT_REACHED");

  const excessivePolicy = evaluateResolutionAction(technicalInput({
    policy: {
      approved: true,
      version: "p1",
      allowedActions: [A.RETRY_IDEMPOTENT_INTEGRATION],
      maxAutomaticRetries: 9
    }
  }));
  assert.equal(excessivePolicy.decision, "deny");
});

test("high, critical or unknown severity requires human approval", () => {
  for (const severity of ["high", "critical", "unknown"]) {
    const result = evaluateResolutionAction(technicalInput({ severity }));
    assert.equal(result.decision, "approval_required", severity);
    assert.equal(result.commitAllowed, false, severity);
  }
});

test("manual and recommendation modes never commit a technical remediation", () => {
  const manual = evaluateResolutionAction(technicalInput({ automationMode: "manual" }));
  assert.equal(manual.decision, "approval_required");
  assert.equal(manual.commitAllowed, false);

  const recommendation = evaluateResolutionAction(technicalInput({ automationMode: "recommend" }));
  assert.equal(recommendation.decision, "recommend_only");
  assert.equal(recommendation.commitAllowed, false);
});

test("a bounded action requires an approved policy and explicit action allow-list", () => {
  const notApproved = evaluateResolutionAction(technicalInput({
    policy: { approved: false, version: "p1", allowedActions: [A.RETRY_IDEMPOTENT_INTEGRATION], maxAutomaticRetries: 3 }
  }));
  assert.equal(notApproved.decision, "deny");
  assert.equal(notApproved.reasons[0], "POLICY_NOT_APPROVED");

  const notAllowed = evaluateResolutionAction(technicalInput({
    policy: { approved: true, version: "p1", allowedActions: [], maxAutomaticRetries: 3 }
  }));
  assert.equal(notAllowed.decision, "deny");
  assert.equal(notAllowed.reasons[0], "ACTION_NOT_ALLOWLISTED");
});

test("non-clinical projection rebuild rejects projections classified as clinical", () => {
  const valid = evaluateResolutionAction(technicalInput({
    action: A.REBUILD_NONCLINICAL_PROJECTION,
    policy: { approved: true, version: "p1", allowedActions: [A.REBUILD_NONCLINICAL_PROJECTION] },
    source: { verified: true, fresh: true, projectionKind: "non_clinical" }
  }));
  assert.equal(valid.decision, "execute");

  const invalid = evaluateResolutionAction(technicalInput({
    action: A.REBUILD_NONCLINICAL_PROJECTION,
    policy: { approved: true, version: "p1", allowedActions: [A.REBUILD_NONCLINICAL_PROJECTION] },
    source: { verified: true, fresh: true, projectionKind: "clinical" }
  }));
  assert.equal(invalid.decision, "deny");
  assert.equal(invalid.reasons[0], "PROJECTION_MUST_BE_NONCLINICAL");
});

test("worker restart requires an isolated non-clinical workload", () => {
  const valid = evaluateResolutionAction(technicalInput({
    action: A.RESTART_ISOLATED_NONCLINICAL_WORKER,
    policy: { approved: true, version: "p1", allowedActions: [A.RESTART_ISOLATED_NONCLINICAL_WORKER] },
    source: { verified: true, fresh: true, workloadClass: "non_clinical_isolated" }
  }));
  assert.equal(valid.decision, "execute");

  const invalid = evaluateResolutionAction(technicalInput({
    action: A.RESTART_ISOLATED_NONCLINICAL_WORKER,
    policy: { approved: true, version: "p1", allowedActions: [A.RESTART_ISOLATED_NONCLINICAL_WORKER] },
    source: { verified: true, fresh: true, workloadClass: "clinical_shared" }
  }));
  assert.equal(invalid.decision, "deny");
});

test("configuration rollback requires an institution-approved rollback target", () => {
  const invalid = evaluateResolutionAction(technicalInput({
    action: A.ROLLBACK_APPROVED_CONFIGURATION,
    policy: { approved: true, version: "p1", allowedActions: [A.ROLLBACK_APPROVED_CONFIGURATION] },
    source: { verified: true, fresh: true, rollbackTargetApproved: false }
  }));
  assert.equal(invalid.decision, "deny");
  assert.equal(invalid.reasons[0], "ROLLBACK_TARGET_NOT_APPROVED");
});

test("automatic closure requires awaiting-verification state and independent repeated evidence", () => {
  const base = technicalInput({
    action: A.CLOSE_CASE,
    caseStatus: "awaiting_verification",
    policy: {
      approved: true,
      version: "p1",
      allowedActions: [A.CLOSE_CASE],
      allowAutomaticCaseClosure: true
    },
    source: { verified: true, fresh: true },
    verification: {
      verified: true,
      independent: true,
      evidenceRef: "urn:medflow:test:verification",
      consecutiveHealthyChecks: 2
    }
  });
  assert.equal(evaluateResolutionAction(base).decision, "execute");

  const oneObservation = evaluateResolutionAction({
    ...base,
    verification: { ...base.verification, consecutiveHealthyChecks: 1 }
  });
  assert.equal(oneObservation.decision, "approval_required");

  const noIndependentReviewer = evaluateResolutionAction({
    ...base,
    verification: { ...base.verification, independent: false }
  });
  assert.equal(noIndependentReviewer.decision, "approval_required");

  const wrongState = evaluateResolutionAction({ ...base, caseStatus: "in_progress" });
  assert.equal(wrongState.decision, "approval_required");
});

test("model confidence is not an authorization input", () => {
  const baseline = evaluateResolutionAction(technicalInput());
  const claimedHighConfidence = evaluateResolutionAction({
    ...technicalInput(),
    modelOutput: { confidence: 1, recommendation: "execute" }
  });
  assert.deepEqual(claimedHighConfidence, baseline);
});
