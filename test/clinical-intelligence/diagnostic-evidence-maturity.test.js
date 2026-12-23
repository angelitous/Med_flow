import test from "node:test";
import assert from "node:assert/strict";
import {
  assessDiagnosticEvidenceMaturity,
  compareDiagnosticEvidenceMaturity
} from "../../src/clinical-intelligence/diagnostic-evidence-maturity.js";

const asOf = "2026-12-23T12:00:00.000Z";
const defaultSubjectPartitionKey = "hmac-sha256:" + "d".repeat(64);
const policy = {
  version: "queretaro-diagnostic-evidence-v1",
  approvedBy: "institutional-clinical-governance",
  approvedAt: "2026-12-01T00:00:00.000Z",
  minimumSupportiveEvidence: 2,
  minimumDistinctSupportDomains: 2,
  minimumIndependentSupportGroups: 2,
  requiredDomains: ["history", "laboratory"],
  conflictQualityFloor: "high",
  maxAgeHoursByDomain: { laboratory: 168 }
};

function evidence(overrides = {}) {
  return {
    ref: "evidence:history-1",
    domain: "history",
    direction: "supports",
    quality: "high",
    independenceGroup: "source:history",
    sourceRef: "record:history-1",
    sourceSystem: "his:queretaro-demo",
    observedAt: "2026-12-22T10:00:00.000Z",
    verification: "verified",
    resultStatus: "final",
    ...overrides
  };
}

function assess(items, policyOverride = policy, at = asOf, subjectPartitionKey = defaultSubjectPartitionKey) {
  return assessDiagnosticEvidenceMaturity({
    evidence: items, policy: policyOverride, asOf: at, subjectPartitionKey
  });
}

test("returns review_ready only when an approved policy's coverage and independent support thresholds are met", () => {
  const result = assess([
    evidence(),
    evidence({
      ref: "evidence:lab-1", domain: "laboratory", independenceGroup: "source:lab",
      sourceRef: "record:lab-1", observedAt: "2026-12-22T11:00:00.000Z"
    })
  ]);
  assert.equal(result.maturityStatus, "review_ready");
  assert.equal(result.nextAction, "clinician_review");
  assert.equal(result.requiresClinicianReview, true);
});

test("review readiness never creates a diagnosis, probability, clinical action or training label", () => {
  const result = assess([
    evidence(),
    evidence({ ref: "evidence:lab-1", domain: "laboratory", independenceGroup: "source:lab", sourceRef: "record:lab-1" })
  ]);
  assert.equal(result.clinicalConclusion, null);
  assert.equal(result.probability, null);
  assert.equal(result.probabilityStatus, "not_calibrated");
  assert.equal(result.diagnosisMutationPermitted, false);
  assert.equal(result.autonomousClinicalActionPermitted, false);
  assert.equal(result.eligibleForModelTraining, false);
});

test("missing required domains keep the case in evidence gathering", () => {
  const result = assess([evidence(), evidence({ ref: "evidence:history-2", sourceRef: "record:history-2", independenceGroup: "source:history-2" })]);
  assert.equal(result.maturityStatus, "evidence_gathering");
  assert.deepEqual(result.missingDomains, ["laboratory"]);
  assert.equal(result.nextAction, "collect_missing_evidence");
});

test("independent high-quality support and opposition produce a discordant review state", () => {
  const result = assess([
    evidence(),
    evidence({ ref: "evidence:lab-support", domain: "laboratory", independenceGroup: "source:lab-a", sourceRef: "record:lab-a" }),
    evidence({ ref: "evidence:lab-opposition", domain: "laboratory", direction: "opposes", independenceGroup: "source:lab-b", sourceRef: "record:lab-b" })
  ]);
  assert.equal(result.maturityStatus, "discordant");
  assert.equal(result.discordanceType, "independent_sources");
  assert.equal(result.nextAction, "reconcile_discordant_evidence");
});

test("same-source conflicting observations are disclosed rather than treated as independent evidence", () => {
  const result = assess([
    evidence(),
    evidence({ ref: "evidence:history-opposes", direction: "opposes", sourceRef: "record:history-2" })
  ]);
  assert.equal(result.maturityStatus, "discordant");
  assert.equal(result.discordanceType, "within_source_group");
});

