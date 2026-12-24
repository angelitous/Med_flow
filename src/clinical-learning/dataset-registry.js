import { createHash } from "node:crypto";

const OPAQUE_REF = /^[a-z][a-z0-9_-]{1,31}:[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/i;
const SHA256 = /^[a-f0-9]{64}$/;
const ACCESS_TIERS = new Set(["open", "credentialed_dua", "contributor_review", "access_request"]);
const COMMERCIAL_TERMS = new Set([
  "permitted_with_attribution", "prohibited_by_data_use_agreement",
  "prohibited_without_separate_permission", "written_permission_required",
  "permission_required", "legal_review_required"
]);

export function canonicalDatasetJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonicalDatasetJson).join(",") + "]";
  return "{" + Object.keys(value).sort().map(key =>
    JSON.stringify(key) + ":" + canonicalDatasetJson(value[key])
  ).join(",") + "}";
}
export function sha256DatasetValue(value) {
  return createHash("sha256").update(typeof value === "string" ? value : canonicalDatasetJson(value)).digest("hex");
}
function isIsoDate(value) {
  if (typeof value !== "string") return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|([+-])(\d{2}):(\d{2}))$/.exec(value);
  if (!match) return false;
  const [, y, m, d, h, min, sec, fraction = "", zone, , oh, om] = match;
  const year = Number(y), month = Number(m), day = Number(d);
  const hour = Number(h), minute = Number(min), second = Number(sec);
  if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) return false;
  if (zone !== "Z" && (Number(oh) > 23 || Number(om) > 59)) return false;
  const calendar = new Date(0);
  calendar.setUTCFullYear(year, month - 1, day);
  calendar.setUTCHours(hour, minute, second, Number((fraction + "000").slice(0, 3)));
  return calendar.getUTCFullYear() === year && calendar.getUTCMonth() === month - 1 &&
    calendar.getUTCDate() === day && calendar.getUTCHours() === hour &&
    calendar.getUTCMinutes() === minute && calendar.getUTCSeconds() === second &&
    Number.isFinite(Date.parse(value));
}
function opaque(value) {
  return typeof value === "string" && OPAQUE_REF.test(value);
}
function cleanString(value) {
  return typeof value === "string" && value.trim().length > 0;
}
function requiredEvidenceCodes(dataset) {
  const rules = [
    [/credential|credentialed/i, "credentialing"],
    [/training|human.subject|citi/i, "training"],
    [/dua|data use agreement/i, "dua"],
    [/nightingale|terms|agreement|license conditions|license obligations/i, "terms"],
    [/contributor|author.*approval|project.*approval/i, "contributor_approval"],
    [/access request|request.*approval|receive approval/i, "access_request_approved"]
  ];
  return [...new Set((dataset.requiredAccess ?? []).flatMap(text =>
    rules.filter(([pattern]) => pattern.test(text)).map(([, code]) => code)
  ))];
}

export function validateDatasetRegistry(registry) {
  const errors = [];
  if (!registry || registry.schemaVersion !== "medflow.dataset-registry.v1" ||
      !opaque(registry.registryId) || !Number.isInteger(registry.revision) || registry.revision < 1 ||
      !isIsoDate(registry.recordedAt) || registry.status !== "discovery_only" ||
      !Array.isArray(registry.datasets) || registry.datasets.length === 0) {
    return { valid: false, errors: ["invalid_dataset_registry_root"] };
  }
  const ids = new Set();
  for (const item of registry.datasets) {
    if (!item || !/^[a-z][a-z0-9-]{1,63}$/.test(item.datasetId || "") ||
        !cleanString(item.version) || !cleanString(item.title) ||
        !cleanString(item.publisher) || !cleanString(item.doi) ||
        !/^https:\/\//.test(item.sourceUrl || "") || !cleanString(item.licenseName) ||
        !/^https:\/\//.test(item.licenseUrl || "") || !ACCESS_TIERS.has(item.accessTier) ||
        !Array.isArray(item.requiredAccess) ||
        !Array.isArray(item.permittedPurposes) || item.permittedPurposes.length === 0 ||
        !COMMERCIAL_TERMS.has(item.commercialUse) || !cleanString(item.redistribution) ||
        !cleanString(item.careSetting) || !cleanString(item.candidateRole) ||
        !Array.isArray(item.modalities) || item.modalities.length === 0 ||
        !cleanString(item.temporalSemantics) || !Array.isArray(item.splitStrategies) ||
        item.splitStrategies.length === 0 || !Array.isArray(item.knownLimitations) ||
        item.acquisitionStatus !== "not_acquired" ||
        !["not_requested", "not_required"].includes(item.grantStatus) ||
        !(isIsoDate(item.checkedAt) || /^\\d{4}-\\d{2}-\\d{2}$/.test(item.checkedAt))) {
      errors.push("invalid_dataset_registry_entry:" + String(item?.datasetId ?? "unknown"));
      continue;
    }
    if (ids.has(item.datasetId)) errors.push("duplicate_dataset_id:" + item.datasetId);
    ids.add(item.datasetId);
    if (item.accessTier === "open" && item.grantStatus !== "not_required") {
      errors.push("open_dataset_has_inconsistent_grant_status:" + item.datasetId);
    }
    if (item.accessTier !== "open" && item.grantStatus !== "not_requested") {
      errors.push("restricted_dataset_has_inconsistent_grant_status:" + item.datasetId);
    }
    if (item.accessTier !== "open" && requiredEvidenceCodes(item).length === 0) {
      errors.push("restricted_dataset_missing_machine_readable_access_evidence:" + item.datasetId);
    }
    if (item.approximateUncompressedBytes !== null &&
        (!Number.isSafeInteger(item.approximateUncompressedBytes) || item.approximateUncompressedBytes < 1)) {
      errors.push("invalid_dataset_size:" + item.datasetId);
    }
  }
  return { valid: errors.length === 0, errors: [...new Set(errors)].sort() };
}

