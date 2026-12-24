import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildStagingManifest,
  inventoryDataDirectory,
  validateAuthorizationAttestation,
  validateSourcePackage
} from "../../src/data-sources/manifest.js";

const attestation = dataset => ({
  schemaVersion: "medflow.physionet-access-attestation.v1",
  provider: "physionet",
  dataset,
  accessGranted: true,
  credentialedUser: true,
  citiTrainingCompleted: true,
  dataUseAgreementAccepted: true,
  nonRedistributionAcknowledged: true,
  attestedAt: "2026-12-24T12:00:00.000Z"
});

async function withTempDirectory(callback) {
  const directory = await mkdtemp(join(tmpdir(), "medflow-data-source-"));
  try { await callback(directory); }
  finally { await rm(directory, { recursive: true, force: true }); }
}

test("restricted PhysioNet staging requires all operator attestations and matching dataset scope", () => {
  assert.throws(() => validateAuthorizationAttestation("mimic_iv", null), { code: "AUTHORIZATION_ATTESTATION_REQUIRED" });
  assert.throws(() => validateAuthorizationAttestation("mimic_iv", attestation("eicu-crd")), { code: "ATTESTATION_SCOPE_MISMATCH" });
  const incomplete = { ...attestation("mimiciv"), dataUseAgreementAccepted: false };
  assert.throws(() => validateAuthorizationAttestation("mimic_iv", incomplete), { code: "AUTHORIZATION_REQUIREMENT_INCOMPLETE" });
  const accepted = validateAuthorizationAttestation("eicu_crd", attestation("eicu-crd"));
  assert.equal(accepted.status, "OPERATOR_ATTESTED_NOT_PROVIDER_VERIFIED");
});

test("public sources do not require PhysioNet authorization attestations", () => {
  assert.deepEqual(validateAuthorizationAttestation("synthea", null), {
    required: false, status: "NOT_REQUIRED", attestedAt: null
  });
});

test("inventory streams hashes and manifests omit raw names and paths", async () => {
  await withTempDirectory(async directory => {
    await mkdir(join(directory, "nested"));
    await writeFile(join(directory, "nested", "patients.csv"), "id,value\nA,1\n");
    const inventory = await inventoryDataDirectory(directory);
    assert.equal(inventory.fileCount, 1);
    assert.equal(inventory.totalBytes, 13);
    assert.equal(inventory.files[0].suffix, ".csv");
    assert.match(inventory.files[0].sha256, /^[a-f0-9]{64}$/);
    const manifest = buildStagingManifest({ sourceId: "synthea", sourceVersion: "synthea-3.2.0", inventory });
    assert.equal(manifest.governance.institutionalImportAllowed, false);
    assert.equal(manifest.governance.clinicalCoreWritebackAllowed, false);
    assert.equal(manifest.provenance.inventoryMethod, "LOCAL_RECURSIVE_SHA256_NO_CONTENT_PARSING");
    assert.equal(JSON.stringify(manifest).includes("patients.csv"), false);
    assert.equal(JSON.stringify(manifest).includes(directory), false);
  });
});

test("source package validation rejects a format not registered for that source", () => {
  assert.throws(() => validateSourcePackage("mimic_iv", {
    fileCount: 1, totalBytes: 10,
    files: [{ suffix: ".xlsx", sizeBytes: 10, sha256: "a".repeat(64) }]
  }), { code: "UNSUPPORTED_FILE_TYPE" });
});

test("staging refuses empty folders, symbolic links and packages above configured limits", async () => {
  await withTempDirectory(async directory => {
    await assert.rejects(inventoryDataDirectory(directory), { code: "EMPTY_DATASET_PACKAGE" });
    const target = join(directory, "target.csv");
    const link = join(directory, "linked.csv");
    await writeFile(target, "a,b\n1,2\n");
    await symlink(target, link);
    await assert.rejects(inventoryDataDirectory(directory), { code: "SYMLINK_NOT_ALLOWED" });
  });
  await withTempDirectory(async directory => {
    await writeFile(join(directory, "small.csv"), "a,b\n1,2\n");
    await assert.rejects(inventoryDataDirectory(directory, { maxBytes: 2 }), { code: "PACKAGE_SIZE_LIMIT_EXCEEDED" });
  });
});

test("restricted manifest records an operator attestation but denies institutional ingestion", async () => {
  await withTempDirectory(async directory => {
    await writeFile(join(directory, "patients.csv.gz"), "synthetic-placeholder");
    const inventory = await inventoryDataDirectory(directory);
    const manifest = buildStagingManifest({
      sourceId: "mimic_iv", sourceVersion: "3.1", inventory,
      authorizationAttestation: attestation("mimiciv")
    });
    assert.equal(manifest.provenance.authorizationStatus, "OPERATOR_ATTESTED_NOT_PROVIDER_VERIFIED");
    assert.equal(manifest.governance.requiredPlane, "RESTRICTED_LOCAL_RESEARCH");
    assert.equal(manifest.governance.redistributionAllowed, false);
    assert.equal(manifest.governance.institutionalImportAllowed, false);
  });
});

test("attestation rejects unknown fields to avoid storing credentials or account identifiers", () => {
  assert.throws(() => validateAuthorizationAttestation("mimic_iv", {
    ...attestation("mimiciv"), password: "do-not-store"
  }), { code: "UNKNOWN_ATTESTATION_FIELD" });
});
