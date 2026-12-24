import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateKeyPairSync, createHmac } from "node:crypto";
import { evaluateClinicalLearningEligibility } from "../../src/clinical-learning/eligibility.js";
import { createDatasetSourceSelection } from "../../src/clinical-learning/dataset-registry.js";
import { assignPatientSplit, buildClinicalDataset, buildSyntheticDataset, verifyDatasetManifestSignature } from "../../src/clinical-learning/dataset-builder.js";
import { computeBinaryMetrics, fitTemperatureScaling, pairedBootstrapLowerBound } from "../../src/clinical-learning/metrics.js";
import { estimateDiagonalFisher, predictProbability, trainBinaryLogisticRegression } from "../../src/clinical-learning/binary-logistic.js";
import { createZeroBaseline, runCandidateTrainingCycle } from "../../src/clinical-learning/orchestrator.js";
import { evaluateFeatureDrift } from "../../src/clinical-learning/drift.js";
import { createLocalModelArtifactRegistry } from "../../src/clinical-learning/model-registry.js";
import { createSyntheticClinicalScenarios, clinicalLearningAcceptancePolicy } from "../../simulation/clinical-learning/fixtures.js";

const splitSecret = "test-only-split-secret-with-at-least-32-bytes";
const keyPair = generateKeyPairSync("ed25519");
const now = "2026-12-23T12:00:00.000Z";
const datasetRegistry = JSON.parse(await readFile(new URL("../../data/datasets/registry.v1.json", import.meta.url), "utf8"));
function createTestDatasetSourceSelection() {
  const sourceManifestRef = "manifest:test-mc-med-v1";
  return createDatasetSourceSelection(datasetRegistry, [{
    datasetId: "mc-med", version: "1.0.1", sourceManifestRef,
    accessGrant: {
      status: "approved", purpose: "scientific_research",
      authorizationRef: "authorization:test-mc-med",
      validUntil: "2027-01-01T00:00:00.000Z",
      evidence: { credentialing: true, training: true, dua: true, terms: true }
    },
    acquisitionManifest: {
      verified: true, datasetId: "mc-med", datasetVersion: "1.0.1", sourceManifestRef,
      sourceArtifactRef: "artifact:test-mc-med-v1",
      manifestSha256: "a".repeat(64), fileInventorySha256: "b".repeat(64),
      fileCount: 1, totalBytes: 1024, verifiedAt: now, verifiedBy: "actor:test-acquisition-reviewer"
    }
  }], { purpose: "scientific_research", splitStrategy: "patient_hmac_grouped_random", snapshotAt: now });
}

function makeClinicalRecord(index, overrides = {}) {
  const patient = "clinical-test-patient-" + index;
  const patientPartitionKey = "hmac-sha256:" +
    createHmac("sha256", "test-patient-key-material-000000000000000000").update(patient).digest("hex");
  return {
    dataClass: "clinical", recordRef: "case:opaque-" + index,
    tenantRef: "tenant:a", facilityRef: "facility:a", purpose: "research",
    patientPartitionKey,
    features: { age_normalized: (index % 70) / 35 - 1, risk_marker: (index % 100) / 100 },
    label: index % 2,
    featuresAsOf: "2026-12-01T10:00:00.000Z",
    predictionAt: "2026-12-01T10:05:00.000Z",
    outcomeObservedAt: "2026-12-02T10:00:00.000Z",
    learningEligibility: { status: "eligible", useType: "model_development" },
    dataUseAuthorization: {
      status: "approved", purpose: "research", authorizationRef: "auth:" + index,
      validFrom: "2026-11-01T00:00:00.000Z", validUntil: "2027-01-01T00:00:00.000Z"
    },
    privacyAssessment: {
      status: "approved", assessmentRef: "privacy:" + index, expiresAt: "2027-01-01T00:00:00.000Z"
    },
    adjudication: {
      verdict: "confirmed_against_reference", referenceStandard: "independent_expert_panel",
      independentReviewer: true, adjudicationRef: "adjudication:" + index,
      referenceLabel: index % 2,
      adjudicatedAt: "2026-12-03T10:00:00.000Z"
    },
    sourceManifestRefs: ["manifest:clinical-source-" + index],
    diagnosticEvidenceMaturity: {
      maturityStatus: "review_ready", subjectPartitionKey: patientPartitionKey, evidenceDigest: "b".repeat(64),
      policyVersion: "clinical-pathway-v1", policyApprovedBy: "institutional-clinical-governance",
      policyApprovedAt: "2026-12-01T00:00:00.000Z", assessedAt: "2026-12-02T09:00:00.000Z",
      clinicalConclusion: null, probability: null, probabilityStatus: "not_calibrated",
      diagnosisMutationPermitted: false, autonomousClinicalActionPermitted: false,
      eligibleForModelTraining: false
    },
    ...overrides
  };
}

