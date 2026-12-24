import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createDatasetSourceSelection, getDatasetRegistryEntry, validateDatasetRegistry, validateDatasetSourceSelection } from "../../src/clinical-learning/dataset-registry.js";

const registry = JSON.parse(await readFile(new URL("../../data/datasets/registry.v1.json", import.meta.url), "utf8"));
const now = "2026-12-23T22:00:00-06:00";
function acquisition(datasetId, version, sourceManifestRef) {
  return {
    verified: true, datasetId, datasetVersion: version, sourceManifestRef,
    sourceArtifactRef: "artifact:" + datasetId + "-test",
    manifestSha256: "a".repeat(64), fileInventorySha256: "b".repeat(64),
    fileCount: 1, totalBytes: 1024, verifiedAt: now, verifiedBy: "actor:test-reviewer"
  };
}
function mcMedGrant(overrides = {}) {
  return {
    status: "approved", purpose: "scientific_research",
    authorizationRef: "authorization:test-mc-med",
    validUntil: "2027-01-01T00:00:00Z",
    evidence: { credentialing: true, training: true, dua: true, terms: true },
    ...overrides
  };
}

test("registry preserves dataset-specific access, licence and commercial-use distinctions", () => {
  assert.equal(validateDatasetRegistry(registry).valid, true);
  assert.equal(registry.datasets.length, 9);
  assert.equal(getDatasetRegistryEntry(registry, "mc-med", "1.0.1").accessTier, "credentialed_dua");
  assert.equal(getDatasetRegistryEntry(registry, "ptb-xl", "1.0.3").commercialUse, "permitted_with_attribution");
  assert.equal(getDatasetRegistryEntry(registry, "mimic-iv-ecg", "1.0").licenseName, "Open Data Commons Open Database License 1.0");
  assert.equal(getDatasetRegistryEntry(registry, "hirid", "1.1.1").accessTier, "contributor_review");
  assert.equal(getDatasetRegistryEntry(registry, "amsterdamumcdb", "1.5.0").accessTier, "access_request");
  assert.equal(getDatasetRegistryEntry(registry, "amsterdamumcdb", "1.5.0").commercialUse, "prohibited_by_data_use_agreement");
});

test("credentialed MC-MED selection fails closed without current access approval and all required evidence", () => {
  const sourceManifestRef = "manifest:test-mc-med-v1";
  const source = { datasetId: "mc-med", version: "1.0.1", sourceManifestRef,
    acquisitionManifest: acquisition("mc-med", "1.0.1", sourceManifestRef) };
  assert.throws(() => createDatasetSourceSelection(registry, [source], {
    purpose: "scientific_research", splitStrategy: "patient_hmac_grouped_random", snapshotAt: now
  }), /access approval is required/);
  assert.throws(() => createDatasetSourceSelection(registry, [{
    ...source, accessGrant: mcMedGrant({ evidence: { credentialing: true, training: true, dua: true, terms: false } })
  }], {
    purpose: "scientific_research", splitStrategy: "patient_hmac_grouped_random", snapshotAt: now
  }), /required evidence: terms/);
  assert.throws(() => createDatasetSourceSelection(registry, [{
    ...source, accessGrant: mcMedGrant({ validUntil: "2026-12-20T00:00:00Z" })
  }], {
    purpose: "scientific_research", splitStrategy: "patient_hmac_grouped_random", snapshotAt: now
  }), /access approval is required/);
});

test("verified acquisition must bind the exact registered dataset version and source manifest", () => {
  const sourceManifestRef = "manifest:test-mc-med-v1";
  const source = {
    datasetId: "mc-med", version: "1.0.1", sourceManifestRef, accessGrant: mcMedGrant(),
    acquisitionManifest: acquisition("mc-med", "1.0.0", sourceManifestRef)
  };
  assert.throws(() => createDatasetSourceSelection(registry, [source], {
    purpose: "scientific_research", splitStrategy: "patient_hmac_grouped_random", snapshotAt: now
  }), /does not match the registered version/);
});