test("unverified evidence is excluded and cannot satisfy coverage thresholds", () => {
  const result = assess([
    evidence(),
    evidence({ ref: "evidence:lab-1", domain: "laboratory", independenceGroup: "source:lab", sourceRef: "record:lab-1", verification: "unverified" })
  ]);
  assert.equal(result.maturityStatus, "evidence_gathering");
  assert.ok(result.excludedEvidence.some(item => item.ref === "evidence:lab-1" && item.reason === "source_not_verified"));
});

test("preliminary, entered-in-error and future-dated evidence are excluded", () => {
  const result = assess([
    evidence(),
    evidence({ ref: "evidence:prelim", domain: "laboratory", independenceGroup: "source:prelim", sourceRef: "record:prelim", resultStatus: "preliminary" }),
    evidence({ ref: "evidence:invalid", domain: "laboratory", independenceGroup: "source:invalid", sourceRef: "record:invalid", resultStatus: "entered_in_error" }),
    evidence({ ref: "evidence:future", domain: "laboratory", independenceGroup: "source:future", sourceRef: "record:future", observedAt: "2026-12-24T00:00:00.000Z" })
  ]);
  assert.equal(result.maturityStatus, "evidence_gathering");
  assert.equal(result.excludedEvidence.length, 3);
});

test("stale evidence is excluded using the approved per-domain freshness window", () => {
  const result = assess([
    evidence(),
    evidence({ ref: "evidence:old-lab", domain: "laboratory", independenceGroup: "source:old-lab", sourceRef: "record:old-lab", observedAt: "2026-12-01T00:00:00.000Z" })
  ]);
  assert.ok(result.excludedEvidence.some(item => item.ref === "evidence:old-lab" && item.reason === "evidence_outside_policy_freshness_window"));
});

test("evidence references must be namespaced opaque tokens", () => {
  assert.throws(() => assess([evidence({ ref: "123456789" })]), /is invalid/);
  assert.throws(() => assess([evidence({ sourceRef: "patient-record-123" })]), /is invalid/);
});

test("diagnostic evidence digest binds a HMAC patient partition and rejects raw subject identifiers", () => {
  const keyA = "hmac-sha256:" + "a".repeat(64);
  const keyB = "hmac-sha256:" + "b".repeat(64);
  const first = assess([evidence()], policy, asOf, keyA);
  const second = assess([evidence()], policy, asOf, keyB);
  assert.equal(first.subjectPartitionKey, keyA);
  assert.notEqual(first.evidenceDigest, second.evidenceDigest);
  assert.throws(() => assess([evidence()], policy, asOf, "raw-patient-123"), /bounded HMAC-SHA256/);
});

test("longitudinal evidence comparison requires a patient partition binding", () => {
  const previous = assess([evidence()], policy, asOf, null);
  const current = assess([evidence()], policy, asOf, null);
  assert.throws(
    () => compareDiagnosticEvidenceMaturity(previous, current),
    /same subject partition/
  );
});

test("longitudinal evidence comparison cannot cross patient partitions", () => {
  const previous = assess([evidence()], policy, asOf, "hmac-sha256:" + "a".repeat(64));
  const current = assess([evidence()], policy, asOf, "hmac-sha256:" + "b".repeat(64));
  assert.throws(
    () => compareDiagnosticEvidenceMaturity(previous, current),
    /same subject partition/
  );
});

test("corrected evidence supersedes an earlier record from the same source and domain", () => {
  const result = assess([
    evidence({
      ref: "evidence:lab-old", domain: "laboratory", independenceGroup: "source:lab",
      sourceRef: "record:lab-old", observedAt: "2026-12-21T10:00:00.000Z"
    }),
    evidence({
      ref: "evidence:lab-corrected", domain: "laboratory", independenceGroup: "source:lab",
      sourceRef: "record:lab-corrected", resultStatus: "corrected", supersedesEvidenceRef: "evidence:lab-old"
    }),
    evidence()
  ]);
  assert.ok(result.excludedEvidence.some(item => item.ref === "evidence:lab-old" && item.reason === "superseded_by_correction"));
  assert.ok(result.usableEvidenceRefs.includes("evidence:lab-corrected"));
});