test("clinical eligibility rejects administrative coding and unsupported labels", () => {
  const record = makeClinicalRecord(1, {
    adjudication: {
      verdict: "confirmed_against_reference", referenceStandard: "administrative_coding_only",
      independentReviewer: true, adjudicationRef: "adjudication:1",
      referenceLabel: 1,
      adjudicatedAt: "2026-12-03T10:00:00.000Z"
    }
  });
  const result = evaluateClinicalLearningEligibility(record, { snapshotAt: now });
  assert.equal(result.eligible, false);
  assert.ok(result.reasons.includes("reference_standard_not_accepted"));
});

test("clinical eligibility rejects labels that disagree with independent reference adjudication", () => {
  const record = makeClinicalRecord(7, {
    adjudication: { ...makeClinicalRecord(7).adjudication, referenceLabel: 0 }
  });
  const result = evaluateClinicalLearningEligibility(record, { snapshotAt: now });
  assert.equal(result.eligible, false);
  assert.ok(result.reasons.includes("training_label_does_not_match_adjudicated_reference"));
});

test("clinical eligibility rejects identifier features, missing source manifests and mismatched subjects", () => {
  const base = makeClinicalRecord(8);
  const identifier = evaluateClinicalLearningEligibility({
    ...base, features: { patient_id: 12345, risk_marker: 0.8 }
  }, { snapshotAt: now });
  assert.ok(identifier.reasons.includes("invalid_feature_vector"));

  const missingManifest = { ...base };
  delete missingManifest.sourceManifestRefs;
  assert.ok(evaluateClinicalLearningEligibility(missingManifest, { snapshotAt: now }).reasons
    .includes("source_manifest_provenance_missing_or_invalid"));

  const wrongSubject = {
    ...base,
    diagnosticEvidenceMaturity: {
      ...base.diagnosticEvidenceMaturity,
      subjectPartitionKey: "hmac-sha256:" + "c".repeat(64)
    }
  };
  assert.ok(evaluateClinicalLearningEligibility(wrongSubject, { snapshotAt: now }).reasons
    .includes("diagnostic_evidence_subject_binding_invalid"));
});

test("eligibility returns only a hash of the source record reference", () => {
  const record = makeClinicalRecord(9);
  const result = evaluateClinicalLearningEligibility(record, { snapshotAt: now });
  assert.equal("recordRef" in result, false);
  assert.match(result.recordRefHash, /^[a-f0-9]{64}$/);
});

test("clinical eligibility rejects post-index features and revoked authorization", () => {
  const record = makeClinicalRecord(2, {
    featuresAsOf: "2026-12-02T12:00:00.000Z",
    dataUseAuthorization: {
      ...makeClinicalRecord(2).dataUseAuthorization, revokedAt: "2026-12-20T00:00:00.000Z"
    }
  });
  const result = evaluateClinicalLearningEligibility(record, { snapshotAt: now });
  assert.equal(result.eligible, false);
  assert.ok(result.reasons.includes("post_index_feature_leakage"));
  assert.ok(result.reasons.includes("data_use_authorization_revoked"));
});

test("clinical dataset builder signs manifest and splits by patient without leakage", () => {
  const records = Array.from({ length: 600 }, (_, index) => makeClinicalRecord(index));
  // Two encounters for one patient must land in the same split.
  const secondEncounter = makeClinicalRecord(600);
  secondEncounter.patientPartitionKey = records[0].patientPartitionKey;
  secondEncounter.diagnosticEvidenceMaturity = {
    ...secondEncounter.diagnosticEvidenceMaturity,
    subjectPartitionKey: records[0].patientPartitionKey
  };
  records.push({ ...secondEncounter, recordRef: "case:opaque-600" });
  const dataset = buildClinicalDataset(records, {
    splitSecret, snapshotAt: now,
    signingKeyPem: keyPair.privateKey.export({ type: "pkcs8", format: "pem" }),
    signingKeyId: "key:institution-test-v1",
    sourceDatasetSelection: createTestDatasetSourceSelection()
  });
  const verified = verifyDatasetManifestSignature(
    dataset.manifest, dataset.manifest.signature,
    keyPair.publicKey.export({ type: "spki", format: "pem" })
  );
  assert.equal(verified, true);
  assert.equal(dataset.manifest.modelDevelopmentEligible, true);
  assert.equal(dataset.manifest.clinicalUseEligible, false);
  assert.equal(dataset.manifest.signingKeyId, "key:institution-test-v1");
  assert.equal(dataset.manifest.signature.keyId, dataset.manifest.signingKeyId);
  assert.equal(dataset.manifest.releaseAllowed, false);
  assert.equal(dataset.manifest.exampleCount, 601);
  const splitsByPatient = new Map();
  for (const [split, rows] of Object.entries(dataset.splits)) {
    for (const row of rows) {
      const previous = splitsByPatient.get(row.patientGroupRef);
      assert.ok(!previous || previous === split);
      splitsByPatient.set(row.patientGroupRef, split);
    }
  }
  assert.deepEqual(Object.keys(dataset.splits).sort(), ["test", "train", "validation"]);
});