test("open PTB-XL academic benchmark selection records attribution and verified acquisition", () => {
  const sourceManifestRef = "manifest:test-ptb-xl-v103";
  const selection = createDatasetSourceSelection(registry, [{
    datasetId: "ptb-xl", version: "1.0.3", sourceManifestRef,
    acquisitionManifest: acquisition("ptb-xl", "1.0.3", sourceManifestRef)
  }], {
    purpose: "academic_benchmark", splitStrategy: "patient_hmac_grouped_random", snapshotAt: now
  });
  assert.equal(selection.commercialProductUseEligible, true);
  assert.equal(selection.clinicalUseEligible, false);
  assert.equal(selection.releaseAllowed, false);
  assert.equal(validateDatasetSourceSelection(selection).valid, true);
});

test("research-only MC-MED selection never confers commercial product rights", () => {
  const sourceManifestRef = "manifest:test-mc-med-v1";
  const selection = createDatasetSourceSelection(registry, [{
    datasetId: "mc-med", version: "1.0.1", sourceManifestRef,
    accessGrant: mcMedGrant(),
    acquisitionManifest: acquisition("mc-med", "1.0.1", sourceManifestRef)
  }], {
    purpose: "scientific_research", splitStrategy: "patient_hmac_grouped_random", snapshotAt: now
  });
  assert.equal(selection.commercialProductUseEligible, false);
});

test("source selection prevents silent multi-dataset mixing and unregistered split policies", () => {
  const sourceManifestRef = "manifest:test-ptb-xl-v103";
  const source = {
    datasetId: "ptb-xl", version: "1.0.3", sourceManifestRef,
    acquisitionManifest: acquisition("ptb-xl", "1.0.3", sourceManifestRef)
  };
  assert.throws(() => createDatasetSourceSelection(registry, [source, source], {
    purpose: "academic_benchmark", splitStrategy: "patient_hmac_grouped_random", snapshotAt: now
  }), /exactly one dataset version/);
  assert.throws(() => createDatasetSourceSelection(registry, [source], {
    purpose: "academic_benchmark", splitStrategy: "random_row_split", snapshotAt: now
  }), /not registered/);
});

test("AmsterdamUMCdb selection requires approved access and agreement acceptance and remains non-commercial", () => {
  const sourceManifestRef = "manifest:test-amsterdamumcdb-v150";
  const source = {
    datasetId: "amsterdamumcdb", version: "1.5.0", sourceManifestRef,
    accessGrant: {
      status: "approved", purpose: "scientific_research",
      authorizationRef: "authorization:test-amsterdamumcdb",
      validUntil: "2027-01-01T00:00:00Z",
      evidence: { access_request_approved: true, terms: true }
    },
    acquisitionManifest: acquisition("amsterdamumcdb", "1.5.0", sourceManifestRef)
  };
  const selection = createDatasetSourceSelection(registry, [source], {
    purpose: "scientific_research",
    splitStrategy: "patient_hmac_grouped_random",
    snapshotAt: now
  });
  assert.equal(selection.commercialProductUseEligible, false);
  assert.equal(selection.sources[0].commercialUse, "prohibited_by_data_use_agreement");
  assert.equal(validateDatasetSourceSelection(selection).valid, true);
  assert.throws(() => createDatasetSourceSelection(registry, [{
    ...source,
    accessGrant: { ...source.accessGrant, evidence: { access_request_approved: true, terms: false } }
  }], {
    purpose: "scientific_research",
    splitStrategy: "patient_hmac_grouped_random",
    snapshotAt: now
  }), /required evidence: terms/);
});

test("source selection hash detects post-approval tampering", () => {
  const sourceManifestRef = "manifest:test-ptb-xl-v103";
  const selection = createDatasetSourceSelection(registry, [{
    datasetId: "ptb-xl", version: "1.0.3", sourceManifestRef,
    acquisitionManifest: acquisition("ptb-xl", "1.0.3", sourceManifestRef)
  }], {
    purpose: "academic_benchmark", splitStrategy: "patient_hmac_grouped_random", snapshotAt: now
  });
  const tampered = { ...selection, sources: [{ ...selection.sources[0], licenseName: "unrestricted" }] };
  assert.equal(validateDatasetSourceSelection(tampered).valid, false);
  assert.ok(validateDatasetSourceSelection(tampered).errors.includes("dataset_source_selection_hash_mismatch"));
});
