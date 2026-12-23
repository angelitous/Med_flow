import test from "node:test";
import assert from "node:assert/strict";
import {
  validateResolutionReport,
  evaluateResolutionTransition
} from "../../src/resolution/case-contract.js";

const evidence = "urn:medflow:evidence:123e4567-e89b-42d3-a456-426614174000";
const baseReport = {
  domain: "patient_safety",
  event_type: "near_miss",
  category_code: "medication.near_miss",
  summary: "Potential medication process interruption",
  reported_severity: "moderate",
  observed_at: "2026-12-18T15:30:00-06:00",
  evidence_refs: [evidence],
  reporter_visibility: "confidential",
  source_channel: "staff_ui"
};

test("accepts the minimum structured near-miss report envelope", () => {
  const result = validateResolutionReport(baseReport);
  assert.equal(result.schema_version, "medflow.resolution-report.v1");
  assert.equal(result.domain, "patient_safety");
  assert.equal(result.summary, baseReport.summary);
  assert.equal(Object.isFrozen(result), true);
  assert.equal(Object.isFrozen(result.evidence_refs), true);
});

test("rejects event classes assigned to the wrong domain", () => {
  assert.throws(
    () => validateResolutionReport({ ...baseReport, domain: "technical" }),
    error => error.code === "EVENT_TYPE_DOMAIN_MISMATCH"
  );
});

test("rejects unknown fields to prevent clients from injecting identity or authority", () => {
  assert.throws(
    () => validateResolutionReport({ ...baseReport, reporter_id: "spoofed-user" }),
    error => error.code === "UNKNOWN_REPORT_FIELD"
  );
  assert.throws(
    () => validateResolutionReport({ ...baseReport, tenant_id: "spoofed-tenant" }),
    error => error.code === "UNKNOWN_REPORT_FIELD"
  );
});

test("requires every report field and a bounded non-identifying category code", () => {
  const { summary, ...incomplete } = baseReport;
  assert.throws(
    () => validateResolutionReport(incomplete),
    error => error.code === "MISSING_REPORT_FIELD"
  );
  assert.throws(
    () => validateResolutionReport({ ...baseReport, category_code: "Patient Name 123" }),
    error => error.code === "INVALID_CATEGORY_CODE"
  );
});

test("bounds summaries and severity values", () => {
  assert.throws(
    () => validateResolutionReport({ ...baseReport, summary: "short" }),
    error => error.code === "INVALID_SUMMARY"
  );
  assert.throws(
    () => validateResolutionReport({ ...baseReport, summary: "x".repeat(281) }),
    error => error.code === "INVALID_SUMMARY"
  );
  assert.throws(
    () => validateResolutionReport({ ...baseReport, reported_severity: "catastrophic" }),
    error => error.code === "INVALID_REPORTED_SEVERITY"
  );
});

test("requires an ISO timestamp with explicit timezone", () => {
  assert.throws(
    () => validateResolutionReport({ ...baseReport, observed_at: "2026-12-18 15:30:00" }),
    error => error.code === "INVALID_OBSERVED_AT"
  );
  assert.throws(
    () => validateResolutionReport({ ...baseReport, observed_at: "2026-02-31T15:30:00Z" }),
    error => error.code === "INVALID_OBSERVED_AT"
  );
});

test("evidence references must be opaque MEDFLOW URNs, not URLs or pasted text", () => {
  assert.throws(
    () => validateResolutionReport({ ...baseReport, evidence_refs: ["https://hospital.local/patient/123"] }),
    error => error.code === "INVALID_EVIDENCE_REFS"
  );
  assert.throws(
    () => validateResolutionReport({ ...baseReport, evidence_refs: Array(21).fill(evidence) }),
    error => error.code === "INVALID_EVIDENCE_REFS"
  );
});

test("does not accept anonymous mode until institution-controlled anonymous reporting exists", () => {
  assert.throws(
    () => validateResolutionReport({ ...baseReport, reporter_visibility: "anonymous" }),
    error => error.code === "INVALID_REPORTER_VISIBILITY"
  );
});

test("validates operational and technical event taxonomies", () => {
  assert.equal(validateResolutionReport({
    ...baseReport, domain: "operational", event_type: "handoff_failure"
  }).domain, "operational");
  assert.equal(validateResolutionReport({
    ...baseReport, domain: "technical", event_type: "integration_failure"
  }).domain, "technical");
  assert.equal(validateResolutionReport({
    ...baseReport, domain: "data_quality", event_type: "duplicate_record"
  }).domain, "data_quality");
  assert.equal(validateResolutionReport({
    ...baseReport, domain: "privacy_security", event_type: "data_disclosure"
  }).domain, "privacy_security");
});

function transition(overrides = {}) {
  return {
    domain: "operational",
    currentStatus: "reported",
    targetStatus: "acknowledged",
    expectedVersion: 1,
    currentVersion: 1,
    authorizationVerified: true,
    reasonCode: "owner_acknowledgement",
    ...overrides
  };
}