test("clinical dataset signature cryptographically binds its signing key identifier", () => {
  const records = Array.from({ length: 600 }, (_, index) => makeClinicalRecord(index + 1000));
  const dataset = buildClinicalDataset(records, {
    splitSecret, snapshotAt: now,
    signingKeyPem: keyPair.privateKey.export({ type: "pkcs8", format: "pem" }),
    signingKeyId: "key:institution-test-v1",
    sourceDatasetSelection: createTestDatasetSourceSelection()
  });
  const publicKey = keyPair.publicKey.export({ type: "spki", format: "pem" });
  const changedManifest = { ...dataset.manifest, signingKeyId: "key:attacker" };
  assert.equal(verifyDatasetManifestSignature(changedManifest, changedManifest.signature, publicKey), false);
  const changedSignature = {
    ...dataset.manifest.signature,
    keyId: "key:attacker"
  };
  assert.equal(verifyDatasetManifestSignature(dataset.manifest, changedSignature, publicKey), false);
});

test("clinical dataset builder fails closed without institution signing credentials", () => {
  assert.throws(() => buildClinicalDataset(
    Array.from({ length: 30 }, (_, index) => makeClinicalRecord(index)), { splitSecret, snapshotAt: now }
  ), /signing key/);
});

test("synthetic dataset rejects records that claim clinical origin", () => {
  const records = createSyntheticClinicalScenarios({ count: 300 });
  const bad = records.map(record => ({ ...record, dataClass: "clinical" }));
  assert.throws(() => buildSyntheticDataset(bad, { splitSecret, snapshotAt: now }), /synthetic examples/);
});

test("patient-level split assignment is deterministic", () => {
  const key = "hmac-sha256:" + "a".repeat(64);
  assert.equal(assignPatientSplit(key, splitSecret), assignPatientSplit(key, splitSecret));
});

test("metrics report discrimination, calibration and confusion counts", () => {
  const metrics = computeBinaryMetrics([0, 0, 1, 1], [0.1, 0.3, 0.7, 0.9]);
  assert.equal(metrics.auroc, 1);
  assert.equal(metrics.sensitivity, 1);
  assert.equal(metrics.specificity, 1);
  assert.equal(metrics.brierScore, 0.05);
  assert.equal(metrics.sampleCount, 4);
});

test("temperature scaling uses validation logits and paired bootstrap is deterministic", () => {
  const calibration = fitTemperatureScaling([-2, -1, 1, 2], [0, 0, 1, 1]);
  assert.equal(calibration.method, "temperature_scaling");
  assert.equal(calibration.fittedOn, "validation_only");
  const inputs = [[0.1, 0.2, 0.8, 0.9], [0.4, 0.4, 0.6, 0.6], [0, 0, 1, 1], "sensitivity"];
  const resultA = pairedBootstrapLowerBound(...inputs, { replicates: 200, seed: 7 });
  const resultB = pairedBootstrapLowerBound(...inputs, { replicates: 200, seed: 7 });
  assert.deepEqual(resultA, resultB);
});

test("reference trainer supports Fisher estimation and EWC without mutating baseline", () => {
  const dataset = buildSyntheticDataset(createSyntheticClinicalScenarios({ count: 500 }), {
    splitSecret, snapshotAt: now
  });
  const featureNames = dataset.manifest.featureNames;
  const baseline = trainBinaryLogisticRegression({
    rows: dataset.splits.train, featureNames, epochs: 100, learningRate: 0.08
  });
  const before = JSON.stringify(baseline);
  const fisherDiagonal = estimateDiagonalFisher(baseline, dataset.splits.train);
  const candidate = trainBinaryLogisticRegression({
    rows: dataset.splits.train, featureNames, epochs: 20, learningRate: 0.02,
    initialModel: baseline, ewc: { referenceModel: baseline, fisherDiagonal, lambda: 5 }
  });
  assert.equal(JSON.stringify(baseline), before);
  assert.ok(candidate.training.ewcEnabled);
  assert.ok(Number.isFinite(predictProbability(candidate, dataset.splits.test[0].features)));
});

