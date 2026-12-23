import test from "node:test";
import assert from "node:assert/strict";
import { createClinicalLearningSourceAdapter } from "../../src/clinical-learning/source-adapter.js";

const at = "2026-12-23T12:00:00.000Z";
const patientKey = "hmac-sha256:" + "a".repeat(64);

function ports({ adjudicationOverrides = {}, feedbackOverrides = {} } = {}) {
  const calls = [];
  const prediction = {
    predictionRef: "prediction-1", subjectRef: "subject-opaque-1",
    predictionAt: "2026-12-01T10:05:00.000Z",
    featuresAsOf: "2026-12-01T10:00:00.000Z",
    learningEligibility: { status: "eligible", useType: "model_development" }
  };
  const feedback = {
    predictionRef: "prediction-1", outcomeRef: "outcome-1", state: "finalized",
    outcomeObservedAt: "2026-12-02T10:00:00.000Z", ...feedbackOverrides
  };
  const adjudication = {
    outcomeRef: "outcome-1", status: "final", label: 1,
    verdict: "confirmed_against_reference", referenceStandard: "independent_expert_panel",
    independentReviewer: true, adjudicationRef: "adj-1",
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
      subjectRef: "subject-opaque-1", status: "approved", purpose: "research",
      authorizationRef: "auth-1", validFrom: "2026-11-01T00:00:00.000Z",
      validUntil: "2027-01-01T00:00:00.000Z"
    }]),
    privacyAssessmentRepository: repo([{
      subjectRef: "subject-opaque-1", status: "approved",
      assessmentRef: "privacy-1", expiresAt: "2027-01-01T00:00:00.000Z"
    }])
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
      assert.equal(subjectRef, "subject-opaque-1");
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
    tenantRef: "tenant-a", facilityRef: "facility-a"
  });
  assert.equal(result.recordCount, 1);
  assert.equal(result.rejectedCount, 0);
  assert.deepEqual(result.records[0].features, { age_normalized: 0.2, risk_marker: 0.8 });
  assert.equal(result.records[0].label, 1);
  assert.ok(p.calls.every(call => call.readOnly === true));
  assert.ok(result.records[0].recordRef);
});

test("source adapter rejects unadjudicated outcomes and reports reasons without exposing source payloads", async () => {
  const adapter = adapterFor(ports({
    adjudicationOverrides: { verdict: "pending", independentReviewer: false }
  }));
  const result = await adapter.collectEligibleRecords({
    tenantRef: "tenant-a", facilityRef: "facility-a"
  });
  assert.equal(result.recordCount, 0);
  assert.equal(result.rejectedCount, 1);
  assert.ok(result.rejected[0].reasons.includes("label_not_reference_confirmed"));
  assert.ok(result.rejected[0].reasons.includes("independent_review_missing"));
  assert.equal("features" in result.rejected[0], false);
});

test("source adapter fails closed for missing repository ports and invalid scope", async () => {
  assert.throws(() => createClinicalLearningSourceAdapter({}), /listForLearning/);
  const adapter = adapterFor(ports());
  await assert.rejects(
    () => adapter.collectEligibleRecords({ tenantRef: "tenant-a", facilityRef: "facility-a", purpose: "care" }),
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
    () => adapter.collectEligibleRecords({ tenantRef: "tenant-a", facilityRef: "facility-a" }),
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
    () => identifierAdapter.collectEligibleRecords({ tenantRef: "tenant-a", facilityRef: "facility-a" }),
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
    () => nonNumericAdapter.collectEligibleRecords({ tenantRef: "tenant-a", facilityRef: "facility-a" }),
    /non-numeric feature/
  );
});

test("source adapter requires a bounded HMAC patient partition key", async () => {
  const adapter = adapterFor(ports(), {
    derivePatientPartitionKey: async () => "raw-patient-id"
  });
  const result = await adapter.collectEligibleRecords({
    tenantRef: "tenant-a", facilityRef: "facility-a"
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
    () => adapter.collectEligibleRecords({ tenantRef: "tenant-a", facilityRef: "facility-a" }),
    /prohibited direct identifier/
  );
});
