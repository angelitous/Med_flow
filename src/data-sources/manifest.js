import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readdir } from "node:fs/promises";
import { extname, relative, resolve, sep } from "node:path";
import { getDataSourceDefinition } from "./catalog.js";

const MAX_DEFAULT_BYTES = 120 * 1024 ** 3;
const MAX_DEFAULT_FILES = 50000;
const HASH_PATTERN = /^[a-f0-9]{64}$/;

function fail(code, message) {
  const error = new Error(message);
  error.code = code;
  throw error;
}

function assertSource(sourceId) {
  const source = getDataSourceDefinition(sourceId);
  if (!source) fail("UNKNOWN_SOURCE", "Unknown data source: " + sourceId);
  return source;
}

function assertIsoDateTime(value, field) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(value) ||
      !/(Z|[+-]\d{2}:\d{2})$/.test(value) || Number.isNaN(Date.parse(value))) {
    fail("INVALID_" + field.toUpperCase(), field + " must be an ISO-8601 timestamp with timezone");
  }
}

export function validateAuthorizationAttestation(sourceId, attestation) {
  const source = assertSource(sourceId);
  if (source.accessClass !== "CREDENTIALLED_RESEARCH") {
    return { required: false, status: "NOT_REQUIRED", attestedAt: null };
  }
  if (!attestation || typeof attestation !== "object" || Array.isArray(attestation)) {
    fail("AUTHORIZATION_ATTESTATION_REQUIRED", "A local operator attestation is required for restricted PhysioNet packages");
  }
  const expectedKeys = [
    "schemaVersion", "provider", "dataset", "accessGranted", "credentialedUser",
    "citiTrainingCompleted", "dataUseAgreementAccepted", "nonRedistributionAcknowledged", "attestedAt"
  ];
  for (const key of Object.keys(attestation)) {
    if (!expectedKeys.includes(key)) fail("UNKNOWN_ATTESTATION_FIELD", "Unsupported authorization-attestation field: " + key);
  }
  if (attestation.schemaVersion !== "medflow.physionet-access-attestation.v1" ||
      attestation.provider !== "physionet" ||
      attestation.dataset !== source.authorizationDatasetKey) {
    fail("ATTESTATION_SCOPE_MISMATCH", "The PhysioNet attestation does not match the selected data source");
  }
  for (const key of ["accessGranted", ...source.requiredAuthorizationChecks]) {
    if (attestation[key] !== true) fail("AUTHORIZATION_REQUIREMENT_INCOMPLETE", "PhysioNet access requirement is not attested: " + key);
  }
  assertIsoDateTime(attestation.attestedAt, "attestedAt");
  return { required: true, status: "OPERATOR_ATTESTED_NOT_PROVIDER_VERIFIED", attestedAt: attestation.attestedAt };
}

async function hashFile(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

function fileSuffix(path) {
  const lower = path.toLowerCase();
  const known = [".sqlite3.gz", ".csv.gz", ".sas7bdat", ".xlsx", ".dta", ".sav", ".xpt", ".ndjson", ".json", ".xml", ".sqlite3", ".sqlite", ".csv", ".sql", ".zip", ".gz", ".xls", ".txt"];
  return known.find(suffix => lower.endsWith(suffix)) || extname(lower) || "";
}

export async function inventoryDataDirectory(directory, options = {}) {
  if (typeof directory !== "string" || !directory.trim()) fail("INPUT_DIRECTORY_REQUIRED", "A local dataset directory is required");
  const root = resolve(directory);
  const rootStat = await lstat(root);
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    fail("INPUT_MUST_BE_DIRECTORY", "Dataset input must be a real directory, not a file or symbolic link");
  }
  const maxBytes = options.maxBytes ?? MAX_DEFAULT_BYTES;
  const maxFiles = options.maxFiles ?? MAX_DEFAULT_FILES;
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || !Number.isSafeInteger(maxFiles) || maxFiles < 1) {
    throw new TypeError("Inventory limits must be positive safe integers");
  }
  const files = [];
  let totalBytes = 0;
  async function visit(directoryPath) {
    const entries = await readdir(directoryPath, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const absolute = resolve(directoryPath, entry.name);
      const rel = relative(root, absolute);
      if (rel === ".." || rel.startsWith(".." + sep) || resolve(root, rel) !== absolute) fail("PATH_ESCAPE", "Dataset directory contains a path outside the selected root");
      const stat = await lstat(absolute);
      if (entry.isSymbolicLink() || stat.isSymbolicLink()) fail("SYMLINK_NOT_ALLOWED", "Dataset staging refuses symbolic links");
      if (stat.isDirectory()) {
        await visit(absolute);
        continue;
      }
      if (!stat.isFile()) fail("UNSUPPORTED_FILESYSTEM_ENTRY", "Dataset directories may contain only regular files and directories");
      totalBytes += stat.size;
      if (totalBytes > maxBytes) fail("PACKAGE_SIZE_LIMIT_EXCEEDED", "Dataset package exceeds the configured byte limit");
      if (files.length + 1 > maxFiles) fail("PACKAGE_FILE_LIMIT_EXCEEDED", "Dataset package exceeds the configured file-count limit");
      files.push({ relativePath: rel, suffix: fileSuffix(entry.name), sizeBytes: stat.size, sha256: await hashFile(absolute) });
    }
  }
  await visit(root);
  if (files.length === 0) fail("EMPTY_DATASET_PACKAGE", "No regular data files were found in the selected directory");
  return { fileCount: files.length, totalBytes, files };
}