export function getDatasetRegistryEntry(registry, datasetId, version) {
  const validation = validateDatasetRegistry(registry);
  if (!validation.valid) throw new Error("Dataset registry is invalid: " + validation.errors.join(","));
  const matches = registry.datasets.filter(item => item.datasetId === datasetId &&
    (version === undefined || item.version === version));
  if (matches.length !== 1) throw new Error(matches.length ? "Dataset version is ambiguous" : "Dataset or version is not registered");
  return matches[0];
}

function validateAcquisitionManifest(dataset, source) {
  const manifest = source.acquisitionManifest;
  if (!manifest || manifest.verified !== true ||
      manifest.datasetId !== dataset.datasetId || manifest.datasetVersion !== dataset.version ||
      manifest.sourceManifestRef !== source.sourceManifestRef ||
      !opaque(manifest.sourceArtifactRef) || !SHA256.test(manifest.manifestSha256 || "") ||
      !SHA256.test(manifest.fileInventorySha256 || "") ||
      !Number.isSafeInteger(manifest.fileCount) || manifest.fileCount < 1 ||
      !Number.isSafeInteger(manifest.totalBytes) || manifest.totalBytes < 1 ||
      !isIsoDate(manifest.verifiedAt) || !opaque(manifest.verifiedBy)) {
    throw new Error("Dataset acquisition manifest is absent, unverified or does not match the registered version");
  }
  return manifest;
}
function validateAccessGrant(dataset, grant, purpose, snapshotAt) {
  if (dataset.accessTier === "open") return null;
  if (!grant || grant.status !== "approved" || grant.purpose !== purpose ||
      !opaque(grant.authorizationRef) || !isIsoDate(grant.validUntil) ||
      Date.parse(grant.validUntil) <= Date.parse(snapshotAt)) {
    throw new Error("A current, purpose-specific dataset access approval is required");
  }
  for (const evidenceCode of requiredEvidenceCodes(dataset)) {
    if (grant.evidence?.[evidenceCode] !== true) {
      throw new Error("Dataset access approval is missing required evidence: " + evidenceCode);
    }
  }
  return grant;
}

/**
 * Binds an acquired dataset to an exact registry version and explicit research purpose.
 * It does not download data or confer access; a trusted acquisition workflow must supply
 * the verified file-inventory manifest and current access-grant evidence where required.
 */