test("drift monitor flags material feature shift but never mutates a model", () => {
  const reference = Array.from({ length: 100 }, (_, index) => ({ features: { signal: index / 100 } }));
  const current = Array.from({ length: 100 }, (_, index) => ({ features: { signal: 3 + index / 100 } }));
  const result = evaluateFeatureDrift(reference, current, ["signal"]);
  assert.equal(result.status, "alert_review_required");
  assert.equal(result.action, "monitor_only_no_model_or_threshold_update");
});

test("candidate orchestration trains and evaluates synthetic candidates but cannot release them", async () => {
  const dataset = buildSyntheticDataset(createSyntheticClinicalScenarios({ count: 1200, seed: 9 }), {
    splitSecret, snapshotAt: now
  });
  const baseline = createZeroBaseline(dataset.manifest.featureNames, dataset.splits.train);
  const candidate = await runCandidateTrainingCycle({
    dataset, baselineModel: baseline, acceptancePolicy: clinicalLearningAcceptancePolicy(),
    trainingOptions: { epochs: 300, learningRate: 0.08, l2: 0.002 },
    evaluateBootstrapReplicates: 300
  });
  assert.equal(candidate.dataClass, "synthetic");
  assert.equal(candidate.eligibleForClinicalUse, false);
  assert.equal(candidate.releaseAllowed, false);
  assert.equal(candidate.deploymentPerformed, false);
  assert.equal(candidate.status, "offline_evaluation_passed_review_required");
  assert.equal(candidate.checks.every(item => item.passed), true);
  assert.equal(candidate.pairedComparisons.sensitivityDelta, null);
  assert.equal(candidate.metrics.sampleCount, dataset.splits.test.length);
  assert.equal(candidate.checks.every(item => typeof item.passed === "boolean"), true);
});


test("clinical candidate evaluation requires a predeclared paired baseline", async () => {
  const dataset = buildClinicalDataset(
    Array.from({ length: 600 }, (_, index) => makeClinicalRecord(index)),
    {
      splitSecret, snapshotAt: now,
      signingKeyPem: keyPair.privateKey.export({ type: "pkcs8", format: "pem" }),
      signingKeyId: "key:institution-test-v1",
    sourceDatasetSelection: createTestDatasetSourceSelection()
    }
  );
  await assert.rejects(() => runCandidateTrainingCycle({
    dataset,
    acceptancePolicy: { ...clinicalLearningAcceptancePolicy(), sensitivityComparisonMode: "paired_baseline" },
    institutionalDatasetPublicKeyPem: keyPair.publicKey.export({ type: "spki", format: "pem" }),
    evaluateBootstrapReplicates: 100
  }), /predeclared baseline and paired sensitivity non-inferiority/);
});

test("candidate orchestrator rejects an unsigned or tampered clinical manifest", async () => {
  const dataset = buildClinicalDataset(
    Array.from({ length: 600 }, (_, index) => makeClinicalRecord(index)),
    {
      splitSecret, snapshotAt: now,
      signingKeyPem: keyPair.privateKey.export({ type: "pkcs8", format: "pem" }),
      signingKeyId: "key:institution-test-v1",
    sourceDatasetSelection: createTestDatasetSourceSelection()
    }
  );
  const forged = {
    ...dataset,
    manifest: { ...dataset.manifest, signature: { ...dataset.manifest.signature, value: "ZmFrZQ==" } }
  };
  await assert.rejects(() => runCandidateTrainingCycle({
    dataset: forged, acceptancePolicy: clinicalLearningAcceptancePolicy(), evaluateBootstrapReplicates: 100
  }), /signed dataset manifest/);
});


test("candidate orchestrator rejects dataset partition tampering after snapshot creation", async () => {
  const dataset = buildSyntheticDataset(createSyntheticClinicalScenarios({ count: 600 }), {
    splitSecret, snapshotAt: now
  });
  const tamperedTest = dataset.splits.test.map((row, index) =>
    index === 0 ? { ...row, label: row.label === 1 ? 0 : 1 } : row
  );
  const tampered = { ...dataset, splits: { ...dataset.splits, test: tamperedTest } };
  await assert.rejects(() => runCandidateTrainingCycle({
    dataset: tampered,
    acceptancePolicy: clinicalLearningAcceptancePolicy(),
    evaluateBootstrapReplicates: 100
  }), /Frozen dataset content hash mismatch: test/);
});