test("corrections cannot cross source groups or domains, move backward in time, or branch", () => {
  const oldEvidence = evidence({
    ref: "evidence:lab-old", domain: "laboratory", independenceGroup: "source:lab",
    sourceRef: "record:lab-old", observedAt: "2026-12-21T10:00:00.000Z"
  });
  assert.throws(() => assess([
    oldEvidence,
    evidence({
      ref: "evidence:lab-other-source", domain: "laboratory", independenceGroup: "source:lab",
      sourceSystem: "lis:other", resultStatus: "corrected", supersedesEvidenceRef: "evidence:lab-old"
    })
  ]), /preserve the source system/);
  assert.throws(() => assess([
    oldEvidence,
    evidence({
      ref: "evidence:lab-other-domain", domain: "imaging", independenceGroup: "source:lab",
      resultStatus: "corrected", supersedesEvidenceRef: "evidence:lab-old"
    })
  ]), /preserve the source system/);
  assert.throws(() => assess([
    oldEvidence,
    evidence({
      ref: "evidence:lab-older-correction", domain: "laboratory", independenceGroup: "source:lab",
      observedAt: "2026-12-20T10:00:00.000Z",
      resultStatus: "corrected", supersedesEvidenceRef: "evidence:lab-old"
    })
  ]), /later than the superseded evidence/);
  assert.throws(() => assess([
    oldEvidence,
    evidence({
      ref: "evidence:lab-corrected-a", domain: "laboratory", independenceGroup: "source:lab",
      resultStatus: "corrected", supersedesEvidenceRef: "evidence:lab-old"
    }),
    evidence({
      ref: "evidence:lab-corrected-b", domain: "laboratory", independenceGroup: "source:lab",
      observedAt: "2026-12-23T11:00:00.000Z",
      resultStatus: "corrected", supersedesEvidenceRef: "evidence:lab-old"
    })
  ]), /multiple corrections/);
});

test("corrected results without an existing superseded reference fail closed", () => {
  assert.throws(() => assess([
    evidence({ resultStatus: "corrected", supersedesEvidenceRef: "evidence:missing" })
  ]), /same assessment/);
});

test("duplicate evidence references and invalid policy metadata fail closed", () => {
  assert.throws(() => assess([evidence(), evidence()]), /unique/);
  assert.throws(() => assess([evidence()], { ...policy, approvedBy: "" }), /approvedBy/);
  assert.throws(() => assess([evidence()], { ...policy, minimumSupportiveEvidence: 0 }), /minimumSupportiveEvidence/);
  assert.throws(() => assess([evidence()], { ...policy, requiredDomains: ["laboratory", "laboratory"] }), /duplicate/);
});

test("an empty or fully excluded evidence set is not assessable", () => {
  const result = assess([evidence({ verification: "unverified" })]);
  assert.equal(result.maturityStatus, "not_assessable");
  assert.equal(result.nextAction, "verify_source_records");
});

test("evidence digest is deterministic across input ordering and changes when evidence changes", () => {
  const first = [evidence(), evidence({ ref: "evidence:lab-1", domain: "laboratory", independenceGroup: "source:lab", sourceRef: "record:lab-1" })];
  const reversed = [...first].reverse();
  assert.equal(assess(first).evidenceDigest, assess(reversed).evidenceDigest);
  const changed = [...first, evidence({ ref: "evidence:neutral", direction: "neutral", independenceGroup: "source:neutral", sourceRef: "record:neutral" })];
  assert.notEqual(assess(first).evidenceDigest, assess(changed).evidenceDigest);
});

test("longitudinal comparison reports evidence added and removed without changing diagnoses", () => {
  const previous = assess([evidence()]);
  const current = assess([
    evidence(),
    evidence({ ref: "evidence:lab-1", domain: "laboratory", independenceGroup: "source:lab", sourceRef: "record:lab-1" })
  ]);
  const delta = compareDiagnosticEvidenceMaturity(previous, current);
  assert.deepEqual(delta.newlyIncludedEvidenceRefs, ["evidence:lab-1"]);
  assert.deepEqual(delta.noLongerIncludedEvidenceRefs, []);
  assert.equal(delta.currentMaturityStatus, "review_ready");
  assert.equal(delta.requiresClinicianReview, true);
  assert.equal(delta.diagnosisMutationPermitted, false);
  assert.equal(delta.eligibleForModelTraining, false);
});

test("invalid assessment transitions fail closed", () => {
  assert.throws(() => compareDiagnosticEvidenceMaturity(
    { maturityStatus: "confirmed" }, { maturityStatus: "review_ready" }
  ), /supported maturityStatus/);
});