test("permits a valid version-matched acknowledgement and increments the version", () => {
  const result = evaluateResolutionTransition(transition());
  assert.equal(result.allowed, true);
  assert.equal(result.nextVersion, 2);
  assert.equal(result.fromStatus, "reported");
  assert.equal(result.toStatus, "acknowledged");
});

test("permits same-state ownership reassignment only as a new versioned transition", () => {
  const result = evaluateResolutionTransition(transition({
    domain: "technical",
    currentStatus: "assigned",
    targetStatus: "assigned",
    expectedVersion: 4,
    currentVersion: 4,
    reasonCode: "assignment_reaccepted_by_new_owner"
  }));
  assert.equal(result.allowed, true);
  assert.equal(result.nextVersion, 5);
});

test("denies a transition without server-resolved authorization", () => {
  const result = evaluateResolutionTransition(transition({ authorizationVerified: false }));
  assert.equal(result.allowed, false);
  assert.equal(result.reason, "ACTOR_NOT_AUTHORIZED");
});

test("rejects stale expected versions to prevent lost updates", () => {
  const result = evaluateResolutionTransition(transition({ expectedVersion: 1, currentVersion: 2 }));
  assert.equal(result.allowed, false);
  assert.equal(result.reason, "STALE_CASE_VERSION");
  assert.equal(result.nextVersion, 2);
});

test("rejects unknown status values and invalid transition edges", () => {
  assert.throws(
    () => evaluateResolutionTransition(transition({ targetStatus: "deleted" })),
    error => error.code === "INVALID_CASE_STATUS"
  );
  const result = evaluateResolutionTransition(transition({
    currentStatus: "reported", targetStatus: "closed"
  }));
  assert.equal(result.allowed, false);
  assert.equal(result.reason, "INVALID_STATE_TRANSITION");
});

test("requires a reason code for all state changes", () => {
  const result = evaluateResolutionTransition(transition({ reasonCode: "" }));
  assert.equal(result.allowed, false);
  assert.equal(result.reason, "REASON_CODE_REQUIRED");
});

test("requires independent evidence before a case can be resolved", () => {
  const result = evaluateResolutionTransition(transition({
    currentStatus: "awaiting_verification",
    targetStatus: "resolved",
    resolutionEvidenceRef: evidence,
    verification: { verified: true, independent: false }
  }));
  assert.equal(result.allowed, false);
  assert.equal(result.reason, "INDEPENDENT_RESOLUTION_VERIFICATION_REQUIRED");
});

test("requires independent safety-office review before a patient-safety case is closed", () => {
  const incomplete = evaluateResolutionTransition(transition({
    domain: "patient_safety",
    currentStatus: "resolved",
    targetStatus: "closed",
    safetyReview: {
      authorizedReviewer: true,
      independent: true,
      effectivenessVerified: false,
      evidenceRef: evidence
    }
  }));
  assert.equal(incomplete.allowed, false);
  assert.equal(incomplete.reason, "PATIENT_SAFETY_CLOSURE_REQUIRES_INDEPENDENT_SAFETY_REVIEW");

  const complete = evaluateResolutionTransition(transition({
    domain: "patient_safety",
    currentStatus: "resolved",
    targetStatus: "closed",
    safetyReview: {
      authorizedReviewer: true,
      independent: true,
      effectivenessVerified: true,
      evidenceRef: evidence
    }
  }));
  assert.equal(complete.allowed, true);
});

test("a system actor cannot close operational, safety, data or security cases", () => {
  for (const domain of ["operational", "patient_safety", "data_quality", "privacy_security"]) {
    const result = evaluateResolutionTransition(transition({
      domain,
      currentStatus: "resolved",
      targetStatus: "closed",
      actorType: "system"
    }));
    assert.equal(result.allowed, false);
    assert.equal(result.reason, domain === "patient_safety"
      ? "PATIENT_SAFETY_CLOSURE_REQUIRES_INDEPENDENT_SAFETY_REVIEW"
      : "AUTOMATIC_CLOSURE_NOT_APPROVED_OR_VERIFIED");
  }
});


test("technical system closure requires approved policy and two independent healthy observations", () => {
  const base = transition({
    domain: "technical",
    currentStatus: "resolved",
    targetStatus: "closed",
    actorType: "system",
    verification: {
      automaticClosureApproved: true,
      verified: true,
      independent: true,
      evidenceRef: evidence,
      consecutiveHealthyChecks: 2
    }
  });
  assert.equal(evaluateResolutionTransition(base).allowed, true);

  const oneObservation = evaluateResolutionTransition({
    ...base,
    verification: { ...base.verification, consecutiveHealthyChecks: 1 }
  });
  assert.equal(oneObservation.allowed, false);
  assert.equal(oneObservation.reason, "AUTOMATIC_CLOSURE_NOT_APPROVED_OR_VERIFIED");

  const noPolicy = evaluateResolutionTransition({
    ...base,
    verification: { ...base.verification, automaticClosureApproved: false }
  });
  assert.equal(noPolicy.allowed, false);
});