export function validateSourcePackage(sourceId, inventory) {
  const source = assertSource(sourceId);
  if (!inventory || !Array.isArray(inventory.files) || inventory.files.length === 0) fail("EMPTY_DATASET_PACKAGE", "A non-empty file inventory is required");
  for (const [index, file] of inventory.files.entries()) {
    if (!source.allowedFileSuffixes.includes(file.suffix)) fail("UNSUPPORTED_FILE_TYPE", "File " + (index + 1) + " has unsupported suffix " + file.suffix + " for " + source.id);
    if (!Number.isSafeInteger(file.sizeBytes) || file.sizeBytes < 0 || !HASH_PATTERN.test(file.sha256)) fail("INVALID_FILE_INVENTORY", "File " + (index + 1) + " has invalid size or SHA-256 metadata");
  }
  if (!Number.isSafeInteger(inventory.totalBytes) || inventory.totalBytes > source.maxPackageBytes) fail("SOURCE_PACKAGE_SIZE_LIMIT_EXCEEDED", "Package exceeds the source-specific size limit for " + source.id);
  return true;
}

export function buildStagingManifest({ sourceId, sourceVersion, inventory, authorizationAttestation = null, extractedAt = new Date().toISOString() }) {
  const source = assertSource(sourceId);
  if (typeof sourceVersion !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{1,99}$/.test(sourceVersion)) fail("INVALID_SOURCE_VERSION", "sourceVersion must be a pinned, coded release identifier");
  assertIsoDateTime(extractedAt, "extractedAt");
  validateSourcePackage(sourceId, inventory);
  const authorization = validateAuthorizationAttestation(sourceId, authorizationAttestation);
  const safeFiles = inventory.files.map(file => ({ suffix: file.suffix, sizeBytes: file.sizeBytes, sha256: file.sha256 }))
    .sort((a, b) => a.sha256.localeCompare(b.sha256) || a.suffix.localeCompare(b.suffix) || a.sizeBytes - b.sizeBytes);
  const packageDigest = createHash("sha256").update(JSON.stringify(safeFiles)).digest("hex");
  return {
    schemaVersion: "medflow.data-source-staging-manifest.v1",
    source: {
      id: source.id,
      name: source.name,
      provider: source.provider,
      sourceVersion,
      sourceUrl: source.sourceUrl,
      documentationUrl: source.documentationUrl,
      accessClass: source.accessClass,
      dataPlane: source.dataPlane,
      publishedLicense: source.publishedLicense,
      licenseReviewStatus: source.licenseReviewStatus
    },
    package: {
      fileCount: inventory.fileCount,
      totalBytes: inventory.totalBytes,
      packageSha256: packageDigest,
      files: safeFiles.map((file, index) => ({ fileIndex: index + 1, suffix: file.suffix, sizeBytes: file.sizeBytes, sha256: file.sha256 }))
    },
    provenance: {
      extractedAt,
      inventoryMethod: "LOCAL_RECURSIVE_SHA256_NO_CONTENT_PARSING",
      authorizationStatus: authorization.status,
      operatorAttestedAt: authorization.attestedAt
    },
    governance: {
      requiredPlane: source.dataPlane,
      institutionalImportAllowed: false,
      clinicalCoreWritebackAllowed: false,
      modelTrainingStatus: "NOT_ASSESSED",
      redistributionAllowed: source.accessClass !== "CREDENTIALLED_RESEARCH",
      sourceLicenseReviewRequired: true,
      sourceSpecificMappingRequired: true,
      privacyAndResearchGovernanceReviewRequired: true
    }
  };
}