test("model artifact registry is write-once and verifies content digest", async t => {
  const directory = await mkdtemp(join(tmpdir(), "medflow-model-registry-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const dataset = buildSyntheticDataset(createSyntheticClinicalScenarios({ count: 900 }), {
    splitSecret, snapshotAt: now
  });
  const candidate = await runCandidateTrainingCycle({
    dataset, acceptancePolicy: clinicalLearningAcceptancePolicy(),
    trainingOptions: { epochs: 100 }, evaluateBootstrapReplicates: 100
  });
  const registry = createLocalModelArtifactRegistry({ directory });
  const saved = await registry.saveCandidate(candidate);
  const loaded = await registry.readCandidate(candidate.model.modelId, candidate.candidateVersion, candidate.candidateId);
  assert.equal(loaded.artifactSha256, candidate.artifactSha256);
  assert.ok(saved.sha256);
  await assert.rejects(() => registry.saveCandidate(candidate), /EEXIST/);
});

test("clinical eligibility blocks training from incomplete or contradictory diagnostic evidence", () => {
  for (const maturityStatus of ["not_assessable", "evidence_gathering", "discordant"]) {
    const result = evaluateClinicalLearningEligibility(makeClinicalRecord(901, {
      diagnosticEvidenceMaturity: {
        ...makeClinicalRecord(901).diagnosticEvidenceMaturity, maturityStatus
      }
    }), { snapshotAt: now });
    assert.equal(result.eligible, false);
    assert.ok(result.reasons.includes("diagnostic_evidence_not_review_ready"));
  }
});

test("clinical eligibility rejects missing, forged, future or unsafe diagnostic maturity attestations", () => {
  const valid = makeClinicalRecord(902);
  const missing = { ...valid };
  delete missing.diagnosticEvidenceMaturity;
  assert.ok(evaluateClinicalLearningEligibility(missing, { snapshotAt: now }).reasons.includes("diagnostic_evidence_maturity_missing"));

  const forged = makeClinicalRecord(903, {
    diagnosticEvidenceMaturity: {
      ...makeClinicalRecord(903).diagnosticEvidenceMaturity,
      evidenceDigest: "invalid"
    }
  });
  assert.ok(evaluateClinicalLearningEligibility(forged, { snapshotAt: now }).reasons.includes("diagnostic_evidence_digest_invalid"));

  const future = makeClinicalRecord(904, {
    diagnosticEvidenceMaturity: {
      ...makeClinicalRecord(904).diagnosticEvidenceMaturity,
      assessedAt: "2027-01-01T00:00:00.000Z"
    }
  });
  assert.ok(evaluateClinicalLearningEligibility(future, { snapshotAt: now }).reasons.includes("diagnostic_evidence_temporal_lineage_invalid"));

  const unsafe = makeClinicalRecord(905, {
    diagnosticEvidenceMaturity: {
      ...makeClinicalRecord(905).diagnosticEvidenceMaturity,
      eligibleForModelTraining: true
    }
  });
  assert.ok(evaluateClinicalLearningEligibility(unsafe, { snapshotAt: now }).reasons.includes("diagnostic_evidence_boundary_invalid"));
});

test("clinical dataset manifest binds patient-level examples to mature diagnostic evidence without exposing source payloads", () => {
  const records = Array.from({ length: 600 }, (_, index) => makeClinicalRecord(index + 2000));
  const dataset = buildClinicalDataset(records, {
    splitSecret, snapshotAt: now,
    signingKeyPem: keyPair.privateKey.export({ type: "pkcs8", format: "pem" }),
    signingKeyId: "key:institution-test-v1",
    sourceDatasetSelection: createTestDatasetSourceSelection()
  });
  assert.equal(dataset.manifest.diagnosticEvidenceMaturity.requiredStatus, "review_ready");
  assert.equal(dataset.manifest.diagnosticEvidenceMaturity.assessmentCount, 600);
  assert.deepEqual(dataset.manifest.diagnosticEvidenceMaturity.policyVersions, ["clinical-pathway-v1"]);
  assert.match(dataset.manifest.diagnosticEvidenceMaturity.attestationsSha256, /^[a-f0-9]{64}$/);
  assert.equal(JSON.stringify(dataset.manifest).includes("source:history"), false);
});
