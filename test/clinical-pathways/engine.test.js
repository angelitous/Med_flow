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

const policy = (overrides = {}) => ({
  version: "institution-demo-policy/1.0.0",
  approvedBy: "synthetic-governance-reviewer",
  approvedAt: "2026-12-16T10:00:00Z",
  hooks: { ...DEFAULT_HOOK_POLICIES, ...overrides }
});

const evaluate = input => evaluatePathway({
  safetyPolicyVersion: policy().version,
  ...input
});

test("seven ordered stages and ten hooks", () => {
  assert.equal(PATHWAY_STAGES.length, 7);
  assert.equal(SAFETY_HOOKS.length, 10);
  assert.deepEqual(PATHWAY_STAGES.map(stage => stage.order), [1, 2, 3, 4, 5, 6, 7]);
});

test("safety evaluation requires a complete, approved and versioned policy", () => {
  assert.throws(() => evaluateSafetyHooks({}), /approved, versioned/);
  assert.throws(() => evaluateSafetyHooks({}, {
    ...policy(),
    hooks: { identity: "warn" }
  }), /coverage mismatch/);
  assert.throws(() => evaluateSafetyHooks({}, {
    ...policy(),
    hooks: { ...policy().hooks, identity: "ignore" }
  }), /Invalid safety policy/);
});

test("unknown identity/allergy remain unknown, never negative", () => {
  const findings = evaluateSafetyHooks({}, policy());
  assert.ok(findings.some(item => item.code === "IDENTITY_UNVERIFIED" && item.status === "unknown"));
  assert.ok(findings.some(item => item.code === "ALLERGY_STATUS_UNKNOWN" && item.status === "unknown"));
  assert.ok(!findings.some(item => item.code.includes("NO_ALLERGY")));
  assert.ok(findings.every(item => item.policyVersion === policy().version));
});

test("critical results and deterioration produce findings", () => {
  const findings = evaluateSafetyHooks({
    diagnostic: { criticalResultPending: true },
    deterioration: { unacknowledged: true }
  }, policy());
  assert.ok(findings.some(item => item.code === "CRITICAL_RESULT_PENDING"));
  assert.ok(findings.some(item => item.code === "DETERIORATION_UNACKNOWLEDGED"));
});

test("explicit institutional block policy prevents progression", () => {
  const findings = evaluateSafetyHooks(
    { identity: { verified: false } },
    policy({ identity: "block" })
  );
  const result = evaluate({
    currentStage: "admission",
    targetStage: "assessment",
    requiredEvidence: { assessment: ["note"] },
    completedEvidence: ["note"],
    safetyFindings: findings
  });
  assert.equal(result.allowed, false);
  assert.equal(result.blockingFindings.length, 1);
});

test("confirm and escalate findings hold a pathway until human resolution", () => {
  const findings = evaluateSafetyHooks(
    { identity: { verified: false } },
    policy({ identity: "confirm" })
  );
  const result = evaluate({
    currentStage: "admission",
    targetStage: "assessment",
    requiredEvidence: { assessment: ["note"] },
    completedEvidence: ["note"],
    safetyFindings: findings
  });
  assert.equal(result.allowed, false);
  assert.equal(result.requiresHumanReview, true);
  assert.equal(result.reviewFindings.length, 1);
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

test("progression is allowed only when evidence is complete and no hold exists", () => {
  const result = evaluate({
    currentStage: "admission",
    targetStage: "assessment",
    completedEvidence: ["note"],
    requiredEvidence: { assessment: ["note"] }
  });
  assert.equal(result.allowed, true);
  assert.equal(result.safetyPolicyVersion, policy().version);
});

test("default pathway disallows skipped forward stages", () => {
  assert.throws(() => evaluate({
    currentStage: "admission",
    targetStage: "treatment",
    completedEvidence: [],
    requiredEvidence: {}
  }), /not defined by the approved pathway/);
});

test("backward transitions require an explicit correction workflow", () => {
  assert.throws(() => evaluate({
    currentStage: "monitoring",
    targetStage: "assessment"
  }), /Backward transitions/);
});

test("pathway evaluation rejects findings from another policy version", () => {
  assert.throws(() => evaluate({
    currentStage: "admission",
    targetStage: "assessment",
    safetyFindings: [{
      action: "warn",
      policyVersion: "old-policy/0.1.0"
    }]
  }), /different policy version/);
});

test("snapshot is tenant and encounter scoped and requires a positive version", () => {
  assert.throws(() => createPathwaySnapshot({}), /required/);
  assert.throws(() => createPathwaySnapshot({
    tenantId: "demo",
    encounterId: "enc-1",
    patientReference: "synthetic-1",
    version: 0
  }), /positive integer/);
  assert.equal(
    createPathwaySnapshot({
      tenantId: "demo",
      encounterId: "enc-1",
      patientReference: "synthetic-1"
    }).stages.length,
    7
  );
});
