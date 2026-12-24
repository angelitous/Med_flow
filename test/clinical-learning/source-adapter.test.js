import test from "node:test";
import assert from "node:assert/strict";
import { createClinicalLearningSourceAdapter } from "../../src/clinical-learning/source-adapter.js";

const at = "2026-12-23T12:00:00.000Z";
const patientKey = "hmac-sha256:" + "a".repeat(64);

function ports({ adjudicationOverrides = {}, feedbackOverrides = {} } = {}) {
  const calls = [];
  const prediction = {
    predictionRef: "prediction:1", subjectRef: "subject:opaque-1",
    predictionAt: "2026-12-01T10:05:00.000Z",
    featuresAsOf: "2026-12-01T10:00:00.000Z",
    learningEligibility: { status: "eligible", useType: "model_development" },
    sourceManifestRefs: ["manifest:prediction-1"]
  };
  const feedback = {
    predictionRef: "prediction:1", outcomeRef: "outcome:1", state: "finalized",
    outcomeObservedAt: "2026-12-02T10:00:00.000Z",
    sourceManifestRefs: ["manifest:feedback-1"], ...feedbackOverrides
  };
  const adjudication = {
    outcomeRef: "outcome:1", status: "final",
    verdict: "confirmed_against_reference", referenceStandard: "independent_expert_panel",
    independentReviewer: true, adjudicationRef: "adjudication:1", referenceLabel: 1, label: 1,
    sourceManifestRefs: ["manifest:adjudication-1"],
    adjudicatedAt: "2026-12-03T10:00:00.000Z", ...adjudicationOverrides
  };
  const repo = items => ({
    async listForLearning(args) {
      calls.push(args);
      return { items, nextCursor: null };
    }
  });
  return {
    calls,
    predictionRepository: repo([prediction]),
    feedbackRepository: repo([feedback]),
    adjudicationRepository: repo([adjudication]),
    authorizationRepository: repo([{
      subjectRef: "subject:opaque-1", status: "approved", purpose: "research",
      authorizationRef: "auth:1", validFrom: "2026-11-01T00:00:00.000Z",
      validUntil: "2027-01-01T00:00:00.000Z", sourceManifestRefs: ["manifest:authorization-1"]
    }]),
    privacyAssessmentRepository: repo([{
      subjectRef: "subject:opaque-1", status: "approved",
      assessmentRef: "privacy:1", expiresAt: "2027-01-01T00:00:00.000Z",
      sourceManifestRefs: ["manifest:privacy-1"]
    }]),
    diagnosticEvidenceRepository: {
      async assessForLearning(args) {
        calls.push(args);
        return {
          schemaVersion: "1.0.0",
          assessedAt: "2026-12-03T12:00:00.000Z",
          maturityStatus: "review_ready",
          policy: {
            version: "clinical-pathway-v1",
            approvedBy: "institutional-clinical-governance",
            approvedAt: "2026-12-01T00:00:00.000Z"
          },
          evidenceDigest: "b".repeat(64),
          subjectPartitionKey: args.subjectPartitionKey,
          clinicalConclusion: null,
          probability: null,
          probabilityStatus: "not_calibrated",
          diagnosisMutationPermitted: false,
          autonomousClinicalActionPermitted: false,
          eligibleForModelTraining: false
        };
      }
    }
  };
}

function adapterFor(p, overrides = {}) {
  return createClinicalLearningSourceAdapter({
    ...p,
    featureProjection: {
      async project({ allowIdentifiers }) {
        assert.equal(allowIdentifiers, false);
        return {
          features: { age_normalized: 0.2, risk_marker: 0.8 },
          featuresAsOf: "2026-12-01T10:00:00.000Z"
        };
      }
    },
    derivePatientPartitionKey: async ({ subjectRef }) => {
      assert.equal(subjectRef, "subject:opaque-1");
      return patientKey;
    },
    snapshotAt: () => at,
    ...overrides
  });
}