export function createDatasetSourceSelection(registry, sources, {
  purpose = "scientific_research",
  splitStrategy,
  snapshotAt = new Date().toISOString()
} = {}) {
  const registryResult = validateDatasetRegistry(registry);
  if (!registryResult.valid) throw new Error("Dataset registry validation failed: " + registryResult.errors.join(","));
  if (!["scientific_research", "academic_benchmark"].includes(purpose)) {
    throw new Error("This registry selection workflow only authorizes research and academic benchmark purposes");
  }
  if (!isIsoDate(snapshotAt)) throw new Error("Dataset selection snapshotAt must be an ISO-8601 timestamp with timezone");
  if (!Array.isArray(sources) || sources.length !== 1) {
    throw new Error("Initial dataset selection supports exactly one dataset version; combine sources only under a separate harmonization protocol");
  }
  const selected = sources.map(source => {
    const dataset = getDatasetRegistryEntry(registry, source?.datasetId, source?.version);
    if (!dataset.permittedPurposes.includes(purpose)) throw new Error("Dataset terms do not permit the requested purpose");
    if (!dataset.splitStrategies.includes(splitStrategy)) throw new Error("Split strategy is not registered for this dataset version");
    const manifest = validateAcquisitionManifest(dataset, source);
    const grant = validateAccessGrant(dataset, source.accessGrant, purpose, snapshotAt);
    return {
      datasetId: dataset.datasetId,
      version: dataset.version,
      doi: dataset.doi,
      sourceUrl: dataset.sourceUrl,
      licenseName: dataset.licenseName,
      licenseUrl: dataset.licenseUrl,
      accessTier: dataset.accessTier,
      commercialUse: dataset.commercialUse,
      redistribution: dataset.redistribution,
      candidateRole: dataset.candidateRole,
      sourceManifestRef: source.sourceManifestRef,
      sourceArtifactRef: manifest.sourceArtifactRef,
      acquisitionManifestSha256: manifest.manifestSha256,
      fileInventorySha256: manifest.fileInventorySha256,
      fileCount: manifest.fileCount,
      totalBytes: manifest.totalBytes,
      verifiedAt: manifest.verifiedAt,
      verifiedBy: manifest.verifiedBy,
      accessAuthorizationRefHash: grant ? sha256DatasetValue(grant.authorizationRef) : null,
      accessGrantValidUntil: grant?.validUntil ?? null
    };
  });
  const selection = {
    schemaVersion: "medflow.dataset-source-selection.v1",
    registryId: registry.registryId,
    registryRevision: registry.revision,
    registrySha256: sha256DatasetValue(registry),
    selectedAt: snapshotAt,
    purpose,
    splitStrategy,
    selectionMode: "single_dataset_version",
    sources: selected,
    commercialProductUseEligible: selected.every(item => item.commercialUse === "permitted_with_attribution"),
    clinicalUseEligible: false,
    releaseAllowed: false
  };
  return Object.freeze({ ...selection, selectionHashSha256: sha256DatasetValue(selection) });
}

export function validateDatasetSourceSelection(selection) {
  const errors = [];
  if (!selection || selection.schemaVersion !== "medflow.dataset-source-selection.v1" ||
      !opaque(selection.registryId) || !Number.isInteger(selection.registryRevision) ||
      !SHA256.test(selection.registrySha256 || "") || !isIsoDate(selection.selectedAt) ||
      !["scientific_research", "academic_benchmark"].includes(selection.purpose) ||
      !cleanString(selection.splitStrategy) || selection.selectionMode !== "single_dataset_version" ||
      !Array.isArray(selection.sources) || selection.sources.length !== 1 ||
      selection.clinicalUseEligible !== false || selection.releaseAllowed !== false ||
      typeof selection.commercialProductUseEligible !== "boolean" ||
      !SHA256.test(selection.selectionHashSha256 || "")) {
    return { valid: false, errors: ["invalid_dataset_source_selection_root"] };
  }
  const { selectionHashSha256, ...payload } = selection;
  if (sha256DatasetValue(payload) !== selectionHashSha256) errors.push("dataset_source_selection_hash_mismatch");
  const source = selection.sources[0];
  if (!source || !/^[a-z][a-z0-9-]{1,63}$/.test(source.datasetId || "") ||
      !cleanString(source.version) || !cleanString(source.doi) ||
      !/^https:\/\//.test(source.sourceUrl || "") || !cleanString(source.licenseName) ||
      !/^https:\/\//.test(source.licenseUrl || "") || !ACCESS_TIERS.has(source.accessTier) ||
      !COMMERCIAL_TERMS.has(source.commercialUse) || !cleanString(source.redistribution) ||
      !cleanString(source.candidateRole) || !opaque(source.sourceManifestRef) ||
      !opaque(source.sourceArtifactRef) || !SHA256.test(source.acquisitionManifestSha256 || "") ||
      !SHA256.test(source.fileInventorySha256 || "") ||
      !Number.isSafeInteger(source.fileCount) || source.fileCount < 1 ||
      !Number.isSafeInteger(source.totalBytes) || source.totalBytes < 1 ||
      !isIsoDate(source.verifiedAt) || !opaque(source.verifiedBy) ||
      (source.accessTier === "open" ? source.accessAuthorizationRefHash !== null :
        !SHA256.test(source.accessAuthorizationRefHash || "") || !isIsoDate(source.accessGrantValidUntil))) {
    errors.push("invalid_dataset_source_selection_entry");
  }
  if (selection.commercialProductUseEligible !== selection.sources.every(item =>
    item.commercialUse === "permitted_with_attribution")) {
    errors.push("dataset_commercial_use_ceiling_mismatch");
  }
  return { valid: errors.length === 0, errors: [...new Set(errors)].sort() };
}
