import test from "node:test";
import assert from "node:assert/strict";
import {
  createPathwaySnapshot,
  evaluatePathway,
  evaluateSafetyHooks
} from "../../src/clinical-pathways/engine.js";
import {
  DEFAULT_HOOK_POLICIES,
  PATHWAY_STAGES,
  SAFETY_HOOKS
} from "../../src/clinical-pathways/catalog.js";

const safetyPolicy = (overrides = {}) => ({
  version: "institution-demo-safety/1.0.0",
  approvedBy: "synthetic-governance-reviewer",
  approvedAt: "2026-12-16T10:00:00Z",
  hooks: { ...DEFAULT_HOOK_POLICIES, ...overrides }
});

const pathwayDefinition = (transitions = PATHWAY_STAGES.slice(0, -1).map((stage, index) => ({
  from: stage.id,
  to: PATHWAY_STAGES[index + 1].id
}))) => ({
  version: "institution-demo-pathway/1.0.0",
  approvedBy: "synthetic-governance-reviewer",
  approvedAt: "2026-12-16T10:00:00Z",
  transitions
});

const evaluate = input => evaluatePathway({
  safetyInput: { identity: { verified: true }, allergy: { status: "known" } },
  safetyPolicyConfig: safetyPolicy(),
  pathwayDefinition: pathwayDefinition(),
  ...input
});

test("seven ordered stages and ten hooks", () => {
  assert.equal(PATHWAY_STAGES.length, 7);
  assert.equal(SAFETY_HOOKS.length, 10);
  assert.deepEqual(PATHWAY_STAGES.map(stage => stage.order), [1, 2, 3, 4, 5, 6, 7]);
});

test("safety evaluation requires complete approved and versioned policy", () => {
  assert.throws(() => evaluateSafetyHooks({}), /approved, versioned/);
  assert.throws(() => evaluateSafetyHooks({}, {
    ...safetyPolicy(),
    hooks: { identity: "warn" }
  }), /coverage mismatch/);
  assert.throws(() => evaluateSafetyHooks({}, {
    ...safetyPolicy(),
    hooks: { ...safetyPolicy().hooks, identity: "ignore" }
  }), /Invalid safety policy/);
});

test("all unavailable Safety Hook domains remain unknown, never silently negative", () => {
  const findings = evaluateSafetyHooks({}, safetyPolicy());
  const unknownHooks = new Set(findings.filter(item => item.status === "unknown").map(item => item.hook));
  assert.deepEqual(unknownHooks, new Set(SAFETY_HOOKS));
  assert.ok(findings.some(item => item.code === "IDENTITY_UNVERIFIED"));
  assert.ok(findings.some(item => item.code === "ALLERGY_STATUS_UNKNOWN"));
  assert.ok(findings.some(item => item.code === "DIAGNOSTIC_STATUS_UNKNOWN"));
  assert.ok(findings.some(item => item.code === "MEDICATION_STATUS_UNKNOWN"));
  assert.ok(!findings.some(item => item.code.includes("NO_ALLERGY")));
  assert.ok(findings.every(item => item.policyVersion === safetyPolicy().version));
});

test("critical results and deterioration produce findings", () => {
  const findings = evaluateSafetyHooks({
    diagnostic: { criticalResultPending: true },
    deterioration: { unacknowledged: true }
  }, safetyPolicy());
  assert.ok(findings.some(item => item.code === "CRITICAL_RESULT_PENDING"));
  assert.ok(findings.some(item => item.code === "DETERIORATION_UNACKNOWLEDGED"));
});

test("pathway applies block policy to safety findings", () => {
  const result = evaluate({
    currentStage: "admission",
    targetStage: "assessment",
    requiredEvidence: { assessment: ["note"] },
    completedEvidence: ["note"],
    safetyInput: { identity: { verified: false } },
    safetyPolicyConfig: safetyPolicy({ identity: "block" })
  });
  assert.equal(result.allowed, false);
  assert.equal(result.blockingFindings.length, 1);
  assert.equal(result.safetyFindings[0].policyVersion, safetyPolicy({ identity: "block" }).version);
});

test("confirm and escalate findings hold pathway until safety inputs are resolved", () => {
  for (const level of ["confirm", "escalate"]) {
    const result = evaluate({
      currentStage: "admission",
      targetStage: "assessment",
      requiredEvidence: { assessment: ["note"] },
      completedEvidence: ["note"],
      safetyInput: { identity: { verified: false } },
      safetyPolicyConfig: safetyPolicy({ identity: level })
    });
    assert.equal(result.allowed, false);
    assert.equal(result.requiresHumanReview, true);
    assert.equal(result.reviewFindings.length, 1);
  }
});

test("missing configured evidence prevents progression", () => {
  const result = evaluate({
    currentStage: "admission",
    targetStage: "assessment",
    requiredEvidence: { assessment: ["note"] }
  });
  assert.equal(result.allowed, false);
  assert.deepEqual(result.missingEvidence, ["note"]);
});

test("progression is allowed only when evidence is complete and safety findings are non-blocking", () => {
  const result = evaluate({
    currentStage: "admission",
    targetStage: "assessment",
    completedEvidence: ["note"],
    requiredEvidence: { assessment: ["note"] }
  });
  assert.equal(result.allowed, true);
  assert.equal(result.pathwayVersion, pathwayDefinition().version);
  assert.equal(result.safetyPolicyVersion, safetyPolicy().version);
});

test("default approved pathway disallows skipped forward stages", () => {
  assert.throws(() => evaluate({
    currentStage: "admission",
    targetStage: "treatment"
  }), /not defined by the approved pathway/);
});

test("institution may add a transition only through an explicit versioned pathway definition", () => {
  const transitions = [
    { from: "admission", to: "assessment" },
    { from: "admission", to: "diagnostic" }
  ];
  const result = evaluate({
    currentStage: "admission",
    targetStage: "diagnostic",
    pathwayDefinition: pathwayDefinition(transitions)
  });
  assert.equal(result.allowed, true);
});

test("pathway definition cannot be omitted or unversioned", () => {
  assert.throws(() => evaluatePathway({
    currentStage: "admission",
    targetStage: "assessment",
    safetyPolicyConfig: safetyPolicy()
  }), /pathway definition requires version/);
});

test("backward transitions require an explicit correction workflow", () => {
  assert.throws(() => evaluate({
    currentStage: "monitoring",
    targetStage: "assessment"
  }), /Backward transitions/);
});

test("pathway evaluation owns safety evaluation; caller-supplied findings cannot replace it", () => {
  const result = evaluate({
    currentStage: "admission",
    targetStage: "assessment",
    safetyInput: { identity: { verified: false } },
    safetyPolicyConfig: safetyPolicy({ identity: "block" }),
    safetyFindings: []
  });
  assert.equal(result.allowed, false);
  assert.equal(result.blockingFindings.length, 1);
});

test("snapshot is tenant and encounter scoped and requires a positive version", () => {
  assert.throws(() => createPathwaySnapshot({}), /required/);
  assert.throws(() => createPathwaySnapshot({
    tenantId: "demo",
    encounterId: "enc-1",
    patientReference: "synthetic-1",
    version: 0
  }), /positive integer/);
  assert.equal(createPathwaySnapshot({
    tenantId: "demo",
    encounterId: "enc-1",
    patientReference: "synthetic-1"
  }).stages.length, 7);
});