test("source adapter assembles only finalized, independently adjudicated, authorized records", async () => {
  const p = ports();
  const adapter = adapterFor(p);
  const result = await adapter.collectEligibleRecords({
    tenantRef: "tenant:a", facilityRef: "facility:a"
  });
  assert.equal(result.recordCount, 1, JSON.stringify(result.rejected));
  assert.equal(result.rejectedCount, 0);
  assert.deepEqual(result.records[0].features, { age_normalized: 0.2, risk_marker: 0.8 });
  assert.equal(result.records[0].label, 1);
  assert.ok(p.calls.every(call => call.readOnly === true));
  assert.ok(result.records[0].recordRef);
  assert.equal(result.records[0].diagnosticEvidenceMaturity.maturityStatus, "review_ready");
  assert.ok(p.calls.some(call => call.readOnly === true && call.outcomeRef === "outcome:1" &&
    call.subjectPartitionKey === patientKey));
  assert.ok(result.sourceManifestRefs.length >= 1);
  assert.ok(result.records[0].sourceManifestRefs.length >= 1);
  assert.equal(result.records[0].diagnosticEvidenceMaturity.subjectPartitionKey, patientKey);
});

test("source adapter rejects raw, unnamespaced references before repository access", async () => {
  const adapter = adapterFor(ports());
  await assert.rejects(
    () => adapter.collectEligibleRecords({ tenantRef: "raw-patient-id", facilityRef: "facility:a" }),
    /namespaced opaque reference/
  );
});

test("source adapter rejects a label that conflicts with the adjudicated reference label", async () => {
  const adapter = adapterFor(ports({ adjudicationOverrides: { label: 0, referenceLabel: 1 } }));
  const result = await adapter.collectEligibleRecords({ tenantRef: "tenant:a", facilityRef: "facility:a" });
  assert.equal(result.recordCount, 0);
  assert.ok(result.rejected[0].reasons.includes("adjudicated_reference_label_invalid_or_conflicting"));
});

test("source adapter rejects unadjudicated outcomes and reports reasons without exposing source payloads", async () => {
  const adapter = adapterFor(ports({
    adjudicationOverrides: { verdict: "pending", independentReviewer: false }
  }));
  const result = await adapter.collectEligibleRecords({
    tenantRef: "tenant:a", facilityRef: "facility:a"
  });
  assert.equal(result.recordCount, 0);
  assert.equal(result.rejectedCount, 1);
  assert.ok(result.rejected[0].reasons.includes("label_not_reference_confirmed"));
  assert.ok(result.rejected[0].reasons.includes("independent_review_missing"));
  assert.equal("features" in result.rejected[0], false);
  assert.equal("predictionRef" in result.rejected[0], false);
  assert.equal("outcomeRef" in result.rejected[0], false);
  assert.match(result.rejected[0].predictionRefHash, /^[a-f0-9]{64}$/);
});

test("source adapter fails closed for missing repository ports and invalid scope", async () => {
  assert.throws(() => createClinicalLearningSourceAdapter({}), /listForLearning/);
  const adapter = adapterFor(ports());
  await assert.rejects(
    () => adapter.collectEligibleRecords({ tenantRef: "tenant:a", facilityRef: "facility:a", purpose: "care" }),
    /research purpose/
  );
});

test("source adapter enforces pagination bounds and detects repeated cursors", async () => {
  const p = ports();
  p.predictionRepository = {
    async listForLearning() {
      return { items: [], nextCursor: "repeat" };
    }
  };
  const adapter = adapterFor(p);
  await assert.rejects(
    () => adapter.collectEligibleRecords({ tenantRef: "tenant:a", facilityRef: "facility:a" }),
    /cursor repeated/
  );
});

