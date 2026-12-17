import test from "node:test";
import assert from "node:assert/strict";
import {evaluateAutomation, AUTOMATION_ACTIONS} from "../../src/automation/policy-engine.js";

test("read-only operation can execute within authorization boundary", () => {
  assert.equal(evaluateAutomation({action: AUTOMATION_ACTIONS.READ, actor: {identity: "reader-1", authorizationVerified: true}}).decision, "execute");
});
test("clinical generation is draft-only and cannot be committed", () => {
  const result = evaluateAutomation({action: AUTOMATION_ACTIONS.CLINICAL_DRAFT, actor: {identity: "clinician-1", authorizationVerified: true}});
  assert.equal(result.decision, "draft_only");
  assert.equal(result.commitAllowed, false);
  assert.equal(result.requiresHumanApproval, true);
});
test("clinical decision support is recommendation-only", () => {
  const result = evaluateAutomation({action: AUTOMATION_ACTIONS.CLINICAL_DECISION, actor: {identity: "clinician-1", authorizationVerified: true}});
  assert.equal(result.decision, "recommend_only");
  assert.equal(result.commitAllowed, false);
});
test("clinical record commit requires authorized clinician attestation", () => {
  const denied = evaluateAutomation({action: AUTOMATION_ACTIONS.CLINICAL_RECORD_COMMIT, actor: {identity: "clinician-1", authorizationVerified: true}});
  assert.equal(denied.decision, "approval_required");
  const approved = evaluateAutomation({
    action: AUTOMATION_ACTIONS.CLINICAL_RECORD_COMMIT,
    actor: {identity: "clinician-1", authorizationVerified: true},
    humanApproval: {verified: true, approved: true, authorizedClinician: true, attestationId: "att-1"}
  });
  assert.equal(approved.decision, "human_approved");
  assert.equal(approved.commitAllowed, true);
});
test("reversible administrative automation requires every guard", () => {
  const baseline = {
    action: AUTOMATION_ACTIONS.ADMIN_REVERSIBLE,
    policy: {allowReversibleAdmin: true},
    actor: {identity: "svc-workflow", serviceAuthorized: true, authorizationVerified: true},
    source: {fresh: true},
    idempotencyKey: "idem-1"
  };
  assert.equal(evaluateAutomation(baseline).decision, "execute");
  assert.equal(evaluateAutomation({...baseline, source: {fresh: false}}).decision, "approval_required");
  assert.equal(evaluateAutomation({...baseline, idempotencyKey: undefined}).decision, "approval_required");
  assert.equal(evaluateAutomation({...baseline, actor: {identity: "svc", serviceAuthorized: false, authorizationVerified: true}}).decision, "approval_required");
  assert.equal(evaluateAutomation({...baseline, policy: {allowReversibleAdmin: false}}).decision, "approval_required");
});
test("task routing requires approved workflow, authorized identity and fresh source", () => {
  const input = {
    action: AUTOMATION_ACTIONS.TASK_ROUTING,
    policy: {approvedWorkflow: true},
    actor: {identity: "svc-workflow", serviceAuthorized: true, authorizationVerified: true},
    source: {fresh: true},
    idempotencyKey: "idem-task-1"
  };
  assert.equal(evaluateAutomation(input).decision, "execute");
  assert.equal(evaluateAutomation({...input, source: {fresh: false}}).decision, "approval_required");
});
test("resource and financial commitments require authorized human owner", () => {
  const input = {
    action: AUTOMATION_ACTIONS.PROCUREMENT_COMMIT,
    actor: {identity: "procurement-user", authorizationVerified: true},
    humanApproval: {verified: true, approved: true, authorizedOwner: true, attestationId: "approval-1"}
  };
  assert.equal(evaluateAutomation(input).decision, "human_approved");
  assert.equal(evaluateAutomation({...input, humanApproval: {verified: true, approved: true, attestationId: "approval-1"}}).decision, "approval_required");
});
test("manual mode prevents automatic execution", () => {
  assert.equal(evaluateAutomation({action: AUTOMATION_ACTIONS.READ, automationMode: "manual"}).decision, "approval_required");
});
test("unknown actions and modes fail closed", () => {
  assert.throws(() => evaluateAutomation({action: "arbitrary"}), /Unknown automation action/);
  assert.throws(() => evaluateAutomation({action: AUTOMATION_ACTIONS.READ, automationMode: "autonomous"}), /Invalid automation mode/);
});

test("recommend mode never executes administrative actions", () => {
  const result = evaluateAutomation({
    action: AUTOMATION_ACTIONS.ADMIN_REVERSIBLE,
    automationMode: "recommend",
    policy: {allowReversibleAdmin: true},
    actor: {identity: "svc", serviceAuthorized: true, authorizationVerified: true},
    source: {fresh: true},
    idempotencyKey: "idem-recommend"
  });
  assert.equal(result.decision, "recommend_only");
  assert.equal(result.commitAllowed, false);
});

test("unverified caller identity cannot execute read operations", () => {
  assert.equal(evaluateAutomation({
    action: AUTOMATION_ACTIONS.READ,
    actor: {identity: "untrusted"}
  }).decision, "deny");
});

test("medication order cannot proceed without authorized clinician attestation", () => {
  const result = evaluateAutomation({action: AUTOMATION_ACTIONS.MEDICATION_ORDER, actor: {identity: "clinician-1", authorizationVerified: true}});
  assert.equal(result.decision, "approval_required");
  assert.equal(result.commitAllowed, false);
});

test("unverified actor cannot generate a clinical draft", () => {
  assert.equal(evaluateAutomation({action: AUTOMATION_ACTIONS.CLINICAL_DRAFT}).decision, "deny");
});

test("unverified approval attestation cannot authorize clinical or procurement commit", () => {
  const clinical = evaluateAutomation({
    action: AUTOMATION_ACTIONS.CLINICAL_RECORD_COMMIT,
    actor: {identity: "clinician-1", authorizationVerified: true},
    humanApproval: {approved: true, authorizedClinician: true, attestationId: "spoofed"}
  });
  assert.equal(clinical.decision, "approval_required");
  const procurement = evaluateAutomation({
    action: AUTOMATION_ACTIONS.PROCUREMENT_COMMIT,
    actor: {identity: "owner-1", authorizationVerified: true},
    humanApproval: {approved: true, authorizedOwner: true, attestationId: "spoofed"}
  });
  assert.equal(procurement.decision, "approval_required");
});