test("source adapter rejects identifier-like and non-numeric projected features", async () => {
  const identifierAdapter = adapterFor(ports(), {
    featureProjection: {
      async project() {
        return { features: { patient_id: "raw-patient-id", risk_marker: 0.8 } };
      }
    }
  });
  await assert.rejects(
    () => identifierAdapter.collectEligibleRecords({ tenantRef: "tenant:a", facilityRef: "facility:a" }),
    /identifier-like feature/
  );

  const nonNumericAdapter = adapterFor(ports(), {
    featureProjection: {
      async project() {
        return { features: { risk_marker: "high" } };
      }
    }
  });
  await assert.rejects(
    () => nonNumericAdapter.collectEligibleRecords({ tenantRef: "tenant:a", facilityRef: "facility:a" }),
    /non-numeric feature/
  );
});

test("source adapter requires a bounded HMAC patient partition key", async () => {
  const adapter = adapterFor(ports(), {
    derivePatientPartitionKey: async () => "raw-patient-id"
  });
  const result = await adapter.collectEligibleRecords({
    tenantRef: "tenant:a", facilityRef: "facility:a"
  });
  assert.equal(result.recordCount, 0);
  assert.ok(result.rejected[0].reasons.includes("invalid_patient_partition_key"));
});

test("source adapter blocks direct identifiers from the feature projection", async () => {
  const adapter = adapterFor(ports(), {
    featureProjection: {
      async project() {
        return { features: { mrn: 12345, risk_marker: 0.7 } };
      }
    }
  });
  await assert.rejects(
    () => adapter.collectEligibleRecords({ tenantRef: "tenant:a", facilityRef: "facility:a" }),
    /prohibited direct identifier/
  );
});

test("source adapter blocks cases that are not review-ready before feature projection", async () => {
  const p = ports();
  p.diagnosticEvidenceRepository.assessForLearning = async () => ({
    maturityStatus: "discordant",
    assessedAt: at,
    policy: { version: "clinical-pathway-v1", approvedBy: "committee", approvedAt: "2026-12-01T00:00:00.000Z" },
    evidenceDigest: "b".repeat(64),
    clinicalConclusion: null, probability: null, probabilityStatus: "not_calibrated",
    diagnosisMutationPermitted: false, autonomousClinicalActionPermitted: false,
    eligibleForModelTraining: false
  });
  let projectionCalled = false;
  const adapter = adapterFor(p, {
    featureProjection: { async project() { projectionCalled = true; return { features: { risk_marker: 0.8 } }; } }
  });
  const result = await adapter.collectEligibleRecords({ tenantRef: "tenant:a", facilityRef: "facility:a" });
  assert.equal(result.recordCount, 0);
  assert.ok(result.rejected[0].reasons.includes("diagnostic_evidence_not_review_ready"));
  assert.equal(projectionCalled, false);
});

test("source adapter rejects invalid maturity provenance and unsafe model-decision flags", async () => {
  const p = ports();
  p.diagnosticEvidenceRepository.assessForLearning = async () => ({
    maturityStatus: "review_ready", assessedAt: at,
    policy: { version: "clinical-pathway-v1", approvedBy: "committee", approvedAt: "2026-12-01T00:00:00.000Z" },
    evidenceDigest: "not-a-digest",
    clinicalConclusion: "confirmed", probability: 0.95, probabilityStatus: "calibrated",
    diagnosisMutationPermitted: true, autonomousClinicalActionPermitted: false,
    eligibleForModelTraining: true
  });
  const adapter = adapterFor(p);
  const result = await adapter.collectEligibleRecords({ tenantRef: "tenant:a", facilityRef: "facility:a" });
  assert.equal(result.recordCount, 0);
  assert.ok(result.rejected[0].reasons.includes("diagnostic_evidence_boundary_invalid"));
});

test("source adapter fails closed when the diagnostic evidence repository is missing", () => {
  const p = ports();
  delete p.diagnosticEvidenceRepository;
  assert.throws(() => adapterFor(p), /diagnosticEvidenceRepository.assessForLearning/);
});
